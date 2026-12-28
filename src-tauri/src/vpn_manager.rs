use crate::models::{
    AppSettings, LogEntry, PersistedStore, ReleaseUpdateInfo, ServerNode, TelemetryPayload,
    UpdateDownloadProgress, VpnStatusPayload, WindowsAppRule, DEFAULT_PROXY_EXCEPTIONS,
    LEGACY_PROXY_EXCEPTIONS,
};
use crate::network_win::{
    backup_file_path, capture_virtual_screen_rgba, capture_virtual_screen_with_bounds,
    clear_tun_routes_lock, configure_tun_interface, enable_system_proxy,
    ensure_lan_proxy_firewall_rules, get_active_lan_ipv4, is_elevated,
    launch_windows_update_handoff, recover_tun_routes_lock, relaunch_as_admin,
    release_single_instance_mutex, restore_system_proxy, save_tun_routes_lock,
    scan_installed_windows_apps, send_windows_connected_notification, teardown_tun_routes,
    tun_routes_file_path,
};
#[cfg(feature = "standalone-exe")]
use crate::network_win::kill_stale_core_processes;
#[cfg(windows)]
use crate::network_win::CREATE_NO_WINDOW;
use crate::parser::{
    decode_qr_from_bytes, decode_qr_from_rgba, fetch_subscription, normalize_saved_node, parse_any,
    update_node_uri_fields,
};
use crate::tls_probe::{node_needs_auto_cert_pin, resolve_cert_pin_for_node};
use crate::xray_config::{
    build_xray_config_with_overrides, XrayBuildOverrides, HTTP_PORT, SOCKS_PORT, STATS_API_PORT,
};
use crate::xray_stats::query_xray_stats;
use base64::engine::general_purpose::STANDARD as BASE64_STD;
use base64::Engine as _;
use chrono::Local;
use futures_util::future::join_all;
use futures_util::StreamExt;
use sha2::{Digest, Sha256};
use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Cursor, Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State};
use uuid::Uuid;

const MAX_LOG_LINES: usize = 500;
const DEFAULT_QUOTA_HOST: &str = "vpn.metrodens.site";
const UPDATE_MANIFEST_URL: &str =
    "https://raw.githubusercontent.com/Metro-dens/MetroVPN-for-Windows/main/update.json";
const GITHUB_RELEASES_API_URL: &str =
    "https://api.github.com/repos/Metro-dens/MetroVPN-for-Windows/releases/latest";

/// RAII guard that kills and reaps a spawned child process on early error returns
/// unless `.take()` is called to transfer ownership into `InnerState`.
struct ChildGuard(Option<Child>);

impl ChildGuard {
    fn new(child: Child) -> Self {
        Self(Some(child))
    }

    fn as_mut(&mut self) -> Option<&mut Child> {
        self.0.as_mut()
    }

    fn take(&mut self) -> Option<Child> {
        self.0.take()
    }
}

impl Drop for ChildGuard {
    fn drop(&mut self) {
        if let Some(mut child) = self.0.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[derive(Clone)]
pub struct PendingSnipCapture {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
    pub preview_data_url: String,
}

pub struct InnerState {
    pub app_data_dir: PathBuf,
    pub store_path: PathBuf,
    pub store: PersistedStore,
    pub xray_child: Option<Child>,
    pub tun_child: Option<Child>,
    pub status: String, // "Disconnected" | "Connecting" | "Connected" | "Error"
    pub error_message: Option<String>,
    pub connected_at: Option<Instant>,
    pub pinned_server_ips: Vec<String>,
    pub logs: VecDeque<LogEntry>,
    pub telemetry_generation: u64,
    pub last_up_bytes: u64,
    pub last_down_bytes: u64,
    pub pending_snip: Option<PendingSnipCapture>,
}

#[derive(Clone)]
pub struct AppState {
    pub app_data_dir: PathBuf,
    pub connect_lock: Arc<tokio::sync::Mutex<()>>,
    pub connect_generation: Arc<AtomicU64>,
    pub inner: Arc<Mutex<InnerState>>,
}

impl AppState {
    pub fn new(app_data_dir: PathBuf) -> Self {
        let _ = std::fs::create_dir_all(&app_data_dir);
        #[cfg(feature = "standalone-exe")]
        ensure_standalone_core(&app_data_dir);
        let store_path = app_data_dir.join("metrovpn_store.json");

        // Crash recovery: restore Windows proxy registry & stale TUN routes if lock files survived
        let backup_path = backup_file_path(&app_data_dir);
        let recovered_proxy = restore_system_proxy(&backup_path).unwrap_or(false);
        let tun_lock_path = tun_routes_file_path(&app_data_dir);
        let recovered_tun = recover_tun_routes_lock(&tun_lock_path);

        let mut store = load_store(&store_path);
        let before_servers = store.servers.clone();
        let mut settings_migrated = false;
        for srv in &mut store.servers {
            normalize_saved_node(srv);
        }
        if store.settings.system_proxy_exceptions.trim() == LEGACY_PROXY_EXCEPTIONS {
            store.settings.system_proxy_exceptions = DEFAULT_PROXY_EXCEPTIONS.to_string();
            settings_migrated = true;
        }
        // Always enforce fixed SOCKS5 (10808) & HTTP (10809) ports matching Android XrayConfigBuilder
        store.settings.socks_port = SOCKS_PORT;
        store.settings.http_port = HTTP_PORT;
        if store.servers.is_empty() && store.settings.active_node_id.is_some() {
            store.settings.active_node_id = None;
            settings_migrated = true;
        }
        if store.servers != before_servers || settings_migrated || store.servers.is_empty() {
            save_store(&store_path, &store);
        }

        let mut logs = VecDeque::with_capacity(MAX_LOG_LINES);
        if recovered_proxy {
            logs.push_back(make_log(
                "Warning",
                "Recovered Windows System Proxy settings from a previous unclean exit",
            ));
        }
        if recovered_tun {
            logs.push_back(make_log(
                "Warning",
                "Recovered Windows TUN routing table from a previous unclean exit",
            ));
        }
        logs.push_back(make_log(
            "Info",
            "Metrovpn Desktop engine ready (Xray-core v26.12.22 • Fixed SOCKS:10808 / HTTP:10809)",
        ));

        Self {
            app_data_dir: app_data_dir.clone(),
            connect_lock: Arc::new(tokio::sync::Mutex::new(())),
            connect_generation: Arc::new(AtomicU64::new(0)),
            inner: Arc::new(Mutex::new(InnerState {
                app_data_dir,
                store_path,
                store,
                xray_child: None,
                tun_child: None,
                status: "Disconnected".into(),
                error_message: None,
                connected_at: None,
                pinned_server_ips: Vec::new(),
                logs,
                telemetry_generation: 0,
                last_up_bytes: 0,
                last_down_bytes: 0,
                pending_snip: None,
            })),
        }
    }

    pub fn persist(&self) {
        if let Ok(guard) = self.inner.lock() {
            save_store(&guard.store_path, &guard.store);
        }
    }

    pub fn push_log(&self, app: Option<&AppHandle>, tag: &str, msg: &str) {
        let entry = make_log(tag, msg);
        if let Ok(mut guard) = self.inner.lock() {
            if guard.logs.len() >= MAX_LOG_LINES {
                guard.logs.pop_front();
            }
            guard.logs.push_back(entry.clone());
        }
        if let Some(handle) = app {
            let _ = handle.emit("vpn://log", &entry);
        }
    }

    pub fn cleanup_all(&self) {
        let (xray_child, tun_child, pinned_ips, backup_path, tun_lock_path) = {
            let Ok(mut guard) = self.inner.lock() else {
                return;
            };
            guard.telemetry_generation = guard.telemetry_generation.wrapping_add(1);
            guard.status = "Disconnected".into();
            guard.connected_at = None;
            save_store(&guard.store_path, &guard.store);
            (
                guard.xray_child.take(),
                guard.tun_child.take(),
                std::mem::take(&mut guard.pinned_server_ips),
                backup_file_path(&guard.app_data_dir),
                tun_routes_file_path(&guard.app_data_dir),
            )
        };

        if let Some(mut child) = tun_child {
            let _ = child.kill();
            let _ = child.wait();
        }
        if !pinned_ips.is_empty() || tun_lock_path.exists() {
            teardown_tun_routes(&pinned_ips);
            clear_tun_routes_lock(&tun_lock_path);
        }

        if let Some(mut child) = xray_child {
            let _ = child.kill();
            let _ = child.wait();
        }

        let _ = restore_system_proxy(&backup_path);
    }

    /// Panic-safe cleanup that never blocks/deadlocks if the panic occurred while holding `inner`.
    pub fn cleanup_all_panic_safe(&self) {
        if let Ok(mut guard) = self.inner.try_lock() {
            if let Some(mut child) = guard.tun_child.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
            let pinned = std::mem::take(&mut guard.pinned_server_ips);
            if !pinned.is_empty() {
                teardown_tun_routes(&pinned);
            }
            if let Some(mut child) = guard.xray_child.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
        let tun_lock = tun_routes_file_path(&self.app_data_dir);
        let _ = recover_tun_routes_lock(&tun_lock);
        let backup_path = backup_file_path(&self.app_data_dir);
        let _ = restore_system_proxy(&backup_path);
    }
}

pub fn make_log(tag: &str, msg: &str) -> LogEntry {
    LogEntry {
        id: format!("l-{}", Uuid::new_v4().simple()),
        time: Local::now().format("%H:%M:%S").to_string(),
        tag: tag.to_string(),
        msg: msg.to_string(),
    }
}

fn load_store(path: &Path) -> PersistedStore {
    if let Ok(raw) = std::fs::read_to_string(path) {
        if let Ok(parsed) = serde_json::from_str::<PersistedStore>(&raw) {
            return parsed;
        }
    }
    PersistedStore::default()
}

fn save_store(path: &Path, store: &PersistedStore) {
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(store) {
        let tmp_path = path.with_extension("json.tmp");
        if std::fs::write(&tmp_path, &json).is_ok() {
            if std::fs::rename(&tmp_path, path).is_err() {
                let _ = std::fs::write(path, json);
                let _ = std::fs::remove_file(&tmp_path);
            }
        } else {
            let _ = std::fs::write(path, json);
        }
    }
}

pub fn emit_servers(app: &AppHandle, state: &AppState) {
    if let Ok(guard) = state.inner.lock() {
        let _ = app.emit("vpn://servers-updated", &guard.store.servers);
    }
}

pub fn resolve_sidecar_path(app: &AppHandle, base_name: &str) -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| format!("Cannot resolve exe path: {e}"))?;
    let exe_dir = exe
        .parent()
        .ok_or_else(|| "Cannot resolve exe directory".to_string())?;

    let candidates = [
        exe_dir.join(format!("{base_name}.exe")),
        exe_dir.join(format!("{base_name}-x86_64-pc-windows-msvc.exe")),
        exe_dir.join(format!("binaries/{base_name}.exe")),
        exe_dir.join(format!("binaries/{base_name}-x86_64-pc-windows-msvc.exe")),
        exe_dir.join(base_name),
    ];

    for c in &candidates {
        if c.exists() {
            return Ok(c.clone());
        }
    }

    if let Ok(res_dir) = app.path().resource_dir() {
        let r_candidates = [
            res_dir.join(format!("{base_name}.exe")),
            res_dir.join(format!("binaries/{base_name}-x86_64-pc-windows-msvc.exe")),
        ];
        for c in &r_candidates {
            if c.exists() {
                return Ok(c.clone());
            }
        }
    }

    if let Ok(data_dir) = app.path().app_data_dir() {
        let core_candidate = data_dir.join("core").join(format!("{base_name}.exe"));
        if core_candidate.exists() {
            return Ok(core_candidate);
        }
    }

    Err(format!(
        "Sidecar binary '{base_name}.exe' not found next to application executable"
    ))
}

pub fn resolve_resource_dir(app: &AppHandle) -> PathBuf {
    if let Ok(res_dir) = app.path().resource_dir() {
        if res_dir.join("resources").join("wintun.dll").exists() {
            return res_dir.join("resources");
        }
        if res_dir.join("wintun.dll").exists() || res_dir.join("geoip.dat").exists() {
            return res_dir;
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            if dir.join("resources").exists() {
                return dir.join("resources");
            }
            if dir.join("wintun.dll").exists() || dir.join("geoip.dat").exists() {
                return dir.to_path_buf();
            }
        }
    }
    if let Ok(data_dir) = app.path().app_data_dir() {
        let core_dir = data_dir.join("core");
        if core_dir.join("wintun.dll").exists() || core_dir.join("geoip.dat").exists() {
            return core_dir;
        }
    }
    PathBuf::from(".")
}

#[cfg(feature = "standalone-exe")]
fn ensure_standalone_core(app_data_dir: &Path) {
    use flate2::read::GzDecoder;
    use std::io::Read;

    let core_dir = app_data_dir.join("core");
    let _ = std::fs::create_dir_all(&core_dir);

    let embedded: &[(&str, &[u8])] = &[
        ("xray.exe", include_bytes!("../embedded/xray.exe.gz")),
        ("tun2socks.exe", include_bytes!("../embedded/tun2socks.exe.gz")),
        ("wintun.dll", include_bytes!("../embedded/wintun.dll.gz")),
        ("geoip.dat", include_bytes!("../embedded/geoip.dat.gz")),
        ("geosite.dat", include_bytes!("../embedded/geosite.dat.gz")),
    ];

    let version_stamp_path = core_dir.join(".core-version");
    let current_ver = env!("CARGO_PKG_VERSION");
    let needs_upgrade = std::fs::read_to_string(&version_stamp_path)
        .map(|v| v.trim() != current_ver)
        .unwrap_or(true);

    if needs_upgrade {
        kill_stale_core_processes();
    }

    let mut all_ok = true;
    for (name, gz_bytes) in embedded {
        let dest = core_dir.join(name);
        if !needs_upgrade && dest.exists() {
            continue;
        }
        let mut decoder = GzDecoder::new(*gz_bytes);
        let mut out = Vec::new();
        if decoder.read_to_end(&mut out).is_ok() {
            if std::fs::write(&dest, out).is_err() {
                all_ok = false;
            }
        } else {
            all_ok = false;
        }
    }

    if all_ok {
        let _ = std::fs::write(&version_stamp_path, current_ver);
    }
}

fn classify_xray_log(line: &str) -> (&'static str, String) {
    let lower = line.to_lowercase();
    let tag = if lower.contains("vcn") || lower.contains("verifypeercert") || lower.contains("reality") {
        "VCN"
    } else if lower.contains("tls") || lower.contains("x509") || lower.contains("cert") {
        "TLS"
    } else if lower.contains("dns") {
        "DNS"
    } else if lower.contains("error") || lower.contains("failed") || lower.contains("warn") {
        "Warning"
    } else {
        "Info"
    };
    (tag, line.trim().to_string())
}

fn spawn_hidden_process(
    bin_path: &Path,
    args: &[&str],
    working_dir: Option<&Path>,
    asset_dir: Option<&Path>,
) -> Result<Child, String> {
    let mut cmd = Command::new(bin_path);
    cmd.args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    if let Some(wd) = working_dir {
        cmd.current_dir(wd);
    }
    if let Some(ad) = asset_dir {
        cmd.env("XRAY_LOCATION_ASSET", ad);
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    cmd.spawn()
        .map_err(|e| format!("Failed to spawn {}: {e}", bin_path.display()))
}

fn pipe_child_logs(child: &mut Child, app: AppHandle, state: AppState, prefix: &'static str) {
    if let Some(stdout) = child.stdout.take() {
        let app_c = app.clone();
        let st_c = state.clone();
        std::thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines().map_while(Result::ok) {
                if !line.trim().is_empty() {
                    let (tag, msg) = classify_xray_log(&line);
                    st_c.push_log(Some(&app_c), tag, &format!("{prefix}{msg}"));
                }
            }
        });
    }
    if let Some(stderr) = child.stderr.take() {
        let app_c = app;
        let st_c = state;
        std::thread::spawn(move || {
            let reader = BufReader::new(stderr);
            for line in reader.lines().map_while(Result::ok) {
                if !line.trim().is_empty() {
                    let (tag, msg) = classify_xray_log(&line);
                    st_c.push_log(Some(&app_c), tag, &format!("{prefix}{msg}"));
                }
            }
        });
    }
}

pub fn update_tray_icon_state(app: &AppHandle, connected: bool) {
    if let Some(tray) = app.tray_by_id("metrovpn-tray") {
        let bytes: &[u8] = if connected {
            include_bytes!("../icons/tray-connected.png")
        } else {
            include_bytes!("../icons/tray-disconnected.png")
        };
        if let Ok(img) = tauri::image::Image::from_bytes(bytes) {
            let _ = tray.set_icon(Some(img));
        }
        let tip = if connected {
            "Metrovpn • Protected"
        } else {
            "Metrovpn • Disconnected"
        };
        let _ = tray.set_tooltip(Some(tip));
    }
}

pub fn emit_status(app: &AppHandle, state: &AppState) {
    let payload = {
        let Ok(guard) = state.inner.lock() else {
            return;
        };
        VpnStatusPayload {
            status: guard.status.clone(),
            message: guard.error_message.clone(),
            active_node_id: guard.store.settings.active_node_id.clone(),
            system_mode: guard.store.settings.system_mode.clone(),
            elapsed_secs: guard
                .connected_at
                .map(|t| t.elapsed().as_secs())
                .unwrap_or(0),
            local_lan_ip: get_active_lan_ipv4(),
        }
    };
    update_tray_icon_state(app, payload.status == "Connected");
    let _ = app.emit("vpn://status", &payload);
}

fn set_connect_error(app: &AppHandle, state: &AppState, msg: &str) {
    if let Ok(mut g) = state.inner.lock() {
        g.status = "Error".into();
        g.error_message = Some(msg.to_string());
    }
    emit_status(app, state);
}

fn resolve_tun_dns_ipv4(settings: &AppSettings) -> String {
    match settings.dns_resolver.as_str() {
        "Cloudflare 1.1.1.2" => "1.1.1.2".to_string(),
        "Google 8.8.8.8" => "8.8.8.8".to_string(),
        "Quad9 9.9.9.9" => "9.9.9.9".to_string(),
        "Custom DoH" => {
            if let Ok(parsed) = url::Url::parse(settings.custom_doh_url.trim()) {
                if let Some(host) = parsed.host_str() {
                    if host.parse::<Ipv4Addr>().is_ok() {
                        return host.to_string();
                    }
                }
            }
            "1.1.1.1".to_string()
        }
        _ => "1.1.1.1".to_string(),
    }
}

pub async fn disconnect_internal(app: &AppHandle, state: &AppState, log_msg: &str) {
    state.connect_generation.fetch_add(1, Ordering::SeqCst);
    let _guard = state.connect_lock.lock().await;
    state.cleanup_all();
    state.push_log(Some(app), "Info", log_msg);
    emit_status(app, state);
}

pub async fn connect_internal(
    app: AppHandle,
    state: AppState,
    server_id: String,
    mode: String,
) -> Result<VpnStatusPayload, String> {
    let mode_norm = if mode.eq_ignore_ascii_case("TUN") {
        "TUN".to_string()
    } else {
        "PROXY".to_string()
    };

    if mode_norm == "TUN" && !is_elevated() {
        return Err("ADMIN_REQUIRED".into());
    }

    let my_connect_gen = state.connect_generation.fetch_add(1, Ordering::SeqCst) + 1;
    let _conn_guard = state.connect_lock.lock().await;
    if state.connect_generation.load(Ordering::SeqCst) != my_connect_gen {
        return Err("Connection superseded by a newer request".into());
    }

    // Validate server_id exists BEFORE tearing down existing tunnel or mutating state
    let node_exists = state
        .inner
        .lock()
        .map_err(|_| "State lock poisoned".to_string())?
        .store
        .servers
        .iter()
        .any(|s| s.id == server_id);
    if !node_exists {
        return Err(format!("Server node '{server_id}' not found"));
    }

    // Tear down any existing tunnel cleanly first
    state.cleanup_all();

    let (node, settings, app_data_dir, last_log_id_before) = {
        let mut guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        let node = guard
            .store
            .servers
            .iter()
            .find(|s| s.id == server_id)
            .cloned()
            .ok_or_else(|| format!("Server node '{server_id}' not found"))?;
        guard.status = "Connecting".into();
        guard.error_message = None;
        guard.store.settings.system_mode = mode_norm.clone();
        guard.store.settings.active_node_id = Some(server_id.clone());
        let settings = guard.store.settings.clone();
        let dir = guard.app_data_dir.clone();
        let last_id = guard.logs.back().map(|l| l.id.clone());
        save_store(&guard.store_path, &guard.store);
        (node, settings, dir, last_id)
    };

    emit_status(&app, &state);
    state.push_log(
        Some(&app),
        "TLS",
        &format!(
            "Dialing {} ({}) via {} [{}]...",
            node.name, node.sni, settings.tunnel_profile, mode_norm
        ),
    );

    let socks_port = SOCKS_PORT;
    let http_port = HTTP_PORT;

    // Pre-resolve server domain IPv4s ONCE before starting Xray or modifying Windows routes.
    // Filter strictly to IPv4 literals so IPv6 addresses are never fed to IPv4 `route add`.
    let pre_resolved_ipv4s: Vec<String> = if let Ok(ip) = node.address.parse::<IpAddr>() {
        match ip {
            IpAddr::V4(v4) => vec![v4.to_string()],
            IpAddr::V6(_) => Vec::new(),
        }
    } else {
        let addr_clone = node.address.clone();
        let port = node.port;
        tokio::task::spawn_blocking(move || {
            std::net::ToSocketAddrs::to_socket_addrs(&(addr_clone.as_str(), port))
                .map(|addrs| {
                    let mut ips = Vec::new();
                    for addr in addrs {
                        if let SocketAddr::V4(v4) = addr {
                            let ip = v4.ip().to_string();
                            if !ips.contains(&ip) {
                                ips.push(ip);
                            }
                        }
                    }
                    ips
                })
                .unwrap_or_default()
        })
        .await
        .unwrap_or_default()
    };

    if state.connect_generation.load(Ordering::SeqCst) != my_connect_gen {
        return Err("Connection cancelled".into());
    }

    let dial_ip_override: Option<&str> = if mode_norm == "TUN"
        && node.address.parse::<IpAddr>().is_err()
        && !pre_resolved_ipv4s.is_empty()
    {
        Some(pre_resolved_ipv4s[0].as_str())
    } else {
        None
    };

    if let Some(resolved_ip) = dial_ip_override {
        state.push_log(
            Some(&app),
            "DNS",
            &format!("Pre-resolved {} -> {} for direct TUN dial", node.address, resolved_ip),
        );
    }

    // Xray-core v26+ removed "allowInsecure": true (exit 23). When a node requests
    // allowInsecure=1, Allow Insecure Fallback, or IP-only TLS without VCN, probe the
    // server's leaf X.509 SHA-256 over TLS and emit pinnedPeerCertSha256 instead.
    let cert_pin_override = if node_needs_auto_cert_pin(&node, &settings) {
        state.push_log(
            Some(&app),
            "TLS",
            "Probing server leaf certificate SHA-256 for Xray v26.12.22 pinnedPeerCertSha256...",
        );
        match resolve_cert_pin_for_node(&node, &settings, dial_ip_override).await {
            Some(pin) => {
                let short_pin = &pin[..pin.len().min(16)];
                state.push_log(
                    Some(&app),
                    "TLS",
                    &format!("Pinned server leaf certificate SHA-256 ({short_pin}...)"),
                );
                Some(pin)
            }
            None => {
                state.push_log(
                    Some(&app),
                    "Warning",
                    "TLS leaf certificate probe did not respond; continuing with standard TLS verification",
                );
                None
            }
        }
    } else {
        None
    };

    if state.connect_generation.load(Ordering::SeqCst) != my_connect_gen {
        return Err("Connection cancelled".into());
    }

    let lan_udp_ip = if settings.lan_proxy_sharing {
        Some(get_active_lan_ipv4())
    } else {
        None
    };

    // Build and write runtime Xray config.json
    let mut runtime_cfg = build_xray_config_with_overrides(
        &node,
        &settings,
        socks_port,
        http_port,
        true,
        XrayBuildOverrides {
            dial_ip_override,
            cert_pin_override: cert_pin_override.as_deref(),
            lan_udp_ip_override: lan_udp_ip.as_deref(),
        },
    );

    if mode_norm == "TUN" && node.address.parse::<IpAddr>().is_err() && !pre_resolved_ipv4s.is_empty() {
        if let Some(dns_obj) = runtime_cfg.get_mut("dns").and_then(|d| d.as_object_mut()) {
            let mut hosts = serde_json::Map::new();
            hosts.insert(node.address.clone(), serde_json::json!(pre_resolved_ipv4s));
            dns_obj.insert("hosts".to_string(), serde_json::Value::Object(hosts));
        }
    }

    let config_path = app_data_dir.join("xray-runtime.json");
    let cfg_pretty = match serde_json::to_string_pretty(&runtime_cfg) {
        Ok(s) => s,
        Err(e) => {
            let msg = format!("Failed to serialize Xray config: {e}");
            set_connect_error(&app, &state, &msg);
            return Err(msg);
        }
    };
    if let Err(e) = std::fs::write(&config_path, cfg_pretty) {
        let msg = format!("Failed to write Xray runtime config: {e}");
        set_connect_error(&app, &state, &msg);
        return Err(msg);
    }

    let xray_bin = match resolve_sidecar_path(&app, "xray") {
        Ok(p) => p,
        Err(e) => {
            set_connect_error(&app, &state, &e);
            return Err(e);
        }
    };
    let res_dir = resolve_resource_dir(&app);

    let cfg_str = config_path.to_string_lossy().to_string();
    let mut xray_guard = match spawn_hidden_process(
        &xray_bin,
        &["run", "-c", &cfg_str],
        Some(&app_data_dir),
        Some(&res_dir),
    ) {
        Ok(c) => ChildGuard::new(c),
        Err(e) => {
            set_connect_error(&app, &state, &e);
            return Err(e);
        }
    };

    if let Some(child) = xray_guard.as_mut() {
        pipe_child_logs(child, app.clone(), state.clone(), "");
    }

    // Wait up to 2500ms for Xray to bind local SOCKS5 (10808) & HTTP (10809) ports and verify it didn't exit early
    let mut xray_ready = false;
    for _ in 0..50 {
        if state.connect_generation.load(Ordering::SeqCst) != my_connect_gen {
            return Err("Connection cancelled".into());
        }
        if let Some(child) = xray_guard.as_mut() {
            if let Ok(Some(exit_status)) = child.try_wait() {
                tokio::time::sleep(Duration::from_millis(80)).await;
                let last_xray_err = state.inner.lock().ok().and_then(|g| {
                    let start_idx = last_log_id_before
                        .as_deref()
                        .and_then(|prev_id| g.logs.iter().rposition(|l| l.id == prev_id).map(|i| i + 1))
                        .unwrap_or(0);
                    g.logs
                        .iter()
                        .skip(start_idx)
                        .rev()
                        .find(|l| {
                            let lc = l.msg.to_lowercase();
                            lc.contains("failed") || lc.contains("error") || lc.contains("invalid")
                        })
                        .or_else(|| g.logs.back())
                        .map(|l| l.msg.clone())
                });
                let msg = match last_xray_err {
                    Some(detail) => format!("Xray-core exited ({exit_status}): {detail}"),
                    None => format!("Xray-core exited prematurely ({exit_status})"),
                };
                set_connect_error(&app, &state, &msg);
                return Err(msg);
            }
        }
        if tokio::net::TcpStream::connect(("127.0.0.1", socks_port))
            .await
            .is_ok()
        {
            xray_ready = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    if !xray_ready {
        state.push_log(Some(&app), "Warning", "Xray-core still warming up SOCKS5 listener on 10808...");
    }

    if state.connect_generation.load(Ordering::SeqCst) != my_connect_gen {
        return Err("Connection cancelled".into());
    }

    // Apply Windows traffic routing (System Proxy or Wintun TUN)
    let mut tun_guard: Option<ChildGuard> = None;
    let mut pinned_ips: Vec<String> = Vec::new();

    if mode_norm == "TUN" {
        let tun_bin = match resolve_sidecar_path(&app, "tun2socks") {
            Ok(p) => p,
            Err(e) => {
                set_connect_error(&app, &state, &e);
                return Err(e);
            }
        };

        // Ensure wintun.dll exists next to tun2socks.exe (required by Windows LOAD_LIBRARY_SEARCH_APPLICATION_DIR).
        // If the install directory is read-only, stage both into writable %AppData%\...\core.
        let mut effective_tun_bin = tun_bin.clone();
        let wintun_src = res_dir.join("wintun.dll");
        if let Some(tun_dir) = tun_bin.parent() {
            let wintun_dst = tun_dir.join("wintun.dll");
            if wintun_src.exists() && !wintun_dst.exists() {
                if let Err(err) = std::fs::copy(&wintun_src, &wintun_dst) {
                    let stage_dir = app_data_dir.join("core");
                    let _ = std::fs::create_dir_all(&stage_dir);
                    let staged_bin = stage_dir.join("tun2socks.exe");
                    let staged_dll = stage_dir.join("wintun.dll");
                    if std::fs::copy(&tun_bin, &staged_bin).is_ok()
                        && std::fs::copy(&wintun_src, &staged_dll).is_ok()
                    {
                        effective_tun_bin = staged_bin;
                    } else {
                        state.push_log(
                            Some(&app),
                            "Warning",
                            &format!("Could not copy wintun.dll next to tun2socks.exe: {err}"),
                        );
                    }
                }
            }
        }

        let mtu_str = settings.mtu.to_string();
        let proxy_arg = format!("socks5://127.0.0.1:{socks_port}");
        let tun_cwd = effective_tun_bin.parent().unwrap_or(&res_dir);
        // tun2socks v2.7.0 uses spf13/pflag: long flags MUST use double-dashes (--device, --proxy, --mtu)
        let mut spawned_tun = match spawn_hidden_process(
            &effective_tun_bin,
            &[
                "--device",
                "tun://Metrovpn-TUN",
                "--proxy",
                &proxy_arg,
                "--mtu",
                &mtu_str,
                "--loglevel",
                "warn",
            ],
            Some(tun_cwd),
            None,
        ) {
            Ok(c) => ChildGuard::new(c),
            Err(e) => {
                set_connect_error(&app, &state, &e);
                return Err(e);
            }
        };
        if let Some(child) = spawned_tun.as_mut() {
            pipe_child_logs(child, app.clone(), state.clone(), "[TUN] ");
        }

        tokio::time::sleep(Duration::from_millis(900)).await;
        if state.connect_generation.load(Ordering::SeqCst) != my_connect_gen {
            return Err("Connection cancelled".into());
        }
        if let Some(child) = spawned_tun.as_mut() {
            if let Ok(Some(exit_status)) = child.try_wait() {
                let last_tun_err = state
                    .inner
                    .lock()
                    .ok()
                    .and_then(|g| {
                        g.logs
                            .iter()
                            .rev()
                            .find(|l| l.msg.starts_with("[TUN] "))
                            .map(|l| l.msg.clone())
                    });
                let msg = match last_tun_err {
                    Some(detail) => format!("tun2socks exited ({exit_status}): {detail}"),
                    None => format!("tun2socks exited early ({exit_status}) — ensure Wintun driver is allowed"),
                };
                set_connect_error(&app, &state, &msg);
                return Err(msg);
            }
        }

        let dns_ip = resolve_tun_dns_ipv4(&settings);
        let server_host = node.address.clone();
        let server_port = node.port;
        let pre_resolved_clone = pre_resolved_ipv4s.clone();
        let mtu = settings.mtu;
        let tun_cfg_res = tokio::task::spawn_blocking(move || {
            configure_tun_interface(
                "Metrovpn-TUN",
                &server_host,
                server_port,
                &pre_resolved_clone,
                &dns_ip,
                mtu,
            )
        })
        .await
        .map_err(|e| format!("TUN configuration task failed: {e}"));

        pinned_ips = match tun_cfg_res {
            Ok(Ok(ips)) => ips,
            Ok(Err(e)) | Err(e) => {
                set_connect_error(&app, &state, &e);
                return Err(e);
            }
        };

        if state.connect_generation.load(Ordering::SeqCst) != my_connect_gen {
            teardown_tun_routes(&pinned_ips);
            return Err("Connection cancelled".into());
        }

        save_tun_routes_lock(&tun_routes_file_path(&app_data_dir), &pinned_ips);
        tun_guard = Some(spawned_tun);
        state.push_log(
            Some(&app),
            "VCN",
            &format!("Wintun adapter 'Metrovpn-TUN' active (MTU {} B)", settings.mtu),
        );
    } else {
        let backup_path = backup_file_path(&app_data_dir);
        if let Err(e) = enable_system_proxy(
            &backup_path,
            http_port,
            settings.bypass_lan,
            &settings.system_proxy_exceptions,
        ) {
            set_connect_error(&app, &state, &e);
            return Err(e);
        }
        state.push_log(
            Some(&app),
            "VCN",
            &format!(
                "Windows System Proxy active on 127.0.0.1:{http_port} (WinINET refreshed)"
            ),
        );
    }

    if settings.lan_proxy_sharing {
        let lan_ip = lan_udp_ip.unwrap_or_else(get_active_lan_ipv4);
        let fw_res = tokio::task::spawn_blocking(move || {
            ensure_lan_proxy_firewall_rules(socks_port, http_port)
        })
        .await;
        match fw_res {
            Ok(Ok(())) => {
                state.push_log(
                    Some(&app),
                    "Info",
                    &format!("LAN Proxy Sharing bound to {lan_ip}:{socks_port} (SOCKS5) / :{http_port} (HTTP) — Windows Firewall allowed"),
                );
            }
            Ok(Err(warn_msg)) => {
                state.push_log(
                    Some(&app),
                    "Warning",
                    &format!("LAN Proxy Sharing bound to {lan_ip}:{socks_port} (SOCKS5) / :{http_port} (HTTP) — {warn_msg}"),
                );
            }
            Err(_) => {
                state.push_log(
                    Some(&app),
                    "Info",
                    &format!("LAN Proxy Sharing bound to {lan_ip}:{socks_port} (SOCKS5) / :{http_port} (HTTP)"),
                );
            }
        }
    }

    let gen = {
        let mut guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        guard.xray_child = xray_guard.take();
        guard.tun_child = tun_guard.as_mut().and_then(ChildGuard::take);
        guard.pinned_server_ips = pinned_ips;
        guard.status = "Connected".into();
        guard.error_message = None;
        guard.connected_at = Some(Instant::now());
        guard.last_up_bytes = 0;
        guard.last_down_bytes = 0;
        guard.telemetry_generation = guard.telemetry_generation.wrapping_add(1);
        guard.telemetry_generation
    };

    emit_status(&app, &state);
    send_windows_connected_notification(&node.name, &mode_norm);
    spawn_telemetry_loop(app.clone(), state.clone(), gen);

    // Post-connect real traffic verification (detects silent TLS/x509/UUID/ISP blocks immediately)
    let app_v = app.clone();
    let state_v = state.clone();
    let test_url = settings.latency_test_url.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(450)).await;
        let still_same_gen = state_v
            .inner
            .lock()
            .map(|g| g.telemetry_generation == gen && g.status == "Connected")
            .unwrap_or(false);
        if !still_same_gen {
            return;
        }
        match verify_tunnel_probe(&test_url).await {
            Ok(ms) => {
                state_v.push_log(
                    Some(&app_v),
                    "VCN",
                    &format!("Live TLS tunnel verified OK (HTTP 204 in {ms} ms)"),
                );
            }
            Err(probe_err) => {
                // Inspect recent Xray stderr logs to surface exact TLS/x509 cause
                let tls_hint = state_v.inner.lock().ok().and_then(|g| {
                    g.logs.iter().rev().take(25).find_map(|l| {
                        let lc = l.msg.to_lowercase();
                        if lc.contains("peer cert is invalid")
                            || lc.contains("x509:")
                            || lc.contains("failed to verify certificate")
                            || lc.contains("certificate is valid for")
                        {
                            Some("TLS certificate mismatch — toggle 'Strict VCN Cert Pinning' off (or enable Allow Insecure) in Settings".to_string())
                        } else if lc.contains("remote error: tls:") || lc.contains("tls: ") {
                            Some(format!("TLS handshake error: {}", l.msg))
                        } else if lc.contains("invalid user") || lc.contains("rejected") {
                            Some(format!("Server rejected credentials: {}", l.msg))
                        } else {
                            None
                        }
                    })
                });
                let diag = tls_hint.unwrap_or_else(|| {
                    format!("Tunnel check warning ({probe_err}) — open Logs for details")
                });
                state_v.push_log(Some(&app_v), "Warning", &diag);
                let should_emit = if let Ok(mut g) = state_v.inner.lock() {
                    if g.telemetry_generation == gen && g.status == "Connected" {
                        g.error_message = Some(diag);
                        true
                    } else {
                        false
                    }
                } else {
                    false
                };
                if should_emit {
                    emit_status(&app_v, &state_v);
                }
            }
        }
    });

    // Automatically sync 3x-ui inbound client quota for ALL VLESS nodes 500ms after tunnel is up
    let app_q = app.clone();
    let state_q = state.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(500)).await;
        let _ = sync_all_quotas_internal(&app_q, &state_q).await;
    });

    let guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
    Ok(VpnStatusPayload {
        status: guard.status.clone(),
        message: None,
        active_node_id: guard.store.settings.active_node_id.clone(),
        system_mode: guard.store.settings.system_mode.clone(),
        elapsed_secs: 0,
        local_lan_ip: get_active_lan_ipv4(),
    })
}

async fn verify_tunnel_probe(test_url_raw: &str) -> Result<u64, String> {
    let url = if test_url_raw.trim().is_empty() {
        "https://www.gstatic.com/generate_204"
    } else {
        test_url_raw.trim()
    };
    let proxy = reqwest::Proxy::all(format!("socks5h://127.0.0.1:{SOCKS_PORT}"))
        .map_err(|e| format!("SOCKS5 proxy error: {e}"))?;
    let client = reqwest::Client::builder()
        .proxy(proxy)
        .timeout(Duration::from_secs(6))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let start = Instant::now();
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("{e}"))?;
    let code = resp.status().as_u16();
    if code == 204 || (200..400).contains(&code) {
        Ok(start.elapsed().as_millis().max(1) as u64)
    } else {
        Err(format!("HTTP {code}"))
    }
}

#[tauri::command]
pub async fn verify_tunnel(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<u64, String> {
    let (is_connected, test_url) = {
        let guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        (
            guard.status == "Connected",
            guard.store.settings.latency_test_url.clone(),
        )
    };
    if !is_connected {
        return Err("VPN is not connected".into());
    }
    let ms = verify_tunnel_probe(&test_url).await?;
    state.push_log(
        Some(&app),
        "VCN",
        &format!("Manual tunnel self-test passed (HTTP 204 in {ms} ms)"),
    );
    Ok(ms)
}

fn spawn_telemetry_loop(app: AppHandle, state: AppState, generation: u64) {
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(1));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        let mut ticks: u64 = 0;
        loop {
            interval.tick().await;
            ticks = ticks.wrapping_add(1);

            let (still_active, elapsed, prev_down, prev_up, crashed_msg) = {
                let Ok(mut guard) = state.inner.lock() else {
                    break;
                };
                if guard.telemetry_generation != generation || guard.status != "Connected" {
                    break;
                }
                let mut crash: Option<String> = None;
                if let Some(ref mut xc) = guard.xray_child {
                    if let Ok(Some(st)) = xc.try_wait() {
                        crash = Some(format!("Xray-core exited unexpectedly ({st})"));
                    }
                }
                if crash.is_none() {
                    if let Some(ref mut tc) = guard.tun_child {
                        if let Ok(Some(st)) = tc.try_wait() {
                            crash = Some(format!("TUN adapter process exited unexpectedly ({st})"));
                        }
                    }
                }
                (
                    true,
                    guard
                        .connected_at
                        .map(|t| t.elapsed().as_secs())
                        .unwrap_or(0),
                    guard.last_down_bytes,
                    guard.last_up_bytes,
                    crash,
                )
            };

            if let Some(msg) = crashed_msg {
                state.cleanup_all();
                state.push_log(Some(&app), "Warning", &msg);
                set_connect_error(&app, &state, &msg);
                break;
            }

            if !still_active {
                break;
            }

            let stats_res = query_xray_stats(STATS_API_PORT).await;
            let (total_down, total_up, down_bps, up_bps) = match stats_res {
                Ok(totals) => {
                    let d = totals.downlink_bytes.saturating_sub(prev_down);
                    let u = totals.uplink_bytes.saturating_sub(prev_up);
                    (totals.downlink_bytes, totals.uplink_bytes, d, u)
                }
                Err(_) => {
                    // Preserve previous cumulative byte totals on transient stats API errors
                    (prev_down, prev_up, 0, 0)
                }
            };
            let delta_bytes = down_bps.saturating_add(up_bps);

            let active_quota_gb = if let Ok(mut guard) = state.inner.lock() {
                if guard.telemetry_generation != generation {
                    break;
                }
                guard.last_down_bytes = total_down;
                guard.last_up_bytes = total_up;

                let mut quota_now = None;
                if let Some(active_id) = guard.store.settings.active_node_id.clone() {
                    if let Some(node) = guard.store.servers.iter_mut().find(|s| s.id == active_id) {
                        if delta_bytes > 0 {
                            node.quota_down_bytes = node.quota_down_bytes.saturating_add(down_bps);
                            node.quota_up_bytes = node.quota_up_bytes.saturating_add(up_bps);
                            let delta_gb = (delta_bytes as f64) / 1_073_741_824.0;
                            node.quota_used_gb += delta_gb;
                        }
                        quota_now = Some(node.quota_used_gb);
                    }
                }
                if delta_bytes > 0 && ticks.is_multiple_of(10) {
                    save_store(&guard.store_path, &guard.store);
                }
                quota_now
            } else {
                None
            };

            // Re-sync 3x-ui server quotas across ALL nodes every 45 seconds while connected
            if ticks.is_multiple_of(45) {
                let app_c = app.clone();
                let st_c = state.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = sync_all_quotas_internal(&app_c, &st_c).await;
                });
            }

            let payload = TelemetryPayload {
                down_bps,
                up_bps,
                total_down,
                total_up,
                elapsed_secs: elapsed,
                active_node_quota_used_gb: active_quota_gb,
            };
            let _ = app.emit("vpn://telemetry", &payload);
        }
    });
}

// ============================================================================
// TAURI COMMANDS
// ============================================================================

#[tauri::command]
pub async fn import_uri(
    app: AppHandle,
    state: State<'_, AppState>,
    input: String,
    mode: Option<String>,
) -> Result<Vec<ServerNode>, String> {
    let nodes = parse_any(&input, mode.as_deref())?;
    let imported_ids: Vec<String> = nodes.iter().map(|n| n.id.clone()).collect();
    {
        let mut guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        for n in nodes.iter().rev() {
            guard.store.servers.insert(0, n.clone());
        }
        let is_tunnel_busy = guard.status == "Connected" || guard.status == "Connecting";
        if !is_tunnel_busy || guard.store.settings.active_node_id.is_none() {
            if let Some(first) = nodes.first() {
                guard.store.settings.active_node_id = Some(first.id.clone());
            }
        }
        save_store(&guard.store_path, &guard.store);
    }
    emit_servers(&app, state.inner());
    state.push_log(
        Some(&app),
        "Info",
        &format!("Imported {} tunnel node(s) into Metrovpn store", nodes.len()),
    );

    // Sync 3x-ui inbound client quota concurrently for newly imported nodes
    let app_q = app.clone();
    let st_q = state.inner().clone();
    tauri::async_runtime::spawn(async move {
        let tasks: Vec<_> = imported_ids
            .iter()
            .map(|id| sync_node_quota_internal(&app_q, &st_q, id))
            .collect();
        let _ = join_all(tasks).await;
    });

    Ok(nodes)
}

#[tauri::command]
pub async fn import_subscription(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
) -> Result<Vec<ServerNode>, String> {
    let clean_url = url.trim().to_string();
    let (proxy_port, should_clear, is_busy) = {
        let guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        let px = if guard.store.settings.sub_use_proxy && guard.status == "Connected" {
            Some(HTTP_PORT)
        } else {
            None
        };
        (
            px,
            guard.store.settings.sub_clear_before_update,
            guard.status == "Connected" || guard.status == "Connecting",
        )
    };
    let (nodes, quota) = fetch_subscription(&clean_url, proxy_port).await?;
    if should_clear && is_busy {
        disconnect_internal(
            &app,
            state.inner(),
            "Disconnected active tunnel before replacing subscription servers",
        )
        .await;
    }
    {
        let mut guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        if guard.store.settings.sub_clear_before_update {
            guard.store.servers.clear();
            guard.store.settings.active_node_id = None;
        }
        if !clean_url.is_empty() && !guard.store.settings.saved_subscriptions.contains(&clean_url) {
            guard.store.settings.saved_subscriptions.push(clean_url.clone());
        }
        for n in nodes.iter().rev() {
            guard.store.servers.insert(0, n.clone());
        }
        let is_tunnel_busy = guard.status == "Connected" || guard.status == "Connecting";
        if !is_tunnel_busy || guard.store.settings.active_node_id.is_none() {
            if let Some(first) = nodes.first() {
                guard.store.settings.active_node_id = Some(first.id.clone());
            }
        }
        save_store(&guard.store_path, &guard.store);
    }
    emit_servers(&app, state.inner());
    emit_status(&app, state.inner());
    let quota_note = quota
        .map(|(u, t)| format!(" (Quota: {u:.1}/{t:.1} GB)"))
        .unwrap_or_default();
    state.push_log(
        Some(&app),
        "Info",
        &format!("Synced {} node(s) from subscription{quota_note}", nodes.len()),
    );
    Ok(nodes)
}

#[tauri::command]
pub async fn update_all_subscriptions(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<ServerNode>, String> {
    let (subs, clear_first, proxy_port, is_busy) = {
        let guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        let px = if guard.store.settings.sub_use_proxy && guard.status == "Connected" {
            Some(HTTP_PORT)
        } else {
            None
        };
        (
            guard.store.settings.saved_subscriptions.clone(),
            guard.store.settings.sub_clear_before_update,
            px,
            guard.status == "Connected" || guard.status == "Connecting",
        )
    };
    if subs.is_empty() {
        return Err("No saved subscription URLs configured yet".into());
    }

    let mut fetched_all = Vec::new();
    for url in subs {
        if let Ok((nodes, _)) = fetch_subscription(&url, proxy_port).await {
            fetched_all.extend(nodes);
        }
    }

    if fetched_all.is_empty() {
        return Err("Failed to fetch nodes from saved subscriptions".into());
    }

    if clear_first && is_busy {
        disconnect_internal(
            &app,
            state.inner(),
            "Disconnected active tunnel before refreshing all subscriptions",
        )
        .await;
    }

    let all_nodes = {
        let mut guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        if clear_first {
            guard.store.servers.clear();
            guard.store.settings.active_node_id = None;
        }
        for n in fetched_all.iter().rev() {
            guard.store.servers.insert(0, n.clone());
        }
        if guard.store.settings.active_node_id.is_none()
            || !guard
                .store
                .servers
                .iter()
                .any(|s| Some(s.id.as_str()) == guard.store.settings.active_node_id.as_deref())
        {
            guard.store.settings.active_node_id =
                guard.store.servers.first().map(|s| s.id.clone());
        }
        save_store(&guard.store_path, &guard.store);
        guard.store.servers.clone()
    };

    emit_servers(&app, state.inner());
    emit_status(&app, state.inner());
    state.push_log(
        Some(&app),
        "Info",
        &format!("Synced {} node(s) from saved subscriptions", fetched_all.len()),
    );
    Ok(all_nodes)
}

#[tauri::command]
pub async fn decode_qr_image(bytes: Vec<u8>) -> Result<String, String> {
    decode_qr_from_bytes(&bytes)
}

#[tauri::command]
pub async fn save_base64_png(path: String, data_url: String) -> Result<(), String> {
    let clean_path = path.trim();
    if clean_path.is_empty() {
        return Err("Target file path is empty".into());
    }
    let b64 = data_url
        .trim()
        .strip_prefix("data:image/png;base64,")
        .ok_or_else(|| "Invalid PNG data URL".to_string())?;
    let bytes = BASE64_STD
        .decode(b64.trim())
        .map_err(|e| format!("Failed to decode PNG data: {e}"))?;
    const PNG_MAGIC: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    if bytes.len() < 8 || bytes[..8] != PNG_MAGIC {
        return Err("Decoded payload is not a valid PNG image".into());
    }
    let target = PathBuf::from(clean_path);
    tokio::task::spawn_blocking(move || {
        if let Some(parent) = target.parent() {
            if !parent.as_os_str().is_empty() {
                let _ = std::fs::create_dir_all(parent);
            }
        }
        std::fs::write(&target, bytes).map_err(|e| format!("Failed to write PNG file: {e}"))
    })
    .await
    .map_err(|e| format!("PNG save task failed: {e}"))?
}

#[tauri::command]
pub async fn list_servers(state: State<'_, AppState>) -> Result<Vec<ServerNode>, String> {
    let guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
    Ok(guard.store.servers.clone())
}

#[tauri::command]
pub async fn update_server(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    name: String,
    isp: String,
    sni: String,
) -> Result<ServerNode, String> {
    let updated = {
        let mut guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        let node = guard
            .store
            .servers
            .iter_mut()
            .find(|s| s.id == id)
            .ok_or_else(|| "Server not found".to_string())?;
        node.name = name.trim().to_string();
        node.isp = isp.trim().to_string();
        node.sni = sni.trim().to_string();
        update_node_uri_fields(node);
        // Keep raw_outbound SNI synchronized when editing an imported Xray JSON node
        if let Some(ref mut raw_ob) = node.raw_outbound {
            if let Some(ss) = raw_ob.get_mut("streamSettings") {
                if let Some(tls) = ss.get_mut("tlsSettings").and_then(|v| v.as_object_mut()) {
                    if node.sni.is_empty() {
                        tls.remove("serverName");
                    } else {
                        tls.insert("serverName".to_string(), serde_json::json!(node.sni));
                    }
                }
                if let Some(reality) = ss
                    .get_mut("realitySettings")
                    .and_then(|v| v.as_object_mut())
                {
                    if node.sni.is_empty() {
                        reality.remove("serverName");
                    } else {
                        reality.insert("serverName".to_string(), serde_json::json!(node.sni));
                    }
                }
            }
        }
        let cloned = node.clone();
        save_store(&guard.store_path, &guard.store);
        cloned
    };
    emit_servers(&app, state.inner());
    Ok(updated)
}

#[tauri::command]
pub async fn delete_server(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<ServerNode>, String> {
    let should_disconnect = {
        let guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        guard.store.settings.active_node_id.as_deref() == Some(id.as_str())
            && (guard.status == "Connected" || guard.status == "Connecting")
    };

    if should_disconnect {
        disconnect_internal(
            &app,
            state.inner(),
            "Disconnected active VPN tunnel because its server profile was deleted",
        )
        .await;
    }

    let remaining = {
        let mut guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        guard.store.servers.retain(|s| s.id != id);
        if guard.store.settings.active_node_id.as_deref() == Some(id.as_str()) {
            guard.store.settings.active_node_id =
                guard.store.servers.first().map(|s| s.id.clone());
        }
        save_store(&guard.store_path, &guard.store);
        guard.store.servers.clone()
    };

    emit_servers(&app, state.inner());
    emit_status(&app, state.inner());
    Ok(remaining)
}

#[tauri::command]
pub async fn toggle_star(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<ServerNode, String> {
    let updated = {
        let mut guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        let node = guard
            .store
            .servers
            .iter_mut()
            .find(|s| s.id == id)
            .ok_or_else(|| "Server not found".to_string())?;
        node.starred = !node.starred;
        let cloned = node.clone();
        save_store(&guard.store_path, &guard.store);
        cloned
    };
    emit_servers(&app, state.inner());
    Ok(updated)
}

#[tauri::command]
pub async fn connect_server(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    mode: String,
) -> Result<VpnStatusPayload, String> {
    connect_internal(app, state.inner().clone(), id, mode).await
}

#[tauri::command]
pub async fn disconnect(app: AppHandle, state: State<'_, AppState>) -> Result<VpnStatusPayload, String> {
    disconnect_internal(&app, state.inner(), "VPN tunnel closed cleanly").await;
    get_status(state).await
}

#[tauri::command]
pub async fn get_status(state: State<'_, AppState>) -> Result<VpnStatusPayload, String> {
    let guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
    Ok(VpnStatusPayload {
        status: guard.status.clone(),
        message: guard.error_message.clone(),
        active_node_id: guard.store.settings.active_node_id.clone(),
        system_mode: guard.store.settings.system_mode.clone(),
        elapsed_secs: guard
            .connected_at
            .map(|t| t.elapsed().as_secs())
            .unwrap_or(0),
        local_lan_ip: get_active_lan_ipv4(),
    })
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    let guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
    Ok(guard.store.settings.clone())
}

#[tauri::command]
pub async fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    mut settings: AppSettings,
    reconnect: Option<bool>,
) -> Result<AppSettings, String> {
    // Enforce fixed SOCKS5 (10808) & HTTP (10809) ports matching Android XrayConfigBuilder
    settings.socks_port = SOCKS_PORT;
    settings.http_port = HTTP_PORT;

    let want_reconnect = reconnect.unwrap_or(false);
    let switching_to_tun = settings.system_mode.eq_ignore_ascii_case("TUN");
    if switching_to_tun && want_reconnect && !is_elevated() {
        return Err("ADMIN_REQUIRED".into());
    }

    #[cfg(desktop)]
    {
        use tauri_plugin_autostart::ManagerExt;
        let autostart = app.autolaunch();
        if settings.start_with_windows {
            let _ = autostart.enable();
        } else {
            let _ = autostart.disable();
        }
    }

    let (was_connected, active_id, new_mode) = {
        let mut guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        let was_conn = guard.status == "Connected";
        let active_id = settings
            .active_node_id
            .clone()
            .or_else(|| guard.store.settings.active_node_id.clone());
        let mode = settings.system_mode.clone();
        guard.store.settings = settings.clone();
        save_store(&guard.store_path, &guard.store);
        (was_conn, active_id, mode)
    };

    emit_status(&app, state.inner());

    if was_connected && want_reconnect {
        if let Some(id) = active_id {
            connect_internal(app, state.inner().clone(), id, new_mode).await?;
        }
    }

    Ok(settings)
}

#[tauri::command]
pub async fn reconnect_active(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<VpnStatusPayload, String> {
    let (active_id, mode) = {
        let guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        let id = guard
            .store
            .settings
            .active_node_id
            .clone()
            .or_else(|| guard.store.servers.first().map(|s| s.id.clone()))
            .ok_or_else(|| "No active server node selected".to_string())?;
        (id, guard.store.settings.system_mode.clone())
    };
    connect_internal(app, state.inner().clone(), active_id, mode).await
}

#[tauri::command]
pub async fn reset_settings(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AppSettings, String> {
    #[cfg(desktop)]
    {
        use tauri_plugin_autostart::ManagerExt;
        let _ = app.autolaunch().disable();
    }
    let fresh = {
        let mut guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        let active_id = guard.store.settings.active_node_id.clone();
        let onboarding_done = guard.store.settings.onboarding_completed;
        let default_mode = if is_elevated() {
            "TUN".to_string()
        } else {
            "PROXY".to_string()
        };
        let defaults = AppSettings {
            active_node_id: active_id,
            onboarding_completed: onboarding_done,
            system_mode: default_mode,
            ..AppSettings::default()
        };
        guard.store.settings = defaults.clone();
        save_store(&guard.store_path, &guard.store);
        defaults
    };
    emit_status(&app, state.inner());
    state.push_log(Some(&app), "Info", "Settings restored to MetroVPN defaults");
    Ok(fresh)
}

// ============================================================================
// 3X-UI INBOUND CLIENT QUOTA SYNC (Port of Android ClientQuotaFetcher.kt)
// ============================================================================

#[derive(Debug, Clone)]
struct QuotaLookupResult {
    found: bool,
    up_bytes: u64,
    down_bytes: u64,
    total_bytes: u64,
    expiry_ms: u64,
    enabled: bool,
    email: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct QuotaTarget {
    url: String,
    host_domain: String,
    ip_override: Option<IpAddr>,
}

fn extract_single_host(raw: &str) -> Option<String> {
    let mut host = raw.trim();
    if host.is_empty() || host.contains('*') || host.contains(' ') {
        return None;
    }
    let lower_prefix = host.to_ascii_lowercase();
    if lower_prefix.starts_with("http://") {
        host = &host[7..];
    } else if lower_prefix.starts_with("https://") {
        host = &host[8..];
    }
    if let Some((before_slash, _)) = host.split_once('/') {
        host = before_slash;
    }
    if host.is_empty() || host.contains('@') || host.contains('?') || host.contains('#') {
        return None;
    }
    if host.starts_with('[') {
        let end = host.find(']')?;
        let inner = &host[1..end];
        return if inner.contains(':') {
            Some(inner.to_string())
        } else {
            None
        };
    }
    let colon_count = host.chars().filter(|&c| c == ':').count();
    if colon_count == 1 {
        if let Some((before, _)) = host.split_once(':') {
            host = before;
        }
    }
    if host.contains('.') || host.contains(':') {
        Some(host.to_string())
    } else {
        None
    }
}

fn extract_valid_hosts(raw: &str) -> Vec<String> {
    if raw.trim().is_empty() {
        return Vec::new();
    }
    raw.split(',').filter_map(extract_single_host).collect()
}

fn parse_ip_addr(host: &str) -> Option<IpAddr> {
    let clean = host.trim().trim_start_matches('[').trim_end_matches(']');
    clean.parse::<IpAddr>().ok()
}

fn url_encode_query_value(val: &str) -> String {
    url::form_urlencoded::byte_serialize(val.as_bytes()).collect()
}

fn is_metrodens_domain(host: &str) -> bool {
    let lower = host.trim().to_ascii_lowercase();
    lower == "metrodens.site" || lower.ends_with(".metrodens.site")
}

fn build_quota_targets(node: &ServerNode) -> Vec<QuotaTarget> {
    let clean_uuid = node.uuid.trim();
    if clean_uuid.is_empty() {
        return Vec::new();
    }
    let encoded_uuid = url_encode_query_value(clean_uuid);

    let mut domain_hosts: Vec<String> = Vec::new();
    fn push_unique(domain_hosts: &mut Vec<String>, h: String) {
        if parse_ip_addr(&h).is_none()
            && !domain_hosts.iter().any(|existing| existing.eq_ignore_ascii_case(&h))
        {
            domain_hosts.push(h);
        }
    }

    if let Some(vcn) = &node.vcn_host {
        for h in extract_valid_hosts(vcn) {
            push_unique(&mut domain_hosts, h);
        }
    }
    if let Some(ws_h) = &node.host {
        if let Some(h) = extract_single_host(ws_h) {
            push_unique(&mut domain_hosts, h);
        }
    }
    if let Some(addr_h) = extract_single_host(&node.address) {
        push_unique(&mut domain_hosts, addr_h);
    }
    if let Some(sni_h) = extract_single_host(&node.sni) {
        if is_metrodens_domain(&sni_h) {
            push_unique(&mut domain_hosts, sni_h);
        }
    }
    // Only fall back to DEFAULT_QUOTA_HOST for MetroDens nodes (avoid leaking third-party credentials)
    let is_metro_node = domain_hosts.iter().any(|h| is_metrodens_domain(h))
        || node.name.to_ascii_lowercase().contains("metro")
        || is_metrodens_domain(&node.sni);
    if is_metro_node {
        push_unique(&mut domain_hosts, DEFAULT_QUOTA_HOST.to_string());
    }

    let mut targets = Vec::new();
    for host in &domain_hosts {
        targets.push(QuotaTarget {
            url: format!("https://{host}/api/quota?uuid={encoded_uuid}"),
            host_domain: host.clone(),
            ip_override: None,
        });
    }

    // If node.address is an IP (e.g. dedicated/router VPS), also query that IP directly with TLS SNI + Host matching VCN/wsHost
    if let Some(addr_h) = extract_single_host(&node.address) {
        if let Some(ip) = parse_ip_addr(&addr_h) {
            let mut sni_candidates: Vec<String> = Vec::new();
            if let Some(vcn) = &node.vcn_host {
                for h in extract_valid_hosts(vcn) {
                    if parse_ip_addr(&h).is_none() && !sni_candidates.contains(&h) {
                        sni_candidates.push(h);
                    }
                }
            }
            if let Some(ws_h) = &node.host {
                if let Some(h) = extract_single_host(ws_h) {
                    if parse_ip_addr(&h).is_none() && !sni_candidates.contains(&h) {
                        sni_candidates.push(h);
                    }
                }
            }
            for sni_domain in sni_candidates {
                targets.push(QuotaTarget {
                    url: format!("https://{sni_domain}/api/quota?uuid={encoded_uuid}"),
                    host_domain: sni_domain,
                    ip_override: Some(ip),
                });
            }
        }
    }

    targets
}

fn parse_quota_response(body: &str) -> Result<QuotaLookupResult, String> {
    let json: serde_json::Value =
        serde_json::from_str(body).map_err(|e| format!("Invalid quota JSON: {e}"))?;
    let obj_field = json.get("obj");
    // 3x-ui returns {"success":true,"obj":null} when UUID does not exist on that panel
    if matches!(obj_field, Some(serde_json::Value::Null)) {
        return Ok(QuotaLookupResult {
            found: false,
            up_bytes: 0,
            down_bytes: 0,
            total_bytes: 0,
            expiry_ms: 0,
            enabled: true,
            email: String::new(),
        });
    }
    let payload = obj_field.filter(|v| v.is_object()).unwrap_or(&json);

    let explicit_found = if let Some(f) = json.get("found").and_then(|v| v.as_bool()) {
        f
    } else if let Some(s) = json.get("success").and_then(|v| v.as_bool()) {
        s && obj_field.map(|v| v.is_object()).unwrap_or(true)
    } else {
        payload.get("up").is_some()
            || payload.get("down").is_some()
            || payload.get("total").is_some()
            || payload.get("email").is_some()
    };

    let as_u64 = |v: Option<&serde_json::Value>| -> u64 {
        match v {
            Some(serde_json::Value::Number(n)) => n.as_u64().or_else(|| n.as_i64().map(|i| i.max(0) as u64)).unwrap_or(0),
            Some(serde_json::Value::String(s)) => s.parse::<u64>().unwrap_or(0),
            _ => 0,
        }
    };

    let raw_expiry = as_u64(payload.get("expiryTime").or_else(|| payload.get("expiryMs")));
    let expiry_ms = if (1_000_000_000..=9_999_999_999).contains(&raw_expiry) {
        raw_expiry * 1000
    } else {
        raw_expiry
    };

    let enabled = payload
        .get("enable")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let email = payload
        .get("email")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    Ok(QuotaLookupResult {
        found: explicit_found,
        up_bytes: as_u64(payload.get("up")),
        down_bytes: as_u64(payload.get("down")),
        total_bytes: as_u64(payload.get("total")),
        expiry_ms,
        enabled,
        email,
    })
}

pub async fn sync_node_quota_internal(
    app: &AppHandle,
    state: &AppState,
    node_id: &str,
) -> Result<ServerNode, String> {
    let (node, is_connected) = {
        let guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        let n = guard
            .store
            .servers
            .iter()
            .find(|s| s.id == node_id)
            .cloned()
            .ok_or_else(|| "Server node not found".to_string())?;
        (n, guard.status == "Connected")
    };

    let targets = build_quota_targets(&node);
    if targets.is_empty() {
        return Err("Server node has no valid UUID for 3x-ui quota lookup".into());
    }

    // Try through local Xray HTTP proxy (127.0.0.1:10809) first when connected, then direct fallback
    let proxy_modes: Vec<bool> = if is_connected {
        vec![true, false]
    } else {
        vec![false]
    };

    let mut found_res: Option<QuotaLookupResult> = None;
    let mut last_err = String::from("No quota endpoint responded");

    'outer: for use_proxy in proxy_modes {
        for target in &targets {
            // Skip IP-override direct targets when tunneling through HTTP proxy (proxy ignores local resolve)
            if use_proxy && target.ip_override.is_some() {
                continue;
            }
            let mut builder = reqwest::Client::builder()
                .user_agent("MetroVPN-Windows")
                .timeout(Duration::from_millis(4500));

            if use_proxy {
                if let Ok(px) = reqwest::Proxy::all(format!("http://127.0.0.1:{HTTP_PORT}")) {
                    builder = builder.proxy(px);
                }
            } else {
                builder = builder.no_proxy();
                if let Some(ip) = target.ip_override {
                    builder = builder.resolve(&target.host_domain, SocketAddr::new(ip, 443));
                }
            }

            let Ok(client) = builder.build() else {
                continue;
            };

            match client
                .get(&target.url)
                .header("Cache-Control", "no-cache")
                .header("Accept", "application/json")
                .send()
                .await
            {
                Ok(resp) if resp.status().is_success() => {
                    if let Ok(text) = resp.text().await {
                        match parse_quota_response(&text) {
                            Ok(res) if res.found => {
                                found_res = Some(res);
                                break 'outer;
                            }
                            Ok(_) => {
                                last_err = format!("UUID not found on {}", target.host_domain);
                            }
                            Err(e) => {
                                last_err = e;
                            }
                        }
                    }
                }
                Ok(resp) => {
                    last_err = format!("HTTP {} from {}", resp.status(), target.host_domain);
                }
                Err(e) => {
                    last_err = e.to_string();
                }
            }
        }
    }

    let Some(res) = found_res else {
        return Err(last_err);
    };

    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    let used_bytes = res.up_bytes.saturating_add(res.down_bytes);
    let used_gb = (used_bytes as f64) / 1_073_741_824.0;
    let total_gb = if res.total_bytes > 0 {
        (res.total_bytes as f64) / 1_073_741_824.0
    } else {
        0.0
    };

    let updated_node = {
        let mut guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        let target_node = guard
            .store
            .servers
            .iter_mut()
            .find(|s| s.id == node_id)
            .ok_or_else(|| "Server node not found".to_string())?;

        target_node.quota_up_bytes = res.up_bytes;
        target_node.quota_down_bytes = res.down_bytes;
        target_node.quota_total_bytes = res.total_bytes;
        target_node.quota_used_gb = used_gb;
        target_node.quota_total_gb = total_gb;
        target_node.quota_expiry_ms = res.expiry_ms;
        target_node.quota_enabled = res.enabled;
        target_node.quota_email = res.email.clone();
        target_node.quota_updated_at_ms = now_ms;

        let cloned = target_node.clone();
        save_store(&guard.store_path, &guard.store);
        cloned
    };

    let _ = app.emit("vpn://quota-updated", &updated_node);
    emit_servers(app, state);
    state.push_log(
        Some(app),
        "VCN",
        &format!(
            "3x-ui Quota synced for {}: Used {:.2} GB / {}",
            updated_node.name,
            used_gb,
            if total_gb > 0.0 {
                format!("{total_gb:.1} GB")
            } else {
                "Unlimited".into()
            }
        ),
    );
    Ok(updated_node)
}

#[tauri::command]
pub async fn sync_node_quota(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<ServerNode, String> {
    sync_node_quota_internal(&app, state.inner(), &id).await
}

pub async fn sync_all_quotas_internal(
    app: &AppHandle,
    state: &AppState,
) -> Result<Vec<ServerNode>, String> {
    let ids: Vec<String> = {
        let guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        guard.store.servers.iter().map(|s| s.id.clone()).collect()
    };
    let tasks: Vec<_> = ids
        .iter()
        .map(|id| sync_node_quota_internal(app, state, id))
        .collect();
    let _ = join_all(tasks).await;
    let guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
    Ok(guard.store.servers.clone())
}

#[tauri::command]
pub async fn sync_all_quotas(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<ServerNode>, String> {
    sync_all_quotas_internal(&app, state.inner()).await
}

// ============================================================================
// AUTO UPDATE CHECKER, DOWNLOADER & INSTALLER (Windows NSIS / MSI / Standalone)
// ============================================================================

const TRUSTED_UPDATE_HOSTS: &[&str] = &[
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "raw.githubusercontent.com",
    "api.github.com",
];

fn is_trusted_update_url(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return false;
    }
    let Ok(parsed) = url::Url::parse(trimmed) else {
        return false;
    };
    if !parsed.scheme().eq_ignore_ascii_case("https") {
        return false;
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return false;
    }
    if let Some(port) = parsed.port() {
        if port != 443 {
            return false;
        }
    }
    let Some(host) = parsed.host_str() else {
        return false;
    };
    let normalized = host.trim_end_matches('.').to_ascii_lowercase();
    if !TRUSTED_UPDATE_HOSTS.contains(&normalized.as_str()) {
        return false;
    }
    let path_lower = parsed.path().to_ascii_lowercase();
    match normalized.as_str() {
        "github.com" | "raw.githubusercontent.com" => {
            path_lower.starts_with("/metro-dens/metrovpn-for-windows/")
        }
        "api.github.com" => path_lower.starts_with("/repos/metro-dens/metrovpn-for-windows/"),
        _ => true,
    }
}

fn compare_versions(a: &str, b: &str) -> std::cmp::Ordering {
    fn split_core_and_pre(s: &str) -> (Vec<u32>, Option<String>) {
        let no_build = s
            .trim()
            .trim_start_matches(['v', 'V'])
            .split('+')
            .next()
            .unwrap_or("");
        match no_build.split_once('-') {
            Some((core, pre)) => (
                core.split('.').filter_map(|p| p.parse::<u32>().ok()).collect(),
                if pre.trim().is_empty() {
                    None
                } else {
                    Some(pre.trim().to_string())
                },
            ),
            None => (
                no_build
                    .split('.')
                    .filter_map(|p| p.parse::<u32>().ok())
                    .collect(),
                None,
            ),
        }
    }

    let (pa, pre_a) = split_core_and_pre(a);
    let (pb, pre_b) = split_core_and_pre(b);
    let max_len = pa.len().max(pb.len());
    for i in 0..max_len {
        let va = pa.get(i).copied().unwrap_or(0);
        let vb = pb.get(i).copied().unwrap_or(0);
        match va.cmp(&vb) {
            std::cmp::Ordering::Equal => continue,
            non_eq => return non_eq,
        }
    }
    match (pre_a, pre_b) {
        (None, None) => std::cmp::Ordering::Equal,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (Some(_), None) => std::cmp::Ordering::Less,
        (Some(ra), Some(rb)) => {
            let ta: Vec<&str> = ra.split('.').collect();
            let tb: Vec<&str> = rb.split('.').collect();
            for (xa, xb) in ta.iter().zip(tb.iter()) {
                let ord = match (xa.parse::<u64>().ok(), xb.parse::<u64>().ok()) {
                    (Some(na), Some(nb)) => na.cmp(&nb),
                    (Some(_), None) => std::cmp::Ordering::Less,
                    (None, Some(_)) => std::cmp::Ordering::Greater,
                    (None, None) => xa.to_ascii_lowercase().cmp(&xb.to_ascii_lowercase()),
                };
                if ord != std::cmp::Ordering::Equal {
                    return ord;
                }
            }
            ta.len().cmp(&tb.len())
        }
    }
}

fn select_best_windows_asset(assets: Option<&Vec<serde_json::Value>>) -> Option<(String, String)> {
    let list = assets?;
    let is_standalone = cfg!(feature = "standalone-exe");

    let mut setup_asset: Option<(String, String)> = None;
    let mut standalone_asset: Option<(String, String)> = None;
    let mut msi_asset: Option<(String, String)> = None;
    let mut any_exe: Option<(String, String)> = None;

    for asset in list {
        let name = asset["name"].as_str().unwrap_or("").trim().to_string();
        let url = asset["browser_download_url"]
            .as_str()
            .unwrap_or("")
            .trim()
            .to_string();
        if name.is_empty() || !is_trusted_update_url(&url) {
            continue;
        }
        let lower = name.to_lowercase();
        if lower.ends_with("-setup.exe") || (lower.contains("setup") && lower.ends_with(".exe")) {
            setup_asset = Some((name, url));
        } else if lower.contains("standalone") && lower.ends_with(".exe") {
            standalone_asset = Some((name, url));
        } else if lower.ends_with(".msi") {
            msi_asset = Some((name, url));
        } else if lower.ends_with(".exe") && any_exe.is_none() {
            any_exe = Some((name, url));
        }
    }

    if is_standalone {
        standalone_asset
            .or(setup_asset)
            .or(any_exe)
            .or(msi_asset)
    } else {
        setup_asset
            .or(msi_asset)
            .or(standalone_asset)
            .or(any_exe)
    }
}

fn build_update_http_client(
    current_ver: &str,
    use_proxy: bool,
    timeout_secs: u64,
) -> Result<reqwest::Client, String> {
    let redirect_policy = reqwest::redirect::Policy::custom(|attempt| {
        if attempt.previous().len() >= 5 {
            attempt.error("Too many redirects during update request")
        } else if !is_trusted_update_url(attempt.url().as_str()) {
            attempt.error("Blocked redirect to untrusted update host")
        } else {
            attempt.follow()
        }
    });
    let mut builder = reqwest::Client::builder()
        .user_agent(format!("Metrovpn-Desktop/{current_ver}"))
        .redirect(redirect_policy)
        .connect_timeout(Duration::from_secs(12))
        .timeout(Duration::from_secs(timeout_secs));
    if use_proxy {
        if let Ok(px) = reqwest::Proxy::all(format!("http://127.0.0.1:{HTTP_PORT}")) {
            builder = builder.proxy(px);
        }
    } else {
        builder = builder.no_proxy();
    }
    builder
        .build()
        .map_err(|e| format!("Failed to build update HTTP client: {e}"))
}

async fn fetch_github_release_info(
    client: &reqwest::Client,
    current: &str,
) -> Result<ReleaseUpdateInfo, String> {
    let resp = client
        .get(GITHUB_RELEASES_API_URL)
        .header("Accept", "application/vnd.github+json, application/json")
        .header("Cache-Control", "no-cache")
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("GitHub API returned HTTP {}", resp.status()));
    }

    let body = resp
        .json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid GitHub release JSON: {e}"))?;

    let tag = body["tag_name"]
        .as_str()
        .unwrap_or(current)
        .trim_start_matches(['v', 'V'])
        .trim()
        .to_string();
    let html_url = body["html_url"]
        .as_str()
        .unwrap_or("https://github.com/Metro-dens/MetroVPN-for-Windows/releases")
        .to_string();

    let is_newer = compare_versions(&tag, current) == std::cmp::Ordering::Greater;
    let best_asset = select_best_windows_asset(body["assets"].as_array());
    let (asset_name, download_url, has_binary_asset) = match best_asset {
        Some((name, url)) => (name, url, true),
        None => (String::new(), String::new(), false),
    };

    let title = body["name"]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("New Update Available")
        .to_string();
    let message = body["body"]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("A newer version of Metrovpn for Windows is ready to install.")
        .to_string();
    let published_at = body["published_at"].as_str().unwrap_or("").to_string();

    Ok(ReleaseUpdateInfo {
        current_version: current.to_string(),
        latest_version: tag,
        update_available: is_newer && has_binary_asset,
        release_url: html_url,
        download_url,
        asset_name,
        title,
        message,
        published_at,
        mandatory: false,
    })
}

async fn fetch_manifest_release_info(
    client: &reqwest::Client,
    current: &str,
) -> Result<ReleaseUpdateInfo, String> {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let url = format!("{UPDATE_MANIFEST_URL}?t={ts}");
    let resp = client
        .get(&url)
        .header("Cache-Control", "no-cache")
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("Update manifest returned HTTP {}", resp.status()));
    }

    let json = resp
        .json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid update.json: {e}"))?;

    let remote_ver = json["versionName"]
        .as_str()
        .unwrap_or(current)
        .trim_start_matches(['v', 'V'])
        .trim()
        .to_string();

    let preferred_url = if cfg!(feature = "standalone-exe") {
        json["standaloneDownloadUrl"]
            .as_str()
            .or_else(|| json["downloadUrl"].as_str())
    } else {
        json["downloadUrl"]
            .as_str()
            .or_else(|| json["msiDownloadUrl"].as_str())
            .or_else(|| json["standaloneDownloadUrl"].as_str())
    }
    .unwrap_or("")
    .trim()
    .to_string();

    if remote_ver.is_empty() || !is_trusted_update_url(&preferred_url) {
        return Err("Update manifest missing valid trusted download URL".into());
    }

    let lower_url = preferred_url.to_lowercase();
    let is_binary_url = lower_url.ends_with(".exe") || lower_url.ends_with(".msi");
    let is_newer =
        compare_versions(&remote_ver, current) == std::cmp::Ordering::Greater && is_binary_url;
    let asset_name = preferred_url
        .rsplit('/')
        .next()
        .map(|s| s.split('?').next().unwrap_or(s))
        .filter(|s| !s.is_empty())
        .unwrap_or("Metrovpn-Update.exe")
        .to_string();

    Ok(ReleaseUpdateInfo {
        current_version: current.to_string(),
        latest_version: remote_ver.clone(),
        update_available: is_newer,
        release_url: format!(
            "https://github.com/Metro-dens/MetroVPN-for-Windows/releases/tag/v{remote_ver}"
        ),
        download_url: preferred_url,
        asset_name,
        title: json["title"]
            .as_str()
            .unwrap_or("New Update Available")
            .to_string(),
        message: json["message"]
            .as_str()
            .unwrap_or("A newer version of Metrovpn for Windows is ready.")
            .to_string(),
        published_at: String::new(),
        mandatory: json["mandatory"].as_bool().unwrap_or(false),
    })
}

async fn check_url_exists(client: &reqwest::Client, url: &str) -> bool {
    if !is_trusted_update_url(url) {
        return false;
    }
    match tokio::time::timeout(Duration::from_secs(5), client.head(url).send()).await {
        Ok(Ok(resp)) => resp.status().is_success(),
        _ => false,
    }
}

#[tauri::command]
pub async fn check_github_update(state: State<'_, AppState>) -> Result<ReleaseUpdateInfo, String> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let is_connected = state
        .inner
        .lock()
        .map(|g| g.status == "Connected")
        .unwrap_or(false);

    let proxy_modes: Vec<bool> = if is_connected {
        vec![true, false]
    } else {
        vec![false]
    };

    let mut github_info: Option<ReleaseUpdateInfo> = None;
    let mut manifest_info: Option<ReleaseUpdateInfo> = None;
    let mut working_client: Option<reqwest::Client> = None;
    let mut last_err = String::from("Failed to reach update servers");

    for use_proxy in proxy_modes {
        let Ok(client) = build_update_http_client(&current, use_proxy, 12) else {
            continue;
        };

        let (gh_res, mf_res) = tokio::join!(
            async {
                if github_info.is_none() {
                    Some(fetch_github_release_info(&client, &current).await)
                } else {
                    None
                }
            },
            async {
                if manifest_info.is_none() {
                    Some(fetch_manifest_release_info(&client, &current).await)
                } else {
                    None
                }
            }
        );

        if let Some(res) = gh_res {
            match res {
                Ok(info) => {
                    github_info = Some(info);
                    working_client = Some(client.clone());
                }
                Err(e) => last_err = e,
            }
        }
        if let Some(res) = mf_res {
            match res {
                Ok(info) => {
                    manifest_info = Some(info);
                    if working_client.is_none() {
                        working_client = Some(client.clone());
                    }
                }
                Err(e) => {
                    if github_info.is_none() {
                        last_err = e;
                    }
                }
            }
        }

        if github_info.is_some() || manifest_info.is_some() {
            break;
        }
    }

    match (github_info, manifest_info) {
        (Some(g), Some(m)) => {
            match compare_versions(&m.latest_version, &g.latest_version) {
                std::cmp::Ordering::Greater if m.update_available => {
                    // Only prefer manifest over GitHub API if the manifest's binary asset is actually live
                    if let Some(ref c) = working_client {
                        if check_url_exists(c, &m.download_url).await {
                            return Ok(m);
                        }
                    }
                    Ok(g)
                }
                std::cmp::Ordering::Equal => {
                    // Versions match: keep GitHub API's verified asset URL, enrich with manifest title/message/mandatory
                    let mut merged = g;
                    if !m.title.trim().is_empty() {
                        merged.title = m.title;
                    }
                    if !m.message.trim().is_empty() {
                        merged.message = m.message;
                    }
                    merged.mandatory = m.mandatory;
                    if merged.download_url.is_empty() && !m.download_url.is_empty() {
                        merged.download_url = m.download_url;
                        merged.asset_name = m.asset_name;
                        merged.update_available = m.update_available;
                    }
                    Ok(merged)
                }
                _ => Ok(g),
            }
        }
        (Some(g), None) => Ok(g),
        (None, Some(mut m)) => {
            if m.update_available {
                let live = match working_client.as_ref() {
                    Some(c) => check_url_exists(c, &m.download_url).await,
                    None => false,
                };
                if !live {
                    m.update_available = false;
                }
            }
            Ok(m)
        }
        (None, None) => Err(last_err),
    }
}

fn verify_downloaded_binary(path: &Path, asset_name: &str) -> Result<String, String> {
    let mut file =
        std::fs::File::open(path).map_err(|e| format!("Cannot read downloaded installer: {e}"))?;
    let meta = file
        .metadata()
        .map_err(|e| format!("Cannot inspect downloaded installer: {e}"))?;
    if meta.len() < 500_000 {
        return Err(format!(
            "Downloaded file is too small ({} bytes) and looks incomplete or corrupted",
            meta.len()
        ));
    }

    let mut header = [0u8; 8];
    file.read_exact(&mut header)
        .map_err(|e| format!("Failed reading downloaded file header: {e}"))?;

    let lower = asset_name.to_lowercase();
    if lower.ends_with(".exe") {
        if &header[0..2] != b"MZ" {
            return Err(
                "Downloaded file is not a valid Windows executable (missing MZ header)".into(),
            );
        }
    } else if lower.ends_with(".msi") {
        const OLE_MAGIC: [u8; 8] = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
        if header != OLE_MAGIC {
            return Err(
                "Downloaded file is not a valid Windows MSI installer package".into(),
            );
        }
    }

    // Compute full SHA-256 digest for optional checksum verification
    let mut hasher = Sha256::new();
    hasher.update(header);
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("Failed hashing downloaded installer: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{b:02x}");
    }
    Ok(hex)
}

fn parse_sha256_for_asset(sums_text: &str, asset_name: &str) -> Option<String> {
    let target = asset_name.trim().to_lowercase();
    for line in sums_text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let hash = parts.next()?.trim().to_lowercase();
        let name = parts.next()?.trim().trim_start_matches('*').to_lowercase();
        if hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit()) && name == target {
            return Some(hash);
        }
    }
    None
}

async fn verify_optional_release_sha256(
    client: &reqwest::Client,
    download_url: &str,
    asset_name: &str,
    actual_sha256: &str,
) -> Result<(), String> {
    let Some((prefix, url_tail)) = download_url.rsplit_once('/') else {
        return Ok(());
    };
    let url_basename = url_tail.split('?').next().unwrap_or(url_tail).trim();
    let lookup_name = if !url_basename.is_empty() {
        url_basename
    } else {
        asset_name
    };
    let sums_url = format!("{prefix}/SHA256SUMS.txt");
    if !is_trusted_update_url(&sums_url) {
        return Ok(());
    }
    let Ok(Ok(resp)) = tokio::time::timeout(Duration::from_secs(8), client.get(&sums_url).send()).await
    else {
        return Ok(());
    };
    if !resp.status().is_success() {
        return Ok(());
    }
    let Ok(body) = resp.text().await else {
        return Ok(());
    };
    if let Some(expected) = parse_sha256_for_asset(&body, lookup_name) {
        if !expected.eq_ignore_ascii_case(actual_sha256) {
            return Err(format!(
                "SHA-256 checksum mismatch for {lookup_name} (expected {}..., got {}...)",
                &expected[..12],
                &actual_sha256[..12]
            ));
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn download_and_install_update(
    app: AppHandle,
    state: State<'_, AppState>,
    download_url: String,
    asset_name: Option<String>,
) -> Result<String, String> {
    let clean_url = download_url.trim().to_string();
    if !is_trusted_update_url(&clean_url) {
        let err = "Blocked untrusted update download URL (must be HTTPS on MetroVPN GitHub)".to_string();
        let _ = app.emit(
            "update://progress",
            &UpdateDownloadProgress {
                percent: 0,
                downloaded_bytes: 0,
                total_bytes: 0,
                phase: "error".into(),
                file_path: None,
                error: Some(err.clone()),
            },
        );
        return Err(err);
    }

    let (app_data_dir, is_connected) = {
        let guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        (guard.app_data_dir.clone(), guard.status == "Connected")
    };

    let updates_dir = app_data_dir.join("updates");
    let _ = std::fs::create_dir_all(&updates_dir);

    let safe_name = asset_name
        .filter(|n| !n.trim().is_empty())
        .or_else(|| {
            clean_url
                .rsplit('/')
                .next()
                .map(|s| s.split('?').next().unwrap_or(s).to_string())
        })
        .map(|n| {
            n.chars()
                .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
                .collect::<String>()
        })
        .filter(|n| {
            let low = n.to_lowercase();
            low.ends_with(".exe") || low.ends_with(".msi")
        })
        .unwrap_or_else(|| "Metrovpn-Update-Setup.exe".to_string());

    let out_path = updates_dir.join(&safe_name);
    let part_path = updates_dir.join(format!("{safe_name}.part"));
    let _ = std::fs::remove_file(&out_path);
    let _ = std::fs::remove_file(&part_path);

    let proxy_modes: Vec<bool> = if is_connected {
        vec![true, false]
    } else {
        vec![false]
    };

    let current_ver = env!("CARGO_PKG_VERSION");
    let mut downloaded_ok = false;
    let mut final_downloaded: u64 = 0;
    let mut final_total: u64 = 0;
    let mut last_err = String::from("Failed to download update installer");

    for use_proxy in proxy_modes {
        let Ok(client) = build_update_http_client(current_ver, use_proxy, 300) else {
            continue;
        };

        let resp = match client.get(&clean_url).send().await {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                last_err = format!("Update download HTTP {}", r.status());
                continue;
            }
            Err(e) => {
                last_err = e.to_string();
                continue;
            }
        };

        if let Some(ct) = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
        {
            if ct.to_lowercase().contains("text/html") {
                last_err = "Update link returned an HTML page instead of an installer binary".into();
                continue;
            }
        }

        let total_bytes = resp.content_length().unwrap_or(0);
        let mut file = std::fs::File::create(&part_path)
            .map_err(|e| format!("Failed to create update file: {e}"))?;

        let mut downloaded: u64 = 0;
        let mut last_pct: u8 = 0;
        let mut last_emit = Instant::now();
        let mut stream = resp.bytes_stream();
        let mut stream_err = None;

        let _ = app.emit(
            "update://progress",
            &UpdateDownloadProgress {
                percent: 0,
                downloaded_bytes: 0,
                total_bytes,
                phase: "downloading".into(),
                file_path: None,
                error: None,
            },
        );

        while let Some(chunk_res) = stream.next().await {
            match chunk_res {
                Ok(chunk) => {
                    if let Err(e) = file.write_all(&chunk) {
                        stream_err = Some(format!("Disk write error: {e}"));
                        break;
                    }
                    downloaded += chunk.len() as u64;
                    let pct = (downloaded.saturating_mul(100))
                        .checked_div(total_bytes)
                        .map(|p| p.min(99) as u8)
                        .unwrap_or_else(|| ((downloaded / (1024 * 350)).min(95) as u8).max(5));
                    if pct != last_pct || last_emit.elapsed() >= Duration::from_millis(200) {
                        last_pct = pct;
                        last_emit = Instant::now();
                        let _ = app.emit(
                            "update://progress",
                            &UpdateDownloadProgress {
                                percent: pct,
                                downloaded_bytes: downloaded,
                                total_bytes,
                                phase: "downloading".into(),
                                file_path: None,
                                error: None,
                            },
                        );
                    }
                }
                Err(e) => {
                    stream_err = Some(format!("Stream error: {e}"));
                    break;
                }
            }
        }
        let _ = file.flush();
        drop(file);

        if let Some(err) = stream_err {
            let _ = std::fs::remove_file(&part_path);
            last_err = err;
            continue;
        }

        let part_clone = part_path.clone();
        let name_clone = safe_name.clone();
        let verify_res = tokio::task::spawn_blocking(move || {
            verify_downloaded_binary(&part_clone, &name_clone)
        })
        .await
        .map_err(|e| format!("Update verification task failed: {e}"))?;

        let sha256_hex = match verify_res {
            Ok(hex) => hex,
            Err(err) => {
                let _ = std::fs::remove_file(&part_path);
                last_err = err;
                continue;
            }
        };

        if let Err(err) =
            verify_optional_release_sha256(&client, &clean_url, &safe_name, &sha256_hex).await
        {
            let _ = std::fs::remove_file(&part_path);
            last_err = err;
            continue;
        }

        if let Err(e) = std::fs::rename(&part_path, &out_path) {
            let _ = std::fs::remove_file(&part_path);
            last_err = format!("Failed to finalize downloaded installer: {e}");
            continue;
        }

        final_downloaded = downloaded;
        final_total = total_bytes.max(downloaded);
        downloaded_ok = true;
        break;
    }

    if !downloaded_ok {
        let _ = app.emit(
            "update://progress",
            &UpdateDownloadProgress {
                percent: 0,
                downloaded_bytes: 0,
                total_bytes: 0,
                phase: "error".into(),
                file_path: None,
                error: Some(last_err.clone()),
            },
        );
        return Err(last_err);
    }

    let out_str = out_path.to_string_lossy().to_string();
    let _ = app.emit(
        "update://progress",
        &UpdateDownloadProgress {
            percent: 100,
            downloaded_bytes: final_downloaded,
            total_bytes: final_total,
            phase: "launching".into(),
            file_path: Some(out_str.clone()),
            error: None,
        },
    );

    state.push_log(
        Some(&app),
        "Info",
        &format!("Update verified at {out_str}. Handing off to Windows updater..."),
    );

    // Tear down active VPN tunnel before handoff; only remove tray/mutex AFTER handoff succeeds
    disconnect_internal(&app, state.inner(), "Closed VPN tunnel for app update").await;

    let is_standalone_replace = cfg!(feature = "standalone-exe")
        && safe_name.to_lowercase().contains("standalone")
        && safe_name.to_lowercase().ends_with(".exe");

    if let Err(err) = launch_windows_update_handoff(&out_path, is_standalone_replace) {
        state.push_log(Some(&app), "Warning", &format!("Updater launch failed: {err}"));
        let _ = app.emit(
            "update://progress",
            &UpdateDownloadProgress {
                percent: 100,
                downloaded_bytes: final_downloaded,
                total_bytes: final_total,
                phase: "error".into(),
                file_path: Some(out_str),
                error: Some(err.clone()),
            },
        );
        emit_status(&app, state.inner());
        return Err(err);
    }

    let _ = app.remove_tray_by_id("metrovpn-tray");
    release_single_instance_mutex();

    let app_exit = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(180)).await;
        app_exit.exit(0);
    });

    Ok(out_str)
}

#[tauri::command]
pub async fn get_logs(state: State<'_, AppState>) -> Result<Vec<LogEntry>, String> {
    let guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
    Ok(guard.logs.iter().cloned().collect())
}

#[tauri::command]
pub async fn clear_logs(state: State<'_, AppState>) -> Result<(), String> {
    let mut guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
    guard.logs.clear();
    Ok(())
}

#[tauri::command]
pub async fn refresh_local_ip() -> Result<String, String> {
    Ok(get_active_lan_ipv4())
}

#[tauri::command]
pub async fn is_admin() -> Result<bool, String> {
    Ok(is_elevated())
}

#[tauri::command]
pub async fn restart_as_admin(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    disconnect_internal(&app, state.inner(), "Restarting Metrovpn as Administrator").await;
    if let Err(err) = relaunch_as_admin() {
        state.push_log(Some(&app), "Warning", &format!("Admin elevation cancelled: {err}"));
        emit_status(&app, state.inner());
        return Err(err);
    }
    let _ = app.remove_tray_by_id("metrovpn-tray");
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub async fn scan_windows_apps(state: State<'_, AppState>) -> Result<Vec<WindowsAppRule>, String> {
    let existing = {
        let guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
        guard.store.settings.windows_apps.clone()
    };

    let scanned = tokio::task::spawn_blocking(move || scan_installed_windows_apps(&existing))
        .await
        .map_err(|e| format!("Failed to scan installed Windows apps: {e}"))?;

    // Merge with latest user toggles/custom apps that may have changed while scanning
    let mut guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
    let mut latest_by_exe: std::collections::HashMap<String, WindowsAppRule> =
        std::collections::HashMap::new();
    for rule in &guard.store.settings.windows_apps {
        latest_by_exe.insert(rule.exe.to_ascii_lowercase(), rule.clone());
    }
    let mut merged: Vec<WindowsAppRule> = Vec::with_capacity(scanned.len());
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    for mut item in scanned {
        let key = item.exe.to_ascii_lowercase();
        if let Some(latest) = latest_by_exe.get(&key) {
            item.bypassed = latest.bypassed;
            if latest.category == "Custom" {
                item.category = "Custom".into();
            }
        }
        seen.insert(key);
        merged.push(item);
    }
    for (key, rule) in latest_by_exe {
        if !seen.contains(&key) && (rule.bypassed || rule.category == "Custom") {
            merged.push(rule);
        }
    }
    guard.store.settings.windows_apps = merged.clone();
    save_store(&guard.store_path, &guard.store);
    Ok(merged)
}

#[tauri::command]
pub async fn scan_screen_qr(app: AppHandle, hide_window: Option<bool>) -> Result<String, String> {
    let should_hide = hide_window.unwrap_or(true);
    let main_win = app.get_webview_window("main");

    if should_hide {
        if let Some(ref w) = main_win {
            let _ = w.hide();
        }
        tokio::time::sleep(Duration::from_millis(300)).await;
    }

    let capture_res = tokio::task::spawn_blocking(capture_virtual_screen_rgba).await;

    if should_hide {
        if let Some(ref w) = main_win {
            let _ = w.show();
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
    }

    let (w, h, rgba) = capture_res
        .map_err(|e| format!("Screen capture task failed: {e}"))?
        ?;

    tokio::task::spawn_blocking(move || decode_qr_from_rgba(w, h, rgba))
        .await
        .map_err(|e| format!("QR decode task failed: {e}"))?
}

fn restore_main_after_snip(app: &AppHandle) {
    if let Some(snip) = app.get_webview_window("snip") {
        let _ = snip.hide();
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.unminimize();
        let _ = main.set_focus();
    }
}

#[tauri::command]
pub async fn start_screen_snip(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.hide();
    }
    tokio::time::sleep(Duration::from_millis(240)).await;

    let capture_res = tokio::task::spawn_blocking(move || {
        let (vx, vy, vw, vh, rgba) = capture_virtual_screen_with_bounds()?;
        let img = image::RgbaImage::from_raw(vw, vh, rgba.clone())
            .ok_or_else(|| "Invalid screen buffer".to_string())?;
        let rgb = image::DynamicImage::ImageRgba8(img).to_rgb8();
        let mut jpeg_buf = Cursor::new(Vec::new());
        let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg_buf, 86);
        enc.encode(&rgb, vw, vh, image::ExtendedColorType::Rgb8)
            .map_err(|e| format!("Failed to encode snip preview: {e}"))?;
        let b64 = BASE64_STD.encode(jpeg_buf.into_inner());
        let data_url = format!("data:image/jpeg;base64,{b64}");
        Ok::<_, String>((vx, vy, vw, vh, rgba, data_url))
    })
    .await;

    let (vx, vy, vw, vh, rgba, preview_data_url) = match capture_res {
        Ok(Ok(v)) => v,
        Ok(Err(e)) => {
            restore_main_after_snip(&app);
            return Err(e);
        }
        Err(e) => {
            restore_main_after_snip(&app);
            return Err(format!("Screen snip capture task failed: {e}"));
        }
    };

    if let Ok(mut g) = state.inner.lock() {
        g.pending_snip = Some(PendingSnipCapture {
            width: vw,
            height: vh,
            rgba,
            preview_data_url: preview_data_url.clone(),
        });
    }

    let snip_win = app
        .get_webview_window("snip")
        .ok_or_else(|| {
            restore_main_after_snip(&app);
            "Snipping overlay window is unavailable".to_string()
        })?;
    let _ = snip_win.set_position(PhysicalPosition::new(vx, vy));
    let _ = snip_win.set_size(PhysicalSize::new(vw, vh));
    let _ = snip_win.emit("vpn://snip-ready", &preview_data_url);
    let _ = snip_win.show();
    // Re-apply virtual-screen bounds AFTER show() so Windows multi-monitor DPI clamping doesn't shrink the overlay
    let _ = snip_win.set_position(PhysicalPosition::new(vx, vy));
    let _ = snip_win.set_size(PhysicalSize::new(vw, vh));
    let _ = snip_win.set_always_on_top(true);
    let _ = snip_win.set_focus();
    Ok(())
}

#[tauri::command]
pub fn get_snip_preview(state: State<'_, AppState>) -> Result<String, String> {
    let guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
    Ok(guard
        .pending_snip
        .as_ref()
        .map(|s| s.preview_data_url.clone())
        .unwrap_or_default())
}

#[tauri::command]
pub async fn cancel_screen_snip(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    if let Ok(mut g) = state.inner.lock() {
        g.pending_snip = None;
    }
    restore_main_after_snip(&app);
    let _ = app.emit("vpn://snip-cancelled", serde_json::json!({}));
    Ok(())
}

#[tauri::command]
pub async fn finish_screen_snip(
    app: AppHandle,
    state: State<'_, AppState>,
    x_ratio: f64,
    y_ratio: f64,
    w_ratio: f64,
    h_ratio: f64,
) -> Result<String, String> {
    let pending = {
        let mut g = state.inner.lock().map_err(|_| "State lock poisoned")?;
        g.pending_snip.take()
    };
    restore_main_after_snip(&app);

    let Some(cap) = pending else {
        let err = "No captured screenshot buffer found".to_string();
        let _ = app.emit(
            "vpn://snip-result",
            serde_json::json!({ "ok": false, "error": &err }),
        );
        return Err(err);
    };

    let decode_res = tokio::task::spawn_blocking(move || {
        let full_w = cap.width as f64;
        let full_h = cap.height as f64;
        let pad = 16i32;

        let raw_x = (x_ratio.clamp(0.0, 1.0) * full_w).round() as i32;
        let raw_y = (y_ratio.clamp(0.0, 1.0) * full_h).round() as i32;
        let raw_w = (w_ratio.clamp(0.0, 1.0) * full_w).round() as i32;
        let raw_h = (h_ratio.clamp(0.0, 1.0) * full_h).round() as i32;

        if raw_w < 12 || raw_h < 12 {
            return Err("Selected region is too small. Drag a box around the QR code.".into());
        }

        let cx = (raw_x - pad).max(0) as u32;
        let cy = (raw_y - pad).max(0) as u32;
        let cx2 = (raw_x + raw_w + pad).min(cap.width as i32) as u32;
        let cy2 = (raw_y + raw_h + pad).min(cap.height as i32) as u32;
        let cw = cx2.saturating_sub(cx).max(1);
        let ch = cy2.saturating_sub(cy).max(1);

        let full_img = image::RgbaImage::from_raw(cap.width, cap.height, cap.rgba)
            .ok_or_else(|| "Corrupted screenshot buffer".to_string())?;
        let cropped = image::imageops::crop_imm(&full_img, cx, cy, cw, ch).to_image();
        decode_qr_from_rgba(cw, ch, cropped.into_raw())
    })
    .await
    .map_err(|e| format!("QR snip decode task failed: {e}"))?;

    match decode_res {
        Ok(text) => {
            let _ = app.emit(
                "vpn://snip-result",
                serde_json::json!({ "ok": true, "text": &text }),
            );
            Ok(text)
        }
        Err(err) => {
            let _ = app.emit(
                "vpn://snip-result",
                serde_json::json!({ "ok": false, "error": &err }),
            );
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn add_custom_windows_app(
    state: State<'_, AppState>,
    path: String,
) -> Result<Vec<WindowsAppRule>, String> {
    let p = Path::new(&path);
    let exe = p
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Invalid executable path".to_string())?
        .to_string();
    let display_name = exe
        .strip_suffix(".exe")
        .or_else(|| exe.strip_suffix(".EXE"))
        .unwrap_or(&exe)
        .to_string();

    let mut guard = state.inner.lock().map_err(|_| "State lock poisoned")?;
    if let Some(existing) = guard
        .store
        .settings
        .windows_apps
        .iter_mut()
        .find(|a| a.exe.eq_ignore_ascii_case(&exe))
    {
        existing.bypassed = true;
    } else {
        guard.store.settings.windows_apps.insert(
            0,
            WindowsAppRule {
                id: format!("app-{}", Uuid::new_v4().simple()),
                name: display_name,
                exe,
                category: "Custom".into(),
                bypassed: true,
            },
        );
    }
    save_store(&guard.store_path, &guard.store);
    Ok(guard.store.settings.windows_apps.clone())
}

#[tauri::command]
pub async fn quit_app(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.cleanup_all();
    let _ = app.remove_tray_by_id("metrovpn-tray");
    release_single_instance_mutex();
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod updater_tests {
    use super::*;

    #[test]
    fn test_trusted_update_url_validation() {
        assert!(is_trusted_update_url(
            "https://github.com/Metro-dens/MetroVPN-for-Windows/releases/download/v2.7.7/Metrovpn_2.7.7_x64-setup.exe"
        ));
        assert!(is_trusted_update_url(
            "https://objects.githubusercontent.com/github-production-release-asset-123/test.exe"
        ));
        assert!(!is_trusted_update_url(
            "http://github.com/Metro-dens/MetroVPN-for-Windows/releases/latest/download/Metrovpn.exe"
        ));
        assert!(!is_trusted_update_url("https://evil.example.com/Metrovpn.exe"));
        assert!(!is_trusted_update_url(
            "https://github.com/attacker/other-repo/releases/download/v1.0/Metrovpn.exe"
        ));
        assert!(!is_trusted_update_url(
            "https://user:pass@github.com/Metro-dens/MetroVPN-for-Windows/releases/latest"
        ));
    }

    #[test]
    fn test_compare_versions_ordering() {
        assert_eq!(compare_versions("2.7.7", "2.7.6"), std::cmp::Ordering::Greater);
        assert_eq!(compare_versions("v2.7.6", "2.7.6"), std::cmp::Ordering::Equal);
        assert_eq!(compare_versions("2.7.5", "2.7.6"), std::cmp::Ordering::Less);
        assert_eq!(compare_versions("2.10.0", "2.9.9"), std::cmp::Ordering::Greater);
        assert_eq!(compare_versions("2.7.8", "2.7.8-rc.1"), std::cmp::Ordering::Greater);
        assert_eq!(compare_versions("2.7.8-rc.1", "2.7.8"), std::cmp::Ordering::Less);
        assert_eq!(compare_versions("2.7.8-rc.2", "2.7.8-rc.1"), std::cmp::Ordering::Greater);
    }

    #[test]
    fn test_quota_parser_and_targets_security() {
        // 3x-ui {"success":true,"obj":null} must not be treated as found
        let res = parse_quota_response(r#"{"success":true,"msg":"","obj":null}"#).unwrap();
        assert!(!res.found);

        // extract_single_host strips schemes and handles IPv6 brackets
        assert_eq!(extract_single_host("https://vpn.metrodens.site:443/path").as_deref(), Some("vpn.metrodens.site"));
        assert_eq!(extract_single_host("[2606:4700::1]:443").as_deref(), Some("2606:4700::1"));

        // Third-party node must NOT send UUID to DEFAULT_QUOTA_HOST (vpn.metrodens.site)
        let third_party = crate::parser::parse_vless_uri(
            "vless://secret-uuid+1@thirdparty.example.com:443?security=tls&sni=thirdparty.example.com#Other"
        ).unwrap();
        let targets = build_quota_targets(&third_party);
        assert!(targets.iter().all(|t| t.host_domain != DEFAULT_QUOTA_HOST));
        assert!(targets.iter().any(|t| t.url.contains("uuid=secret-uuid%2B1")));
    }

    #[test]
    fn test_select_best_windows_asset_filters_untrusted_and_picks_setup() {
        let assets = vec![
            serde_json::json!({
                "name": "Metrovpn-windows-x64-portable.zip",
                "browser_download_url": "https://github.com/Metro-dens/MetroVPN-for-Windows/releases/download/v2.7.7/Metrovpn-windows-x64-portable.zip"
            }),
            serde_json::json!({
                "name": "Metrovpn_2.7.7_x64-setup.exe",
                "browser_download_url": "https://github.com/Metro-dens/MetroVPN-for-Windows/releases/download/v2.7.7/Metrovpn_2.7.7_x64-setup.exe"
            }),
            serde_json::json!({
                "name": "Metrovpn-standalone-x64.exe",
                "browser_download_url": "https://github.com/Metro-dens/MetroVPN-for-Windows/releases/download/v2.7.7/Metrovpn-standalone-x64.exe"
            }),
        ];
        let picked = select_best_windows_asset(Some(&assets)).expect("should pick asset");
        if cfg!(feature = "standalone-exe") {
            assert_eq!(picked.0, "Metrovpn-standalone-x64.exe");
        } else {
            assert_eq!(picked.0, "Metrovpn_2.7.7_x64-setup.exe");
        }
    }

    #[test]
    fn test_parse_sha256_for_asset() {
        let sums = "\
            0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef  Metrovpn_2.7.7_x64-setup.exe\n\
            fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210  Metrovpn-standalone-x64.exe\n";
        assert_eq!(
            parse_sha256_for_asset(sums, "Metrovpn_2.7.7_x64-setup.exe").as_deref(),
            Some("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef")
        );
        assert_eq!(parse_sha256_for_asset(sums, "missing.exe"), None);
    }
}

