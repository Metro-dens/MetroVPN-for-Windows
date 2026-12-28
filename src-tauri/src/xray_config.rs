use crate::models::{AppSettings, ServerNode};
use serde_json::{json, Value};

pub const SOCKS_PORT: u16 = 10808;
pub const HTTP_PORT: u16 = 10809;
pub const STATS_API_PORT: u16 = 10085;

#[derive(Debug, Default, Clone, Copy)]
pub struct XrayBuildOverrides<'a> {
    /// Pre-resolved server IPv4 used in TUN mode so Xray dials the pinned `/32`
    /// host route directly instead of triggering an OS DNS loop through Wintun.
    pub dial_ip_override: Option<&'a str>,
    /// Runtime-probed leaf certificate SHA-256 hex used in place of Xray 26.x's
    /// removed `"allowInsecure": true` option (`pinnedPeerCertSha256`).
    pub cert_pin_override: Option<&'a str>,
    /// Active LAN IPv4 used for SOCKS5 UDP ASSOCIATE replies in Proxy + LAN Sharing mode
    /// so Android TV / iOS / phones on LAN receive a routable UDP relay address.
    pub lan_udp_ip_override: Option<&'a str>,
}

pub fn build_xray_config(
    node: &ServerNode,
    settings: &AppSettings,
    req_socks_port: u16,
    req_http_port: u16,
    enable_api: bool,
) -> Value {
    build_xray_config_with_overrides(
        node,
        settings,
        req_socks_port,
        req_http_port,
        enable_api,
        XrayBuildOverrides::default(),
    )
}

pub fn build_xray_config_with_overrides(
    node: &ServerNode,
    settings: &AppSettings,
    req_socks_port: u16,
    req_http_port: u16,
    enable_api: bool,
    overrides: XrayBuildOverrides<'_>,
) -> Value {
    let socks_port = if enable_api { SOCKS_PORT } else { req_socks_port };
    let http_port = if enable_api { HTTP_PORT } else { req_http_port };
    let listen_addr = if settings.lan_proxy_sharing && enable_api {
        "0.0.0.0"
    } else {
        "127.0.0.1"
    };

    let sniffing_socks = if settings.sniffing_enabled {
        json!({
            "enabled": true,
            "destOverride": ["http", "tls", "quic"],
            "routeOnly": settings.sniffing_route_only
        })
    } else {
        json!({ "enabled": false })
    };

    let sniffing_http = if settings.sniffing_enabled {
        json!({
            "enabled": true,
            "destOverride": ["http", "tls"],
            "routeOnly": settings.sniffing_route_only || settings.lan_proxy_sharing
        })
    } else {
        json!({ "enabled": false })
    };

    let is_tun_mode = settings.system_mode.eq_ignore_ascii_case("TUN");
    let effective_udp = settings.udp_enabled || is_tun_mode;
    let mut socks_settings = json!({
        "auth": "noauth",
        "udp": effective_udp,
        "userLevel": 8
    });
    if effective_udp {
        // In TUN mode, tun2socks connects via loopback so keep 127.0.0.1.
        // In Proxy + LAN Sharing mode, advertise the active LAN IPv4 so LAN devices can relay UDP.
        let udp_ip = if !is_tun_mode && settings.lan_proxy_sharing {
            overrides
                .lan_udp_ip_override
                .map(str::trim)
                .filter(|ip| !ip.is_empty() && *ip != "127.0.0.1")
                .unwrap_or("127.0.0.1")
        } else {
            "127.0.0.1"
        };
        socks_settings["ip"] = json!(udp_ip);
    }

    let mut inbounds = vec![
        json!({
            "tag": "socks-in",
            "listen": listen_addr,
            "port": socks_port,
            "protocol": "socks",
            "settings": socks_settings,
            "sniffing": sniffing_socks
        }),
        json!({
            "tag": "http-in",
            "listen": listen_addr,
            "port": http_port,
            "protocol": "http",
            "settings": {
                "allowTransparent": false,
                "userLevel": 8
            },
            "sniffing": sniffing_http
        }),
    ];

    if enable_api {
        inbounds.push(json!({
            "tag": "api-in",
            "listen": "127.0.0.1",
            "port": STATS_API_PORT,
            "protocol": "dokodemo-door",
            "settings": {
                "address": "127.0.0.1"
            }
        }));
    }

    let security_is_tls_or_reality = {
        let s = node.tls_mode.trim().to_lowercase();
        s.is_empty() || s == "tls" || s == "xtls" || s == "reality"
    };
    let transport_is_udp = {
        let t = node.transport.trim().to_lowercase();
        t == "quic" || t == "h3" || t == "kcp"
    };
    let use_tls_frag =
        settings.tunnel_profile == "TLS Frag" && security_is_tls_or_reality && !transport_is_udp;

    let proxy_outbound = build_proxy_outbound(node, settings, overrides, use_tls_frag);
    let mut outbounds = vec![proxy_outbound];

    if use_tls_frag {
        let packets = if settings.fragment_packets.trim().is_empty() {
            "tlshello"
        } else {
            settings.fragment_packets.trim()
        };
        let length = if settings.fragment_length.trim().is_empty() {
            "10-20"
        } else {
            settings.fragment_length.trim()
        };
        let interval = if settings.fragment_interval.trim().is_empty() {
            "10-20"
        } else {
            settings.fragment_interval.trim()
        };

        outbounds.push(json!({
            "tag": "fragment-out",
            "protocol": "freedom",
            "settings": {
                "fragment": {
                    "packets": packets,
                    "length": length,
                    "interval": interval
                }
            }
        }));
    }

    outbounds.push(json!({
        "tag": "direct",
        "protocol": "freedom",
        "settings": {}
    }));
    outbounds.push(json!({
        "tag": "block",
        "protocol": "blackhole",
        "settings": {}
    }));

    let dns_servers = build_dns_servers(settings);
    let mut routing_rules = Vec::new();

    if enable_api {
        routing_rules.push(json!({
            "type": "field",
            "inboundTag": ["api-in"],
            "outboundTag": "api"
        }));
    }

    // Block Windows NetBIOS/mDNS multicast chatter (inspired by v2rayN SampleTunRules)
    routing_rules.push(json!({
        "type": "field",
        "network": "udp",
        "port": "135,137-139,5353",
        "outboundTag": "block"
    }));
    routing_rules.push(json!({
        "type": "field",
        "ip": ["224.0.0.0/3", "ff00::/8"],
        "outboundTag": "block"
    }));

    if !settings.ipv6_enabled {
        // Prevent IPv6 leaks when IPv6 dual-stack routing is disabled
        routing_rules.push(json!({
            "type": "field",
            "ip": ["::/0"],
            "outboundTag": "block"
        }));
    }

    if settings.routing_mode == "direct" {
        routing_rules.push(json!({
            "type": "field",
            "inboundTag": ["socks-in", "http-in"],
            "outboundTag": "direct"
        }));
    } else {
        if (settings.bypass_lan && settings.routing_mode != "global") || settings.lan_proxy_sharing {
            routing_rules.push(json!({
                "type": "field",
                "ip": [
                    "127.0.0.0/8",
                    "10.0.0.0/8",
                    "172.16.0.0/12",
                    "192.168.0.0/16"
                ],
                "outboundTag": "direct"
            }));
        }

        let extra_cidrs: Vec<String> = settings
            .tun_exclude_cidrs
            .split([',', '\n', ';', ' '])
            .map(|s| s.trim())
            .filter(|s| !s.is_empty() && is_valid_ip_or_cidr(s))
            .map(|s| s.to_string())
            .collect();
        if !extra_cidrs.is_empty() {
            routing_rules.push(json!({
                "type": "field",
                "ip": extra_cidrs,
                "outboundTag": "direct"
            }));
        }

        // Explicit final catch-all rule: forward all remaining traffic into the VPN proxy.
        // Because domainStrategy is "AsIs", domain destinations go straight to the remote VPN
        // server without Xray attempting direct host UDP:53 lookups (which deadlock in Windows TUN mode
        // and fail on Sri Lanka ISP zero-rating packages).
        routing_rules.push(json!({
            "type": "field",
            "inboundTag": ["socks-in", "http-in"],
            "outboundTag": "proxy"
        }));
    }

    let log_level = match settings.log_level.as_str() {
        "debug" | "info" | "warning" | "error" | "none" => settings.log_level.as_str(),
        _ => "warning",
    };

    let mut root = json!({
        "log": {
            "loglevel": log_level
        },
        "dns": {
            "servers": dns_servers,
            "queryStrategy": if settings.ipv6_enabled { "UseIP" } else { "UseIPv4" }
        },
        "inbounds": inbounds,
        "outbounds": outbounds,
        "routing": {
            "domainStrategy": "AsIs",
            "rules": routing_rules
        }
    });

    if enable_api {
        root["stats"] = json!({});
        root["api"] = json!({
            "tag": "api",
            "services": ["StatsService"]
        });
        root["policy"] = json!({
            "levels": {
                "0": {
                    "handshake": 4,
                    "connIdle": 120,
                    "uplinkOnly": 0,
                    "downlinkOnly": 0,
                    "statsUserUplink": true,
                    "statsUserDownlink": true
                },
                "8": {
                    "handshake": 4,
                    "connIdle": 120,
                    "uplinkOnly": 0,
                    "downlinkOnly": 0,
                    "statsUserUplink": true,
                    "statsUserDownlink": true
                }
            },
            "system": {
                "statsInboundUplink": true,
                "statsInboundDownlink": true,
                "statsOutboundUplink": true,
                "statsOutboundDownlink": true
            }
        });
    }

    root
}

fn build_dns_servers(settings: &AppSettings) -> Vec<Value> {
    let bootstrap = if settings.bootstrap_dns.trim().is_empty() {
        "1.1.1.1"
    } else {
        settings.bootstrap_dns.trim()
    };
    // Plain IP DNS resolvers first (like Android XrayConfigBuilder) so Xray never deadlocks on DoH bootstrap over ISP zero-rating packages
    match settings.dns_resolver.as_str() {
        "Cloudflare 1.1.1.2" => vec![json!("1.1.1.2"), json!("1.0.0.2"), json!(bootstrap)],
        "Google 8.8.8.8" => vec![json!("8.8.8.8"), json!("8.8.4.4"), json!(bootstrap)],
        "Quad9 9.9.9.9" => vec![json!("9.9.9.9"), json!("1.1.1.1")],
        "Custom DoH" => {
            if settings.custom_doh_url.trim().is_empty() {
                vec![json!("1.1.1.1"), json!("8.8.8.8")]
            } else {
                vec![json!(bootstrap), json!(settings.custom_doh_url.trim()), json!("8.8.8.8")]
            }
        }
        _ => vec![json!("1.1.1.1"), json!("8.8.8.8")],
    }
}

fn is_valid_ip_or_cidr(candidate: &str) -> bool {
    let clean = candidate.trim();
    if let Some((ip_part, prefix_part)) = clean.split_once('/') {
        let Ok(ip) = ip_part.parse::<std::net::IpAddr>() else {
            return false;
        };
        let Ok(prefix) = prefix_part.parse::<u8>() else {
            return false;
        };
        match ip {
            std::net::IpAddr::V4(_) => prefix <= 32,
            std::net::IpAddr::V6(_) => prefix <= 128,
        }
    } else {
        clean.parse::<std::net::IpAddr>().is_ok()
    }
}

fn is_valid_domain_name(candidate: &str) -> bool {
    let c = candidate.trim();
    !c.is_empty() && c.parse::<std::net::IpAddr>().is_err() && !c.contains('/') && !c.contains(' ')
}

fn push_unique_domain(list: &mut Vec<String>, raw: &str) {
    let clean = raw.trim();
    if is_valid_domain_name(clean) && !list.iter().any(|x| x.eq_ignore_ascii_case(clean)) {
        list.push(clean.to_string());
    }
}

fn map_mkcp_legacy_header(raw: &str) -> Option<&'static str> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "" | "none" => None,
        "srtp" => Some("srtp"),
        "utp" => Some("utp"),
        "wechat-video" | "wechat" => Some("wechat"),
        "dtls" => Some("dtls"),
        "wireguard" => Some("wireguard"),
        "dns" => Some("dns"),
        _ => None,
    }
}

fn build_mkcp_finalmask_udp(
    header_type: Option<&str>,
    seed: Option<&str>,
    dns_domain: Option<&str>,
) -> Vec<Value> {
    let mut masks = Vec::new();
    if let Some(hdr) = header_type.and_then(map_mkcp_legacy_header) {
        let mut settings = json!({ "header": hdr });
        if hdr == "dns" {
            if let Some(dom) = dns_domain.filter(|d| is_valid_domain_name(d)) {
                settings["value"] = json!(dom.trim());
            }
        }
        masks.push(json!({
            "type": "mkcp-legacy",
            "settings": settings
        }));
    }
    if let Some(s) = seed.map(str::trim).filter(|s| !s.is_empty()) {
        masks.push(json!({
            "type": "mkcp-legacy",
            "settings": { "value": s }
        }));
    }
    masks
}

fn sanitize_raw_outbound_for_xray26(
    mut raw: Value,
    overrides: XrayBuildOverrides<'_>,
    use_tls_frag: bool,
) -> Value {
    raw["tag"] = json!("proxy");

    // Strip removed top-level proxySettings (replaced by streamSettings.sockopt.dialerProxy)
    let legacy_mux = raw.as_object_mut().and_then(|obj| {
        obj.remove("proxySettings");
        obj.remove("mux")
    });

    // Step 1: Flatten removed settings.vnext / settings.servers into Xray v26.12.22 flat settings
    // and capture the original server domain BEFORE dial_ip_override replaces settings.address.
    let mut orig_domain: Option<String> = None;
    let mut dial_overridden = false;
    let protocol_lower = raw
        .get("protocol")
        .and_then(|p| p.as_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    if let Some(settings_obj) = raw.get_mut("settings").and_then(|s| s.as_object_mut()) {
        if let Some(vnext_first) = settings_obj
            .remove("vnext")
            .and_then(|v| v.as_array().and_then(|arr| arr.first().cloned()))
            .and_then(|v| v.as_object().cloned())
        {
            if let Some(addr) = vnext_first.get("address") {
                settings_obj.insert("address".to_string(), addr.clone());
            }
            if let Some(port) = vnext_first.get("port") {
                settings_obj.insert("port".to_string(), port.clone());
            }
            if let Some(user_obj) = vnext_first
                .get("users")
                .and_then(|u| u.as_array())
                .and_then(|arr| arr.first())
                .and_then(|u| u.as_object())
            {
                for (k, v) in user_obj {
                    settings_obj.insert(k.clone(), v.clone());
                }
            }
        }
        if let Some(server_first) = settings_obj
            .remove("servers")
            .and_then(|v| v.as_array().and_then(|arr| arr.first().cloned()))
            .and_then(|v| v.as_object().cloned())
        {
            for (k, v) in server_first {
                settings_obj.insert(k, v);
            }
        }

        if let Some(addr_str) = settings_obj.get("address").and_then(|v| v.as_str()) {
            if is_valid_domain_name(addr_str) {
                orig_domain = Some(addr_str.trim().to_string());
            }
        }

        if let Some(dial_ip) = overrides.dial_ip_override.filter(|ip| !ip.trim().is_empty()) {
            if settings_obj.contains_key("address") {
                settings_obj.insert("address".to_string(), json!(dial_ip.trim()));
                dial_overridden = true;
            }
        }

        // Migrate deprecated top-level mux -> settings.multiplex for VLESS/VMess without Vision flow
        let has_vision = settings_obj
            .get("flow")
            .and_then(|f| f.as_str())
            .map(|f| f.contains("vision"))
            .unwrap_or(false);
        if !has_vision && (protocol_lower == "vless" || protocol_lower == "vmess") {
            if let Some(mux_obj) = legacy_mux.as_ref().and_then(|m| m.as_object()) {
                if mux_obj.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false)
                    && !settings_obj.contains_key("multiplex")
                {
                    let conc = mux_obj
                        .get("concurrency")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(8)
                        .clamp(1, 32) as u16;
                    settings_obj.insert("multiplex".to_string(), json!({ "maxInnerConns": conc }));
                }
            }
        }
    }

    // Step 2: Sanitize streamSettings for Xray-core v26.12.22
    if let Some(ss) = raw.get_mut("streamSettings").and_then(|v| v.as_object_mut()) {
        // Migrate removed "xtls" security -> "tls"
        let security_lower = ss
            .get("security")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        let effective_security = if security_lower == "xtls" {
            ss.insert("security".to_string(), json!("tls"));
            "tls".to_string()
        } else {
            security_lower
        };

        // Migrate removed transports ("http", "h2", "quic", "h3") -> "xhttp" stream-one
        let net_lower = ss
            .get("network")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        let is_legacy_h2 = net_lower == "http" || net_lower == "h2";
        let is_legacy_h3 = net_lower == "quic" || net_lower == "h3";
        if is_legacy_h2 || is_legacy_h3 {
            let path = ss
                .get("httpSettings")
                .and_then(|h| h.get("path"))
                .and_then(|p| p.as_str())
                .unwrap_or("/")
                .to_string();
            let host = ss
                .get("httpSettings")
                .and_then(|h| h.get("host"))
                .and_then(|arr| arr.as_array())
                .and_then(|a| a.first())
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            ss.insert("network".to_string(), json!("xhttp"));
            ss.remove("httpSettings");
            ss.remove("quicSettings");
            let mut xh = json!({ "path": path, "mode": "stream-one" });
            if !host.is_empty() {
                xh["host"] = json!(host);
            }
            ss.insert("xhttpSettings".to_string(), xh);
        } else if net_lower == "kcp" || net_lower == "mkcp" {
            let (legacy_hdr, legacy_seed) = if let Some(kcp) =
                ss.get_mut("kcpSettings").and_then(|v| v.as_object_mut())
            {
                let h = kcp
                    .remove("header")
                    .and_then(|v| v.get("type").and_then(|t| t.as_str()).map(str::to_string));
                let s = kcp
                    .remove("seed")
                    .and_then(|v| v.as_str().map(str::to_string));
                (h, s)
            } else {
                (None, None)
            };
            if !ss.contains_key("finalmask") {
                let udp_masks = build_mkcp_finalmask_udp(
                    legacy_hdr.as_deref(),
                    legacy_seed.as_deref(),
                    None,
                );
                if !udp_masks.is_empty() {
                    ss.insert("finalmask".to_string(), json!({ "udp": udp_masks }));
                }
            }
        }

        // Ensure tlsSettings is sanitized/created when needed for serverName, cert pin, or H3 ALPN
        let pin_opt = overrides
            .cert_pin_override
            .map(str::trim)
            .filter(|p| !p.is_empty());
        let needs_tls_obj = ss.contains_key("tlsSettings")
            || (effective_security == "tls"
                && (pin_opt.is_some()
                    || is_legacy_h3
                    || (dial_overridden && orig_domain.is_some())));

        if needs_tls_obj {
            if !ss.get("tlsSettings").map(|v| v.is_object()).unwrap_or(false) {
                ss.insert("tlsSettings".to_string(), json!({}));
            }
            if let Some(tls) = ss.get_mut("tlsSettings").and_then(|v| v.as_object_mut()) {
                // Xray-core v26.x removed allowInsecure: true (exit 23)
                tls.remove("allowInsecure");
                if dial_overridden {
                    let sni_missing = tls
                        .get("serverName")
                        .and_then(|v| v.as_str())
                        .map(|s| s.trim().is_empty())
                        .unwrap_or(true);
                    if sni_missing {
                        if let Some(ref dom) = orig_domain {
                            tls.insert("serverName".to_string(), json!(dom));
                        }
                    }
                }
                if is_legacy_h3 {
                    tls.insert("alpn".to_string(), json!(["h3"]));
                }
                if let Some(pin) = pin_opt {
                    tls.insert("pinnedPeerCertSha256".to_string(), json!(pin));
                    tls.remove("verifyPeerCertByName");
                }
            }
        }

        if effective_security == "reality" && dial_overridden {
            if let Some(reality) = ss.get_mut("realitySettings").and_then(|v| v.as_object_mut()) {
                let sni_missing = reality
                    .get("serverName")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().is_empty())
                    .unwrap_or(true);
                if sni_missing {
                    if let Some(ref dom) = orig_domain {
                        reality.insert("serverName".to_string(), json!(dom));
                    }
                }
            }
        }

        if use_tls_frag {
            if let Some(sockopt) = ss.get_mut("sockopt").and_then(|v| v.as_object_mut()) {
                sockopt.insert("dialerProxy".to_string(), json!("fragment-out"));
            } else {
                ss.insert("sockopt".to_string(), json!({ "dialerProxy": "fragment-out" }));
            }
        }
    }

    raw
}

fn build_proxy_outbound(
    node: &ServerNode,
    settings: &AppSettings,
    overrides: XrayBuildOverrides<'_>,
    use_tls_frag: bool,
) -> Value {
    if let Some(raw) = node.raw_outbound.clone() {
        return sanitize_raw_outbound_for_xray26(raw, overrides, use_tls_frag);
    }

    let uri_lower = node.uri.to_lowercase();
    let is_vmess = uri_lower.starts_with("vmess://");
    let is_trojan = uri_lower.starts_with("trojan://");

    let security_owned = if node.tls_mode.trim().is_empty() {
        "tls".to_string()
    } else {
        let s = node.tls_mode.trim().to_lowercase();
        if s == "xtls" { "tls".to_string() } else { s }
    };
    let security = security_owned.as_str();

    let transport_owned = {
        let t = node.transport.trim().to_lowercase();
        if t.is_empty() || t == "raw" {
            "tcp".to_string()
        } else {
            t
        }
    };
    let transport = transport_owned.as_str();
    // Xray-core v26.12.22 removed legacy "http"/"h2" and "quic"/"h3" transports; migrate to xhttp stream-one
    let is_legacy_h2 = transport == "h2" || transport == "http";
    let is_legacy_h3 = transport == "quic" || transport == "h3";
    let stream_network = if transport == "splithttp" || is_legacy_h2 || is_legacy_h3 {
        "xhttp"
    } else {
        transport
    };

    let fp = if !node.fingerprint.is_empty() {
        node.fingerprint.as_str()
    } else if !settings.default_fingerprint.is_empty() {
        settings.default_fingerprint.as_str()
    } else {
        "chrome"
    };

    let effective_sni = if node.sni.trim().is_empty() {
        node.address.as_str()
    } else {
        node.sni.trim()
    };

    let mut stream_settings = json!({
        "network": stream_network,
        "security": security
    });

    if security == "reality" {
        stream_settings["realitySettings"] = json!({
            "show": false,
            "fingerprint": fp,
            "serverName": effective_sni,
            "publicKey": node.public_key.clone().unwrap_or_default(),
            "shortId": node.short_id.clone().unwrap_or_default(),
            "spiderX": node.spider_x.clone().unwrap_or_else(|| "/".into())
        });
    } else if security == "tls" {
        let alpn_list: Vec<String> = if is_legacy_h3 {
            vec!["h3".to_string()]
        } else if transport == "ws" || transport == "httpupgrade" {
            // ALWAYS force http/1.1 on WebSocket & HTTPUpgrade transports to prevent HTTP/2 400
            // upgrade rejections even if the imported URI mistakenly included alpn=h2,http/1.1.
            vec!["http/1.1".to_string()]
        } else if let Some(alpn) = &node.alpn {
            let parsed: Vec<String> = alpn
                .split(',')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect();
            if parsed.is_empty() {
                if transport == "grpc" {
                    vec!["h2".to_string()]
                } else {
                    vec!["h2".to_string(), "http/1.1".to_string()]
                }
            } else {
                parsed
            }
        } else if transport == "grpc" {
            vec!["h2".to_string()]
        } else {
            vec!["h2".to_string(), "http/1.1".to_string()]
        };

        // Resolve certificate pin (explicit pcs= from URI OR runtime-probed leaf SHA-256 for
        // allowInsecure=1 / self-signed / IP-only TLS nodes).
        // IMPORTANT: NEVER emit "allowInsecure": true because Xray-core v26+ removed it and
        // hard-exits with code 23 if present!
        let effective_pin: Option<String> = overrides
            .cert_pin_override
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| {
                node.pinned_cert_sha256
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string)
            });

        let mut tls_obj = json!({
            "serverName": effective_sni,
            "fingerprint": fp,
            "alpn": alpn_list
        });

        if let Some(pin_hex) = effective_pin {
            tls_obj["pinnedPeerCertSha256"] = json!(pin_hex);
        } else {
            let explicit_vcn_host = node
                .vcn_host
                .as_deref()
                .map(str::trim)
                .filter(|h| !h.is_empty())
                .map(str::to_string);

            let verify_peer_names: Option<String> = explicit_vcn_host.or_else(|| {
                let mut candidates = Vec::new();
                push_unique_domain(&mut candidates, &node.address);
                if let Some(h) = &node.host {
                    push_unique_domain(&mut candidates, h);
                }
                push_unique_domain(&mut candidates, effective_sni);

                if candidates.len() >= 2
                    || (candidates.len() == 1
                        && !candidates[0].eq_ignore_ascii_case(effective_sni))
                {
                    Some(candidates.join(","))
                } else {
                    None
                }
            });

            if let Some(peer_names) = verify_peer_names {
                tls_obj["verifyPeerCertByName"] = json!(peer_names);
            }
        }
        stream_settings["tlsSettings"] = tls_obj;
    }

    let sanitized_vcn_host = node.vcn_host.as_deref().and_then(|raw| {
        raw.split(',')
            .map(str::trim)
            .find(|h| !h.is_empty() && !h.contains('*') && !h.contains(' ') && !h.contains('/'))
    });

    let host_header = node
        .host
        .as_deref()
        .map(str::trim)
        .filter(|h| !h.is_empty())
        .or(sanitized_vcn_host)
        .unwrap_or(effective_sni);

    let path_str = node
        .path
        .as_deref()
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .unwrap_or("/");

    match stream_network {
        "ws" => {
            let mut ws = json!({
                "path": path_str
            });
            if !host_header.is_empty() {
                ws["host"] = json!(host_header);
            }
            stream_settings["wsSettings"] = ws;
        }
        "httpupgrade" => {
            let mut hu = json!({
                "path": path_str
            });
            if !host_header.is_empty() {
                hu["host"] = json!(host_header);
            }
            stream_settings["httpupgradeSettings"] = hu;
        }
        "xhttp" => {
            let default_mode = if is_legacy_h2 || is_legacy_h3 {
                "stream-one"
            } else {
                "auto"
            };
            let mut xh = json!({
                "path": path_str,
                "mode": node.mode.as_deref().filter(|m| !m.trim().is_empty()).unwrap_or(default_mode)
            });
            if !host_header.is_empty() {
                xh["host"] = json!(host_header);
            }
            if let Some(extra_raw) = &node.extra {
                if let Ok(extra_val) = serde_json::from_str::<Value>(extra_raw.trim()) {
                    xh["extra"] = extra_val;
                }
            }
            stream_settings["xhttpSettings"] = xh;
        }
        "tcp" => {
            let header_t = node
                .header_type
                .as_deref()
                .map(str::trim)
                .unwrap_or("none")
                .to_lowercase();
            if header_t == "http" {
                let req_host = if host_header.is_empty() {
                    node.address.as_str()
                } else {
                    host_header
                };
                stream_settings["tcpSettings"] = json!({
                    "header": {
                        "type": "http",
                        "request": {
                            "version": "1.1",
                            "method": "GET",
                            "path": [path_str],
                            "headers": {
                                "Host": [req_host]
                            }
                        }
                    }
                });
            } else {
                stream_settings["tcpSettings"] = json!({
                    "header": { "type": "none" }
                });
            }
        }
        "grpc" => {
            let multi_mode = node
                .mode
                .as_deref()
                .map(|m| m.eq_ignore_ascii_case("multi"))
                .unwrap_or(false);
            let mut grpc = json!({
                "serviceName": node.service_name.clone().unwrap_or_else(|| "grpc".into()),
                "multiMode": multi_mode
            });
            if let Some(auth) = &node.authority {
                if !auth.trim().is_empty() {
                    grpc["authority"] = json!(auth.trim());
                }
            }
            stream_settings["grpcSettings"] = grpc;
        }
        "kcp" => {
            stream_settings["kcpSettings"] = json!({});
            let udp_masks = build_mkcp_finalmask_udp(
                node.header_type.as_deref(),
                node.seed.as_deref(),
                Some(host_header),
            );
            if !udp_masks.is_empty() {
                stream_settings["finalmask"] = json!({
                    "udp": udp_masks
                });
            }
        }
        _ => {}
    }

    if use_tls_frag {
        stream_settings["sockopt"] = json!({
            "dialerProxy": "fragment-out"
        });
    }

    let dial_address = overrides
        .dial_ip_override
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(node.address.as_str());

    let has_vision_flow = node
        .flow
        .as_deref()
        .map(|f| f.contains("vision"))
        .unwrap_or(false);

    let mut outbound = if is_vmess {
        json!({
            "tag": "proxy",
            "protocol": "vmess",
            "settings": {
                "address": dial_address,
                "port": node.port,
                "id": node.uuid,
                "alterId": 0,
                "security": node.encryption.clone().unwrap_or_else(|| "auto".into()),
                "level": 8
            },
            "streamSettings": stream_settings
        })
    } else if is_trojan {
        json!({
            "tag": "proxy",
            "protocol": "trojan",
            "settings": {
                "address": dial_address,
                "port": node.port,
                "password": node.uuid,
                "level": 8
            },
            "streamSettings": stream_settings
        })
    } else {
        let mut settings_obj = json!({
            "address": dial_address,
            "port": node.port,
            "id": node.uuid,
            "encryption": node.encryption.clone().unwrap_or_else(|| "none".into()),
            "level": 8
        });
        if let Some(flow) = &node.flow {
            if !flow.is_empty()
                && transport == "tcp"
                && (security == "tls" || security == "reality")
            {
                settings_obj["flow"] = json!(flow);
            }
        }
        json!({
            "tag": "proxy",
            "protocol": "vless",
            "settings": settings_obj,
            "streamSettings": stream_settings
        })
    };

    if settings.mux_enabled && !is_trojan && !has_vision_flow && stream_network != "xhttp" {
        let conc = settings.mux_concurrency.clamp(1, 32);
        if let Some(settings_obj) = outbound.get_mut("settings").and_then(|s| s.as_object_mut()) {
            settings_obj.insert("multiplex".to_string(), json!({ "maxInnerConns": conc }));
        }
    }

    outbound
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parser::parse_vless_uri;

    #[test]
    fn test_xray_config_strict_vcn_and_lan_sharing() {
        let node = parse_vless_uri("vless://a94b7c12-e3f1-48a2-b910-81c450d912fa@1.2.3.4:443?encryption=none&security=tls&sni=st1.zoom.us&vcn=vpn.metrodens.site&fp=chrome&alpn=h2,http/1.1&flow=xtls-rprx-vision&type=tcp#SG-01%20SLT").unwrap();
        let mut settings = AppSettings::default();
        settings.lan_proxy_sharing = true;
        settings.tunnel_profile = "Strict VCN".into();
        settings.cert_pinning = true;

        let cfg = build_xray_config(&node, &settings, SOCKS_PORT, HTTP_PORT, true);
        let inbounds = cfg["inbounds"].as_array().unwrap();
        assert_eq!(inbounds[0]["listen"], "0.0.0.0");
        assert_eq!(inbounds[0]["settings"]["ip"], "127.0.0.1");
        assert_eq!(inbounds[2]["port"], STATS_API_PORT);
        assert_eq!(cfg["routing"]["domainStrategy"], "AsIs");

        let proxy = &cfg["outbounds"][0];
        let tls = &proxy["streamSettings"]["tlsSettings"];
        assert_eq!(proxy["settings"]["address"], "1.2.3.4");
        assert_eq!(proxy["settings"]["id"], "a94b7c12-e3f1-48a2-b910-81c450d912fa");
        assert_eq!(proxy["settings"]["flow"], "xtls-rprx-vision");
        assert!(proxy["settings"].get("vnext").is_none());
        assert_eq!(tls["verifyPeerCertByName"], "vpn.metrodens.site");
        assert!(tls.get("allowInsecure").is_none());
    }

    #[test]
    fn test_xray_config_tls_frag_adds_dialer_proxy() {
        let node = parse_vless_uri("vless://a94b7c12-e3f1-48a2-b910-81c450d912fa@1.2.3.4:443?encryption=none&security=tls&sni=st1.zoom.us&type=tcp#SG-01").unwrap();
        let mut settings = AppSettings::default();
        settings.tunnel_profile = "TLS Frag".into();
        settings.fragment_length = "20-40".into();

        let cfg = build_xray_config(&node, &settings, SOCKS_PORT, HTTP_PORT, true);
        let outbounds = cfg["outbounds"].as_array().unwrap();
        assert_eq!(
            outbounds[0]["streamSettings"]["sockopt"]["dialerProxy"],
            "fragment-out"
        );
        let frag = outbounds.iter().find(|o| o["tag"] == "fragment-out").unwrap();
        assert_eq!(frag["settings"]["fragment"]["length"], "20-40");
    }

    #[test]
    fn test_xray_config_infers_vcn_for_spoofed_sni_domain_and_tun_dial_ip() {
        let node = parse_vless_uri("vless://7f3bd91d-9110-45ac-aec9-304c74e49e83@vpn.metrodens.site:443?encryption=none&type=tcp&headerType=none&security=tls&fp=chrome&sni=st1.zoom.us&alpn=h2%2Chttp%2F1.1#SLT%20Fiber%20-%20Zoom%20Meet%20Max%20%2F%20Lite-SLT-FIBER-ZOOM-VIP-%40METRODENZ-122").unwrap();
        let settings = AppSettings::default();
        let cfg = build_xray_config_with_overrides(
            &node,
            &settings,
            SOCKS_PORT,
            HTTP_PORT,
            true,
            XrayBuildOverrides {
                dial_ip_override: Some("185.100.10.20"),
                cert_pin_override: None,
                ..Default::default()
            },
        );
        let proxy = &cfg["outbounds"][0];
        let tls = &proxy["streamSettings"]["tlsSettings"];
        assert_eq!(proxy["settings"]["address"], "185.100.10.20");
        assert!(proxy["settings"].get("vnext").is_none());
        assert_eq!(tls["serverName"], "st1.zoom.us");
        assert_eq!(tls["verifyPeerCertByName"], "vpn.metrodens.site,st1.zoom.us");
        assert!(tls.get("allowInsecure").is_none());
        assert_eq!(tls["fingerprint"], "chrome");
        assert_eq!(tls["alpn"], json!(["h2", "http/1.1"]));
        assert_eq!(proxy["streamSettings"]["network"], "tcp");
        assert_eq!(proxy["streamSettings"]["tcpSettings"]["header"]["type"], "none");
    }

    #[test]
    fn test_xray_config_never_emits_allow_insecure_and_supports_cert_pin() {
        let node = parse_vless_uri("vless://11111111-2222-3333-4444-555555555555@170.114.52.22:443?type=ws&host=zoom.metrodens.site&path=%2F&security=tls&sni=zoom.metrodens.site&alpn=h2,http/1.1&allowInsecure=1#CF-WS").unwrap();
        let settings = AppSettings::default();
        let cfg = build_xray_config_with_overrides(
            &node,
            &settings,
            SOCKS_PORT,
            HTTP_PORT,
            true,
            XrayBuildOverrides {
                dial_ip_override: None,
                cert_pin_override: Some("abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789"),
                ..Default::default()
            },
        );
        let tls = &cfg["outbounds"][0]["streamSettings"]["tlsSettings"];
        assert!(tls.get("allowInsecure").is_none());
        assert_eq!(
            tls["pinnedPeerCertSha256"],
            "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789"
        );
        assert_eq!(tls["alpn"], json!(["http/1.1"]));
    }

    #[test]
    fn test_xray_config_migrates_h2_quic_h3_to_xhttp_stream_one() {
        let node_h2 = parse_vless_uri("vless://11111111-2222-3333-4444-555555555555@vpn.metrodens.site:443?type=h2&path=%2Fh2&security=tls&sni=vpn.metrodens.site#H2-Node").unwrap();
        let settings = AppSettings::default();
        let cfg_h2 = build_xray_config(&node_h2, &settings, SOCKS_PORT, HTTP_PORT, true);
        let ss_h2 = &cfg_h2["outbounds"][0]["streamSettings"];
        assert_eq!(ss_h2["network"], "xhttp");
        assert_eq!(ss_h2["xhttpSettings"]["mode"], "stream-one");
        assert_eq!(ss_h2["xhttpSettings"]["path"], "/h2");

        for tr in ["quic", "h3"] {
            let node = parse_vless_uri(&format!(
                "vless://11111111-2222-3333-4444-555555555555@vpn.metrodens.site:443?type={tr}&path=%2Ffast&security=tls&sni=vpn.metrodens.site#H3-Node"
            ))
            .unwrap();
            let cfg = build_xray_config(&node, &settings, SOCKS_PORT, HTTP_PORT, true);
            let ss = &cfg["outbounds"][0]["streamSettings"];
            assert_eq!(ss["network"], "xhttp");
            assert_eq!(ss["xhttpSettings"]["mode"], "stream-one");
            assert_eq!(ss["tlsSettings"]["alpn"], json!(["h3"]));
        }
    }

    #[test]
    fn test_xray_config_kcp_emits_finalmask_mkcp_legacy() {
        let node = parse_vless_uri("vless://11111111-2222-3333-4444-555555555555@1.2.3.4:443?type=kcp&headerType=wechat-video&seed=mysecret&security=tls&sni=vpn.metrodens.site#KCP-Node").unwrap();
        let settings = AppSettings::default();
        let cfg = build_xray_config(&node, &settings, SOCKS_PORT, HTTP_PORT, true);
        let ss = &cfg["outbounds"][0]["streamSettings"];
        assert_eq!(ss["network"], "kcp");
        assert_eq!(ss["kcpSettings"], json!({}));
        let masks = ss["finalmask"]["udp"].as_array().unwrap();
        assert_eq!(masks.len(), 2);
        assert_eq!(masks[0], json!({ "type": "mkcp-legacy", "settings": { "header": "wechat" } }));
        assert_eq!(masks[1], json!({ "type": "mkcp-legacy", "settings": { "value": "mysecret" } }));
    }

    #[test]
    fn test_xray_config_mux_uses_settings_multiplex() {
        let node = parse_vless_uri("vless://11111111-2222-3333-4444-555555555555@vpn.metrodens.site:443?type=ws&security=tls&sni=vpn.metrodens.site#WS-Mux").unwrap();
        let mut settings = AppSettings::default();
        settings.mux_enabled = true;
        settings.mux_concurrency = 12;
        let cfg = build_xray_config(&node, &settings, SOCKS_PORT, HTTP_PORT, true);
        let proxy = &cfg["outbounds"][0];
        assert!(proxy.get("mux").is_none());
        assert_eq!(proxy["settings"]["multiplex"]["maxInnerConns"], 12);
    }

    #[test]
    fn test_xray_config_tun_forces_socks_udp_and_validates_exclude_cidrs() {
        let node = parse_vless_uri("vless://11111111-2222-3333-4444-555555555555@vpn.metrodens.site:443?type=tcp&security=tls#Node").unwrap();
        let mut settings = AppSettings::default();
        settings.system_mode = "TUN".into();
        settings.udp_enabled = false;
        settings.tun_exclude_cidrs = "1.2.3.4/24, not-an-ip, 2001:db8::/32, 999.0.0.1/8, 8.8.8.8".into();

        let cfg = build_xray_config(&node, &settings, SOCKS_PORT, HTTP_PORT, true);
        assert_eq!(cfg["inbounds"][0]["settings"]["udp"], true);
        assert_eq!(cfg["inbounds"][0]["settings"]["ip"], "127.0.0.1");

        let rules = cfg["routing"]["rules"].as_array().unwrap();
        let direct_custom = rules
            .iter()
            .find(|r| {
                r["outboundTag"] == "direct"
                    && r["ip"]
                        .as_array()
                        .map(|a| a.iter().any(|x| x == "1.2.3.4/24"))
                        .unwrap_or(false)
            })
            .expect("custom direct rule should exist");
        assert_eq!(
            direct_custom["ip"],
            json!(["1.2.3.4/24", "2001:db8::/32", "8.8.8.8"])
        );
    }

    #[test]
    fn test_sanitize_raw_outbound_full_xray26_12_migration() {
        let legacy = json!({
            "tag": "custom",
            "protocol": "vless",
            "proxySettings": { "tag": "old-chain" },
            "settings": {
                "vnext": [{
                    "address": "vpn.metrodens.site",
                    "port": 443,
                    "users": [{
                        "id": "11111111-2222-3333-4444-555555555555",
                        "encryption": "none",
                        "level": 8
                    }]
                }]
            },
            "streamSettings": {
                "network": "quic",
                "security": "xtls",
                "sockopt": { "mark": 255 }
            }
        });
        let out = sanitize_raw_outbound_for_xray26(
            legacy,
            XrayBuildOverrides {
                dial_ip_override: Some("172.236.133.252"),
                cert_pin_override: Some("deadbeef"),
                ..Default::default()
            },
            true,
        );
        assert!(out.get("proxySettings").is_none());
        assert!(out["settings"].get("vnext").is_none());
        assert_eq!(out["settings"]["address"], "172.236.133.252");
        assert_eq!(out["settings"]["port"], 443);
        assert_eq!(out["settings"]["id"], "11111111-2222-3333-4444-555555555555");
        let ss = &out["streamSettings"];
        assert_eq!(ss["network"], "xhttp");
        assert_eq!(ss["security"], "tls");
        assert_eq!(ss["xhttpSettings"]["mode"], "stream-one");
        assert_eq!(ss["tlsSettings"]["serverName"], "vpn.metrodens.site");
        assert_eq!(ss["tlsSettings"]["alpn"], json!(["h3"]));
        assert_eq!(ss["tlsSettings"]["pinnedPeerCertSha256"], "deadbeef");
        assert_eq!(ss["sockopt"]["mark"], 255);
        assert_eq!(ss["sockopt"]["dialerProxy"], "fragment-out");
    }

    #[test]
    fn test_live_xray_core_validates_all_generated_configs() {
        let Ok(xray_bin) = std::env::var("XRAY_TEST_BIN") else {
            return;
        };
        if !std::path::Path::new(&xray_bin).exists() {
            panic!("XRAY_TEST_BIN does not exist: {xray_bin}");
        }

        let cases: Vec<(&str, ServerNode, AppSettings, XrayBuildOverrides)> = vec![
            (
                "vless_tcp_tls_vcn_proxy",
                parse_vless_uri("vless://11111111-2222-3333-4444-555555555555@vpn.metrodens.site:443?encryption=none&type=tcp&security=tls&fp=chrome&sni=st1.zoom.us&vcn=vpn.metrodens.site&alpn=h2%2Chttp%2F1.1#VLESS-VCN").unwrap(),
                AppSettings::default(),
                XrayBuildOverrides::default(),
            ),
            (
                "vless_tcp_reality_tun_frag",
                parse_vless_uri("vless://11111111-2222-3333-4444-555555555555@vpn.metrodens.site:443?type=tcp&security=reality&fp=chrome&sni=www.cloudflare.com&pbk=7L9qN1-X6q8f7u3Y0y6u3W2v1Z9a8b7c6d5e4f3g2h0&sid=01ef&flow=xtls-rprx-vision#REALITY").unwrap(),
                {
                    let mut s = AppSettings::default();
                    s.system_mode = "TUN".into();
                    s.tunnel_profile = "TLS Frag".into();
                    s.tun_exclude_cidrs = "1.2.3.4/24, 8.8.8.8".into();
                    s
                },
                XrayBuildOverrides { dial_ip_override: Some("172.236.133.252"), cert_pin_override: None, ..Default::default() },
            ),
            (
                "vless_ws_tls_cert_pin_mux",
                parse_vless_uri("vless://11111111-2222-3333-4444-555555555555@vpn.metrodens.site:443?type=ws&path=%2Fws&host=vpn.metrodens.site&security=tls&sni=st1.zoom.us&pcs=abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789#WS-PCS").unwrap(),
                {
                    let mut s = AppSettings::default();
                    s.mux_enabled = true;
                    s.mux_concurrency = 8;
                    s
                },
                XrayBuildOverrides::default(),
            ),
            (
                "vless_grpc_multi",
                parse_vless_uri("vless://11111111-2222-3333-4444-555555555555@vpn.metrodens.site:443?type=grpc&serviceName=gun&mode=multi&authority=auth.metrodens.site&security=tls&sni=st1.zoom.us#GRPC").unwrap(),
                AppSettings::default(),
                XrayBuildOverrides::default(),
            ),
            (
                "vless_httpupgrade",
                parse_vless_uri("vless://11111111-2222-3333-4444-555555555555@vpn.metrodens.site:443?type=httpupgrade&path=%2Fhu&host=vpn.metrodens.site&security=tls&sni=st1.zoom.us#HU").unwrap(),
                AppSettings::default(),
                XrayBuildOverrides::default(),
            ),
            (
                "vless_xhttp",
                parse_vless_uri("vless://11111111-2222-3333-4444-555555555555@vpn.metrodens.site:443?type=xhttp&path=%2Fxh&mode=packet-up&host=vpn.metrodens.site&security=tls&sni=st1.zoom.us#XHTTP").unwrap(),
                AppSettings::default(),
                XrayBuildOverrides::default(),
            ),
            (
                "vless_legacy_h2_migrated",
                parse_vless_uri("vless://11111111-2222-3333-4444-555555555555@vpn.metrodens.site:443?type=h2&path=%2Fh2&security=tls&sni=vpn.metrodens.site#H2").unwrap(),
                AppSettings::default(),
                XrayBuildOverrides::default(),
            ),
            (
                "vless_legacy_quic_h3_migrated",
                parse_vless_uri("vless://11111111-2222-3333-4444-555555555555@vpn.metrodens.site:443?type=quic&path=%2Fh3&security=tls&sni=vpn.metrodens.site#QUIC").unwrap(),
                AppSettings::default(),
                XrayBuildOverrides::default(),
            ),
            (
                "vless_mkcp_finalmask",
                parse_vless_uri("vless://11111111-2222-3333-4444-555555555555@1.2.3.4:443?type=kcp&headerType=wechat-video&seed=myseed&security=tls&sni=vpn.metrodens.site#KCP").unwrap(),
                AppSettings::default(),
                XrayBuildOverrides::default(),
            ),
            (
                "vmess_ws_tls",
                crate::parser::parse_vmess_uri(&format!(
                    "vmess://{}",
                    base64::Engine::encode(
                        &base64::engine::general_purpose::STANDARD,
                        r#"{"v":"2","ps":"VMess","add":"vpn.metrodens.site","port":"443","id":"11111111-2222-3333-4444-555555555555","aid":"0","net":"ws","path":"/vm","host":"vpn.metrodens.site","tls":"tls","sni":"st1.zoom.us"}"#
                    )
                )).unwrap(),
                AppSettings::default(),
                XrayBuildOverrides::default(),
            ),
            (
                "trojan_tcp_tls",
                crate::parser::parse_trojan_uri("trojan://secretpass@vpn.metrodens.site:443?security=tls&sni=st1.zoom.us#Trojan").unwrap(),
                AppSettings::default(),
                XrayBuildOverrides::default(),
            ),
            (
                "raw_legacy_vnext_json_migrated",
                crate::parser::parse_xray_json(r#"{
                    "tag": "LegacyRaw",
                    "protocol": "vless",
                    "settings": { "vnext": [{ "address": "vpn.metrodens.site", "port": 443, "users": [{ "id": "11111111-2222-3333-4444-555555555555", "encryption": "none" }] }] },
                    "streamSettings": { "network": "quic", "security": "tls", "tlsSettings": { "serverName": "vpn.metrodens.site" } }
                }"#).unwrap(),
                AppSettings::default(),
                XrayBuildOverrides::default(),
            ),
        ];

        let tmp_dir = std::env::temp_dir().join("metrovpn_xray_validate");
        let _ = std::fs::create_dir_all(&tmp_dir);

        for (label, node, settings, overrides) in cases {
            let cfg = build_xray_config_with_overrides(
                &node,
                &settings,
                SOCKS_PORT,
                HTTP_PORT,
                false,
                overrides,
            );
            let cfg_path = tmp_dir.join(format!("{label}.json"));
            std::fs::write(&cfg_path, serde_json::to_string_pretty(&cfg).unwrap()).unwrap();
            let output = std::process::Command::new(&xray_bin)
                .args(["run", "-test", "-c", cfg_path.to_str().unwrap()])
                .output()
                .expect("failed to execute xray test binary");
            let stdout = String::from_utf8_lossy(&output.stdout);
            let stderr = String::from_utf8_lossy(&output.stderr);
            assert!(
                output.status.success(),
                "Xray-core v26.12.22 rejected Windows config '{label}':\nSTDOUT:\n{stdout}\nSTDERR:\n{stderr}\nCONFIG:\n{}",
                serde_json::to_string_pretty(&cfg).unwrap()
            );
        }
        let _ = std::fs::remove_dir_all(&tmp_dir);
    }
}
