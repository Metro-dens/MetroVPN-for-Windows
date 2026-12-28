use crate::models::{SpeedTestHistoryEntry, SpeedTestProgress};
use crate::ping::find_two_free_ports;
use crate::tls_probe::resolve_cert_pin_for_node;
use crate::vpn_manager::{resolve_resource_dir, resolve_sidecar_path, AppState};
use crate::xray_config::{build_xray_config_with_overrides, XrayBuildOverrides};
use bytes::Bytes;
use chrono::Local;
use futures_util::StreamExt;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};
use uuid::Uuid;

const DOWNLOAD_STREAMS: usize = 8;
const UPLOAD_STREAMS: usize = 5;
const DOWNLOAD_DURATION_SECS: f64 = 7.0;
const UPLOAD_DURATION_SECS: f64 = 6.0;
const DOWNLOAD_WARMUP_SECS: f64 = 1.5;
const UPLOAD_WARMUP_SECS: f64 = 1.3;
const SAMPLE_INTERVAL_MS: u64 = 200;
const UPLOAD_MIN_CHUNK_BYTES: usize = 256 * 1024;
const UPLOAD_MAX_CHUNK_BYTES: usize = 1024 * 1024;

static SPEEDTEST_RUNNING: AtomicBool = AtomicBool::new(false);

struct SpeedtestRunGuard;
impl Drop for SpeedtestRunGuard {
    fn drop(&mut self) {
        SPEEDTEST_RUNNING.store(false, Ordering::SeqCst);
    }
}

struct TempXrayGuard(Option<Child>, Option<PathBuf>);
impl Drop for TempXrayGuard {
    fn drop(&mut self) {
        if let Some(mut c) = self.0.take() {
            let _ = c.kill();
            let _ = c.wait();
        }
        if let Some(path) = self.1.take() {
            let _ = std::fs::remove_file(path);
        }
    }
}

fn build_worker_client(socks_port: u16, timeout_secs: u64) -> Result<reqwest::Client, String> {
    let proxy = reqwest::Proxy::all(format!("socks5h://127.0.0.1:{socks_port}"))
        .map_err(|e| format!("Failed to build SOCKS5 proxy: {e}"))?;
    reqwest::Client::builder()
        .proxy(proxy)
        .http1_only()
        .tcp_nodelay(true)
        .timeout(Duration::from_secs(timeout_secs))
        .build()
        .map_err(|e| format!("Failed to build speedtest HTTP client: {e}"))
}

/// Computes trimmed steady-state Mbps from 200ms interval samples (Ookla-style):
/// drops the lowest `drop_low_pct` (slow-start / transient dips) and highest
/// `drop_high_pct` (initial socket-buffer bursts) before averaging.
fn compute_trimmed_mbps(samples: &[f64], drop_low_pct: f64, drop_high_pct: f64) -> Option<f64> {
    let mut valid: Vec<f64> = samples
        .iter()
        .copied()
        .filter(|v| v.is_finite() && *v > 0.05)
        .collect();
    if valid.is_empty() {
        return None;
    }
    valid.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let n = valid.len();
    let low_idx = ((n as f64) * drop_low_pct).floor() as usize;
    let high_drop = ((n as f64) * drop_high_pct).floor() as usize;
    let end_idx = n.saturating_sub(high_drop).max(low_idx + 1).min(n);
    let slice = &valid[low_idx.min(end_idx - 1)..end_idx];
    let avg = slice.iter().sum::<f64>() / (slice.len() as f64);
    Some((avg * 10.0).round() / 10.0)
}

#[tauri::command]
pub async fn get_speed_history(
    state: State<'_, AppState>,
) -> Result<Vec<SpeedTestHistoryEntry>, String> {
    let guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
    Ok(guard.store.speed_history.clone())
}

#[tauri::command]
pub async fn clear_speed_history(state: State<'_, AppState>) -> Result<(), String> {
    {
        let mut guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        guard.store.speed_history.clear();
    }
    state.persist();
    Ok(())
}

#[tauri::command]
pub async fn run_speed_test(
    app: AppHandle,
    state: State<'_, AppState>,
    server_id: String,
) -> Result<SpeedTestHistoryEntry, String> {
    if SPEEDTEST_RUNNING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("A speed test is already in progress".into());
    }
    let _run_guard = SpeedtestRunGuard;

    let (is_connected_to_target, target_node, settings, app_data_dir) = {
        let guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        let target = guard
            .store
            .servers
            .iter()
            .find(|s| s.id == server_id)
            .cloned()
            .ok_or_else(|| "Selected test server not found".to_string())?;
        let connected_same = guard.status == "Connected"
            && guard.store.settings.active_node_id.as_deref() == Some(server_id.as_str());
        (
            connected_same,
            target,
            guard.store.settings.clone(),
            guard.app_data_dir.clone(),
        )
    };

    let (_temp_guard, socks_port) = if is_connected_to_target {
        (TempXrayGuard(None, None), settings.socks_port.max(1024))
    } else {
        let (test_socks, test_http) = find_two_free_ports()
            .ok_or_else(|| "Failed to allocate temporary local ports for speedtest".to_string())?;
        let mut st_settings = settings.clone();
        st_settings.routing_mode = "global".to_string();

        let cert_pin = resolve_cert_pin_for_node(&target_node, &st_settings, None).await;
        let cfg = build_xray_config_with_overrides(
            &target_node,
            &st_settings,
            test_socks,
            test_http,
            false,
            XrayBuildOverrides {
                dial_ip_override: None,
                cert_pin_override: cert_pin.as_deref(),
                ..Default::default()
            },
        );
        let cfg_path = app_data_dir.join(format!("speedtest-{}.json", Uuid::new_v4().simple()));
        let mut temp_guard = TempXrayGuard(None, Some(cfg_path.clone()));
        let json = serde_json::to_string_pretty(&cfg)
            .map_err(|e| format!("Failed to serialize speedtest config: {e}"))?;
        std::fs::write(&cfg_path, json)
            .map_err(|e| format!("Failed to write speedtest config: {e}"))?;

        let xray_bin = resolve_sidecar_path(&app, "xray")?;
        let res_dir = resolve_resource_dir(&app);
        let mut cmd = Command::new(&xray_bin);
        cmd.args(["run", "-c", &cfg_path.to_string_lossy()])
            .env("XRAY_LOCATION_ASSET", &res_dir)
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(crate::network_win::CREATE_NO_WINDOW);
        }
        let child = cmd
            .spawn()
            .map_err(|e| format!("Failed to start temporary Xray speedtest core: {e}"))?;
        temp_guard.0 = Some(child);

        let mut ready = false;
        for _ in 0..40 {
            if let Some(ref mut c) = temp_guard.0 {
                if let Ok(Some(status)) = c.try_wait() {
                    return Err(format!("Temporary Xray speedtest core exited early ({status})"));
                }
            }
            if tokio::net::TcpStream::connect(("127.0.0.1", test_socks))
                .await
                .is_ok()
            {
                ready = true;
                break;
            }
            tokio::time::sleep(Duration::from_millis(60)).await;
        }
        if !ready {
            return Err("Temporary Xray speedtest core timed out opening local SOCKS5 port".into());
        }
        (temp_guard, test_socks)
    };

    // =========================================================================
    // PHASE 1: Ping & Jitter (2 warm-up requests discarded + 10 warm keep-alive probes)
    // =========================================================================
    let _ = app.emit(
        "speedtest://progress",
        &SpeedTestProgress {
            phase: "ping".into(),
            mbps: 0.0,
            progress_pct: 5.0,
            ping_ms: None,
            jitter_ms: None,
            download_mbps: None,
            upload_mbps: None,
        },
    );

    let ping_client = build_worker_client(socks_port, 12)?;
    // Warm up the TLS + SOCKS5 keep-alive socket so cold handshake latency isn't counted as RTT
    for _ in 0..2 {
        let resp = ping_client
            .get("https://speed.cloudflare.com/__down?bytes=0")
            .header("Connection", "keep-alive")
            .send()
            .await
            .map_err(|e| format!("Ping warm-up failed through Xray tunnel: {e}"))?;
        let _ = resp.bytes().await;
    }

    let mut rtts: Vec<f64> = Vec::with_capacity(10);
    for idx in 0..10 {
        let t0 = Instant::now();
        let resp = ping_client
            .get("https://speed.cloudflare.com/__down?bytes=0")
            .header("Connection", "keep-alive")
            .send()
            .await
            .map_err(|e| format!("Ping probe failed through Xray tunnel: {e}"))?;
        let _ = resp.bytes().await;
        let ms = t0.elapsed().as_secs_f64() * 1000.0;
        rtts.push(ms);

        let _ = app.emit(
            "speedtest://progress",
            &SpeedTestProgress {
                phase: "ping".into(),
                mbps: 0.0,
                progress_pct: 5.0 + ((idx + 1) as f64 / 10.0) * 15.0,
                ping_ms: Some(ms.round().max(1.0) as u64),
                jitter_ms: None,
                download_mbps: None,
                upload_mbps: None,
            },
        );
    }

    let mut sorted_rtts = rtts.clone();
    sorted_rtts.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    // Ookla-style low-percentile RTT (25th percentile) filters transient scheduling jitter
    let p25_idx = (sorted_rtts.len() / 4).min(sorted_rtts.len().saturating_sub(1));
    let median_ping = sorted_rtts[p25_idx].round().max(1.0) as u64;
    let median_val = sorted_rtts[sorted_rtts.len() / 2].max(1.0);

    let mut diffs: Vec<f64> = rtts
        .windows(2)
        .map(|pair| (pair[1] - pair[0]).abs())
        .filter(|d| *d <= median_val * 2.5)
        .collect();
    if diffs.is_empty() {
        diffs = rtts.windows(2).map(|pair| (pair[1] - pair[0]).abs()).collect();
    }
    let jitter_ms = if diffs.is_empty() {
        0.5
    } else {
        ((diffs.iter().sum::<f64>() / diffs.len() as f64) * 10.0).round() / 10.0
    };

    // =========================================================================
    // PHASE 2: Multi-Connection Sustained Download (8 independent TCP/HTTP1.1 streams, 7.0s)
    // =========================================================================
    let mut dl_clients = Vec::with_capacity(DOWNLOAD_STREAMS);
    for _ in 0..DOWNLOAD_STREAMS {
        dl_clients.push(build_worker_client(socks_port, 20)?);
    }

    let dl_total_bytes = Arc::new(AtomicU64::new(0));
    let dl_cancel = Arc::new(AtomicBool::new(false));
    let mut dl_handles = Vec::with_capacity(DOWNLOAD_STREAMS);

    for (worker_idx, client) in dl_clients.into_iter().enumerate() {
        let counter = dl_total_bytes.clone();
        let cancel = dl_cancel.clone();
        dl_handles.push(tokio::spawn(async move {
            let mut seq: u64 = 0;
            while !cancel.load(Ordering::Relaxed) {
                seq = seq.wrapping_add(1);
                let url = format!(
                    "https://speed.cloudflare.com/__down?bytes=50000000&w={worker_idx}&s={seq}"
                );
                let resp = match client
                    .get(&url)
                    .header("Cache-Control", "no-store")
                    .send()
                    .await
                {
                    Ok(r) if r.status().is_success() => r,
                    _ => {
                        if cancel.load(Ordering::Relaxed) {
                            break;
                        }
                        tokio::time::sleep(Duration::from_millis(80)).await;
                        continue;
                    }
                };
                let mut stream = resp.bytes_stream();
                while let Some(chunk_res) = stream.next().await {
                    if cancel.load(Ordering::Relaxed) {
                        break;
                    }
                    match chunk_res {
                        Ok(chunk) => {
                            counter.fetch_add(chunk.len() as u64, Ordering::Relaxed);
                        }
                        Err(_) => break,
                    }
                }
            }
        }));
    }

    let dl_start = Instant::now();
    let mut prev_dl_bytes: u64 = 0;
    let mut prev_dl_time = dl_start;
    let mut dl_steady_samples: Vec<f64> = Vec::with_capacity(40);
    let mut smoothed_dl_mbps: f64 = 0.0;

    let mut ticker = tokio::time::interval(Duration::from_millis(SAMPLE_INTERVAL_MS));
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    ticker.tick().await; // consume immediate 0ms tick
    while dl_start.elapsed().as_secs_f64() < DOWNLOAD_DURATION_SECS {
        ticker.tick().await;
        let now = Instant::now();
        let total_now = dl_total_bytes.load(Ordering::Relaxed);
        let delta_bytes = total_now.saturating_sub(prev_dl_bytes);
        let dt = now.duration_since(prev_dl_time).as_secs_f64().max(0.05);
        prev_dl_bytes = total_now;
        prev_dl_time = now;

        let inst_mbps = (delta_bytes as f64 * 8.0) / (dt * 1_000_000.0);
        let elapsed = dl_start.elapsed().as_secs_f64();
        if elapsed >= DOWNLOAD_WARMUP_SECS && inst_mbps > 0.05 {
            dl_steady_samples.push(inst_mbps);
        }

        smoothed_dl_mbps = if smoothed_dl_mbps <= 0.01 {
            inst_mbps
        } else {
            smoothed_dl_mbps * 0.45 + inst_mbps * 0.55
        };
        let display_mbps = (smoothed_dl_mbps * 10.0).round() / 10.0;
        let pct = 20.0 + ((elapsed / DOWNLOAD_DURATION_SECS).min(1.0)) * 45.0;

        let _ = app.emit(
            "speedtest://progress",
            &SpeedTestProgress {
                phase: "download".into(),
                mbps: display_mbps,
                progress_pct: pct,
                ping_ms: Some(median_ping),
                jitter_ms: Some(jitter_ms),
                download_mbps: Some(display_mbps),
                upload_mbps: None,
            },
        );
    }

    dl_cancel.store(true, Ordering::Relaxed);
    for h in dl_handles {
        h.abort();
        let _ = h.await;
    }

    let dl_bytes_final = dl_total_bytes.load(Ordering::Relaxed);
    if dl_bytes_final == 0 {
        return Err("Download speedtest received 0 bytes through Xray tunnel".into());
    }
    let dl_secs_total = dl_start.elapsed().as_secs_f64().max(0.2);
    let dl_fallback_mbps =
        ((dl_bytes_final as f64 * 8.0) / (dl_secs_total * 1_000_000.0) * 10.0).round() / 10.0;
    // Trim lowest 30% slow-start/dip intervals and top 5% spikes (Ookla/Fast.com methodology)
    let download_mbps =
        compute_trimmed_mbps(&dl_steady_samples, 0.30, 0.05).unwrap_or(dl_fallback_mbps);

    // =========================================================================
    // PHASE 3: Server-Acknowledged Chunked Upload (5 workers, adaptive 256 KB-1 MB POSTs, 6.0s)
    // =========================================================================
    let mut ul_clients = Vec::with_capacity(UPLOAD_STREAMS);
    for _ in 0..UPLOAD_STREAMS {
        ul_clients.push(build_worker_client(socks_port, 20)?);
    }

    let ul_total_bytes = Arc::new(AtomicU64::new(0));
    let ul_cancel = Arc::new(AtomicBool::new(false));
    let shared_payload = Bytes::from(vec![0x55u8; UPLOAD_MAX_CHUNK_BYTES]);
    let mut ul_handles = Vec::with_capacity(UPLOAD_STREAMS);

    for client in ul_clients {
        let counter = ul_total_bytes.clone();
        let cancel = ul_cancel.clone();
        let payload_buf = shared_payload.clone();
        ul_handles.push(tokio::spawn(async move {
            let mut chunk_size: usize = UPLOAD_MIN_CHUNK_BYTES;
            while !cancel.load(Ordering::Relaxed) {
                let send_len = chunk_size.clamp(UPLOAD_MIN_CHUNK_BYTES, UPLOAD_MAX_CHUNK_BYTES);
                let payload = payload_buf.slice(0..send_len);
                let req_start = Instant::now();
                match client
                    .post("https://speed.cloudflare.com/__up")
                    .header("content-type", "application/octet-stream")
                    .body(payload)
                    .send()
                    .await
                {
                    Ok(r) if r.status().is_success() => {
                        let _ = r.bytes().await;
                        if !cancel.load(Ordering::Relaxed) {
                            counter.fetch_add(send_len as u64, Ordering::Relaxed);
                        }
                        let elapsed_ms = req_start.elapsed().as_millis();
                        if elapsed_ms < 350 && chunk_size < UPLOAD_MAX_CHUNK_BYTES {
                            chunk_size = (chunk_size * 2).min(UPLOAD_MAX_CHUNK_BYTES);
                        } else if elapsed_ms > 1200 && chunk_size > UPLOAD_MIN_CHUNK_BYTES {
                            chunk_size = (chunk_size / 2).max(UPLOAD_MIN_CHUNK_BYTES);
                        }
                    }
                    Ok(_) | Err(_) => {
                        if cancel.load(Ordering::Relaxed) {
                            break;
                        }
                        if chunk_size > UPLOAD_MIN_CHUNK_BYTES {
                            chunk_size = UPLOAD_MIN_CHUNK_BYTES;
                        }
                        tokio::time::sleep(Duration::from_millis(80)).await;
                    }
                }
            }
        }));
    }

    let ul_start = Instant::now();
    let mut prev_ul_bytes: u64 = 0;
    let mut prev_ul_time = ul_start;
    let mut ul_steady_samples: Vec<f64> = Vec::with_capacity(35);
    let mut ul_post_warmup_bytes_start: Option<u64> = None;
    let mut ul_post_warmup_time_start: Option<Instant> = None;
    let mut smoothed_ul_mbps: f64 = 0.0;

    let mut ul_ticker = tokio::time::interval(Duration::from_millis(SAMPLE_INTERVAL_MS));
    ul_ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    ul_ticker.tick().await;
    while ul_start.elapsed().as_secs_f64() < UPLOAD_DURATION_SECS {
        ul_ticker.tick().await;
        let now = Instant::now();
        let total_now = ul_total_bytes.load(Ordering::Relaxed);
        let delta_bytes = total_now.saturating_sub(prev_ul_bytes);
        let dt = now.duration_since(prev_ul_time).as_secs_f64().max(0.05);
        prev_ul_bytes = total_now;
        prev_ul_time = now;

        let inst_mbps = (delta_bytes as f64 * 8.0) / (dt * 1_000_000.0);
        let elapsed = ul_start.elapsed().as_secs_f64();
        if elapsed >= UPLOAD_WARMUP_SECS {
            if ul_post_warmup_bytes_start.is_none() {
                ul_post_warmup_bytes_start = Some(total_now);
                ul_post_warmup_time_start = Some(now);
            }
            if inst_mbps > 0.05 {
                ul_steady_samples.push(inst_mbps);
            }
        }

        smoothed_ul_mbps = if smoothed_ul_mbps <= 0.01 {
            inst_mbps
        } else {
            smoothed_ul_mbps * 0.45 + inst_mbps * 0.55
        };
        let display_mbps = (smoothed_ul_mbps * 10.0).round() / 10.0;
        let pct = 65.0 + ((elapsed / UPLOAD_DURATION_SECS).min(1.0)) * 35.0;

        let _ = app.emit(
            "speedtest://progress",
            &SpeedTestProgress {
                phase: "upload".into(),
                mbps: display_mbps,
                progress_pct: pct,
                ping_ms: Some(median_ping),
                jitter_ms: Some(jitter_ms),
                download_mbps: Some(download_mbps),
                upload_mbps: Some(display_mbps),
            },
        );
    }

    ul_cancel.store(true, Ordering::Relaxed);
    for h in ul_handles {
        h.abort();
        let _ = h.await;
    }

    let ul_bytes_final = ul_total_bytes.load(Ordering::Relaxed);
    if ul_bytes_final == 0 {
        return Err("Upload speedtest sent 0 acknowledged bytes through Xray tunnel".into());
    }
    let ul_fallback_mbps = match (ul_post_warmup_bytes_start, ul_post_warmup_time_start) {
        (Some(b0), Some(t0)) if ul_bytes_final > b0 => {
            let secs = t0.elapsed().as_secs_f64().max(0.2);
            (((ul_bytes_final - b0) as f64 * 8.0) / (secs * 1_000_000.0) * 10.0).round() / 10.0
        }
        _ => {
            let ul_secs_total = ul_start.elapsed().as_secs_f64().max(0.2);
            ((ul_bytes_final as f64 * 8.0) / (ul_secs_total * 1_000_000.0) * 10.0).round() / 10.0
        }
    };
    let upload_mbps =
        compute_trimmed_mbps(&ul_steady_samples, 0.25, 0.10).unwrap_or(ul_fallback_mbps);

    let entry = SpeedTestHistoryEntry {
        id: format!("h-{}", Uuid::new_v4().simple()),
        server_name: target_node.name.clone(),
        timestamp: Local::now().format("%Y-%m-%d %H:%M").to_string(),
        ping: median_ping,
        jitter: jitter_ms,
        download: download_mbps,
        upload: upload_mbps,
    };

    {
        let mut guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        guard.store.speed_history.insert(0, entry.clone());
        guard.store.speed_history.truncate(10);
    }
    state.persist();

    let _ = app.emit(
        "speedtest://progress",
        &SpeedTestProgress {
            phase: "complete".into(),
            mbps: download_mbps,
            progress_pct: 100.0,
            ping_ms: Some(median_ping),
            jitter_ms: Some(jitter_ms),
            download_mbps: Some(download_mbps),
            upload_mbps: Some(upload_mbps),
        },
    );

    Ok(entry)
}
