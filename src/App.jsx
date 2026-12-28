import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback,
} from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import {
  Home,
  Globe,
  Gauge,
  Settings,
  Plus,
  QrCode,
  Minus,
  X,
  Power,
  ShieldCheck,
  Shield,
  Copy,
  Check,
  ArrowDown,
  ArrowUp,
  RefreshCw,
  Search,
  Star,
  ChevronRight,
  ChevronDown,
  Zap,
  Activity,
  Layers,
  Monitor,
  ClipboardPaste,
  Wifi,
  Sparkles,
  AlertCircle,
  MoreVertical,
  Trash2,
  Edit3,
  Share2,
  Terminal,
  Download,
  PanelRight,
  AppWindow,
  Camera,
  Pause,
  Play,
  ShieldAlert,
  FolderOpen,
  HelpCircle,
  RotateCcw,
  Send,
  ExternalLink,
  Cpu,
  Video,
  Compass,
  ScanLine,
  Info,
  Lock,
  Scale,
} from 'lucide-react';
import {
  IN_TAURI,
  copyClipboard,
  invokeCmd,
  isSnipWindowMode,
  isTrayWindowMode,
  listenEvent,
  openExternalUrl,
  pickExeFile,
  readClipboard,
  savePngDialog,
  showMainWindowFromTray,
  windowHide,
  windowMinimize,
} from './tauriBridge';
import ispSltImg from './assets/isp_slt.jpg';
import ispDialogImg from './assets/isp_dialog.jpg';
import ispHutchImg from './assets/isp_hutch.jpg';
import ispAirtelImg from './assets/isp_airtel.jpg';
import ispMobitelImg from './assets/isp_mobitel.jpg';
import metrovpnWordmark from './assets/metrovpn_wordmark.png';
import metrovpnApkIcon from './assets/metrovpn_apk_icon.png';

const APP_VERSION = '2.7.10';

const OPEN_SOURCE_LICENSES = [
  {
    name: 'Metrovpn for Windows',
    version: `v${APP_VERSION}`,
    license: 'MIT License',
    copyright: 'Copyright (c) 2026 Metro Dens',
    url: 'https://github.com/Metro-dens/MetroVPN-for-Windows',
    note: 'Desktop client source code and UI shell.',
  },
  {
    name: 'Xray-core (xray.exe)',
    version: 'v26.12.22',
    license: 'MPL-2.0',
    copyright: 'Project X / XTLS Contributors',
    url: 'https://github.com/XTLS/Xray-core',
    note: 'Distributed unmodified as a standalone external process. Full MPL-2.0 text bundled in licenses/MPL-2.0.txt.',
  },
  {
    name: 'tun2socks (tun2socks.exe)',
    version: 'v2.7.0',
    license: 'GPL-3.0',
    copyright: 'Copyright (c) xjasonlyu & contributors',
    url: 'https://github.com/xjasonlyu/tun2socks/releases/tag/v2.7.0',
    note: 'Distributed unmodified as a separate standalone CLI executable (GPL-3.0 §5 aggregate). Corresponding source available at the upstream link; full GPL-3.0 text in licenses/GPL-3.0.txt.',
  },
  {
    name: 'Wintun (wintun.dll)',
    version: 'Signed Prebuilt Driver',
    license: 'Wintun Prebuilt / GPL-2.0',
    copyright: 'Copyright (C) 2018-2021 WireGuard LLC. All Rights Reserved.',
    url: 'https://www.wintun.net/',
    note: 'Unmodified Microsoft-signed WireGuard Wintun driver redistributed alongside tun2socks.exe. Source at https://git.zx2c4.com/wintun.',
  },
  {
    name: 'v2fly GeoIP & GeoSite',
    version: 'geoip.dat / geosite.dat',
    license: 'CC-BY-SA-4.0 & MIT',
    copyright: 'v2fly Contributors / MaxMind GeoLite2',
    url: 'https://github.com/v2fly/geoip',
    note: 'Includes GeoLite2 data created by MaxMind (https://www.maxmind.com).',
  },
  {
    name: 'Tauri v2, Rust Crates & React UI',
    version: 'Tauri 2 • React 19 • qrcode • jsQR',
    license: 'MIT / Apache-2.0 / ISC',
    copyright: 'Tauri Programme, Tokio, Rustls, React, Framer Motion, node-qrcode, jsQR & Lucide contributors',
    url: 'https://github.com/Metro-dens/MetroVPN-for-Windows/blob/main/THIRD-PARTY-LICENSES.md',
    note: 'Full third-party license table and Apache-2.0 text bundled in licenses/THIRD-PARTY-LICENSES.md.',
  },
];

const ISP_BRANDS = {
  SLT: { id: 'SLT', label: 'SLT', displayName: 'SLT Fiber', img: ispSltImg, bg: '#FFFFFF' },
  Dialog: { id: 'Dialog', label: 'Dialog', displayName: 'Dialog', img: ispDialogImg, bg: '#FFFFFF' },
  Hutch: { id: 'Hutch', label: 'Hutch', displayName: 'Hutch', img: ispHutchImg, bg: '#FF6600' },
  Airtel: { id: 'Airtel', label: 'Airtel', displayName: 'Airtel', img: ispAirtelImg, bg: '#FFFFFF' },
  Mobitel: { id: 'Mobitel', label: 'Mobitel', displayName: 'SLT-Mobitel', img: ispMobitelImg, bg: '#FFFFFF' },
};

function detectIspBrand(node) {
  if (!node) return null;
  const hay = `${node.isp || ''} ${node.name || ''} ${node.sni || ''} ${node.host || ''}`.toLowerCase();
  if (hay.includes('mobitel')) return ISP_BRANDS.Mobitel;
  if (hay.includes('dialog')) return ISP_BRANDS.Dialog;
  if (hay.includes('hutch')) return ISP_BRANDS.Hutch;
  if (hay.includes('airtel')) return ISP_BRANDS.Airtel;
  if (hay.includes('slt') || hay.includes('stl') || hay.includes('fiber')) return ISP_BRANDS.SLT;
  return null;
}

function IspBadge({ node, size = 40, isActive = false }) {
  const brand = detectIspBrand(node);
  if (brand) {
    return (
      <div
        className="rounded-full overflow-hidden flex items-center justify-center shrink-0 shadow-sm"
        style={{
          width: size,
          height: size,
          backgroundColor: brand.bg,
          border: `1.5px solid ${isActive ? '#FF5449' : 'rgba(255,255,255,0.16)'}`,
          padding: size >= 40 ? 3 : 2,
        }}
        title={brand.displayName}
      >
        <img
          src={brand.img}
          alt={brand.displayName}
          className="w-full h-full object-cover rounded-full"
        />
      </div>
    );
  }
  return (
    <div
      className="rounded-full flex items-center justify-center font-jakarta font-bold shrink-0"
      style={{
        width: size,
        height: size,
        fontSize: size >= 40 ? 13 : 10,
        backgroundColor: isActive ? '#281A1A' : '#151213',
        border: `1px solid ${isActive ? '#6A4745' : '#2E2627'}`,
        color: '#F4ECEC',
      }}
    >
      {node?.region || 'VL'}
    </div>
  );
}

// ============================================================================
// DESIGN TOKENS & SPRING PHYSICS (Material 3 Expressive — Dark Crimson)
// ============================================================================
const SPRING = {
  type: 'spring',
  stiffness: 380,
  damping: 28,
  mass: 0.9,
};

const SPRING_SOFT = {
  type: 'spring',
  stiffness: 320,
  damping: 30,
};

const COLORS = {
  stage: '#0A0708',
  obsidian: 'rgba(18, 13, 14, 0.72)',
  surface: 'rgba(31, 24, 26, 0.62)',
  surfaceBorder: 'rgba(255, 224, 222, 0.11)',
  surfaceActive: 'rgba(66, 33, 33, 0.64)',
  surfaceActiveBorder: 'rgba(255, 110, 100, 0.34)',
  crimson: '#9B0A12',
  crimsonHover: '#B50D17',
  coral: '#FF5449',
  neonDown: '#FF5B52',
  neonUp: '#FFC966',
  amber: '#E6C280',
  amberBg: 'rgba(62, 47, 24, 0.72)',
  taupe: 'rgba(79, 54, 53, 0.80)',
  taupeHover: '#5C4341',
  mint: '#6DD5B0',
  textPrimary: '#F4ECEC',
  textMuted: '#B2A1A2',
};

const GLASS_CARD = {
  backgroundColor: COLORS.surface,
  border: `1px solid ${COLORS.surfaceBorder}`,
  backdropFilter: 'blur(18px) saturate(145%)',
  WebkitBackdropFilter: 'blur(18px) saturate(145%)',
  boxShadow: 'inset 0 1px 0 rgba(255, 228, 226, 0.10), 0 12px 28px -14px rgba(0, 0, 0, 0.68)',
};

const GLASS_ACTIVE = {
  backgroundColor: COLORS.surfaceActive,
  border: `1px solid ${COLORS.surfaceActiveBorder}`,
  backdropFilter: 'blur(18px) saturate(150%)',
  WebkitBackdropFilter: 'blur(18px) saturate(150%)',
  boxShadow: 'inset 0 1px 0 rgba(255, 184, 178, 0.14), 0 12px 28px -12px rgba(155, 10, 18, 0.28)',
};

const GLASS_CONNECTED = {
  backgroundColor: 'rgba(19, 44, 35, 0.72)',
  border: '1.5px solid rgba(109, 213, 176, 0.65)',
  backdropFilter: 'blur(18px) saturate(155%)',
  WebkitBackdropFilter: 'blur(18px) saturate(155%)',
  boxShadow: 'inset 0 1px 0 rgba(160, 255, 220, 0.18), 0 12px 30px -10px rgba(109, 213, 176, 0.26)',
};

const GLASS_INSET = {
  backgroundColor: COLORS.obsidian,
  border: '1px solid rgba(255, 220, 218, 0.08)',
  boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.04)',
};

const GLASS_MODAL = {
  backgroundColor: 'rgba(29, 22, 24, 0.84)',
  border: '1px solid rgba(255, 224, 222, 0.15)',
  backdropFilter: 'blur(24px) saturate(155%)',
  WebkitBackdropFilter: 'blur(24px) saturate(155%)',
  boxShadow: 'inset 0 1px 0 rgba(255, 228, 226, 0.12), 0 28px 64px -16px rgba(0, 0, 0, 0.85)',
};

function useSmoothedNumber(target, durationMs = 260) {
  const [val, setVal] = useState(target);
  const currentRef = useRef(target);

  useEffect(() => {
    const startVal = currentRef.current;
    if (Math.abs(target - startVal) < 0.0005) {
      currentRef.current = target;
      setVal(target);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / durationMs);
      const ease = 1 - Math.pow(1 - p, 3);
      const next = startVal + (target - startVal) * ease;
      currentRef.current = next;
      setVal(next);
      if (p < 1) {
        raf = requestAnimationFrame(step);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs]);

  return val;
}

function useSmoothedSeries(targetSeries, durationMs = 280) {
  const [series, setSeries] = useState(targetSeries);
  const curRef = useRef(targetSeries);

  useEffect(() => {
    const len = targetSeries?.length || 0;
    if (len === 0) return;
    const start = curRef.current && curRef.current.length === len ? [...curRef.current] : [...targetSeries];
    let raf = 0;
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / durationMs);
      const ease = 1 - Math.pow(1 - p, 3);
      const next = targetSeries.map((tgt, idx) => start[idx] + (tgt - start[idx]) * ease);
      curRef.current = next;
      setSeries(next);
      if (p < 1) {
        raf = requestAnimationFrame(step);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [targetSeries, durationMs]);

  return series;
}

// ============================================================================
// MATHEMATICAL SVG PATH GENERATORS
// ============================================================================
function generateScallopedPath(cx, cy, baseR, amplitude, lobes = 12, samples = 120) {
  let d = '';
  for (let i = 0; i < samples; i++) {
    const theta = (i / samples) * Math.PI * 2;
    const r = baseR + amplitude * Math.cos(lobes * theta);
    const x = cx + r * Math.cos(theta);
    const y = cy + r * Math.sin(theta);
    d += `${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)} `;
  }
  return `${d}Z`;
}

function generateWavyArcPath(
  cx,
  cy,
  radius,
  fraction,
  startDeg = 135,
  sweepDeg = 270,
  waveAmp = 3.2,
  totalWaves = 24,
  phaseOffset = 0
) {
  const clamped = Math.max(0, Math.min(1, fraction));
  if (clamped < 0.008) return { d: '', endPt: null };
  const steps = Math.max(18, Math.round(200 * clamped));
  let d = '';
  let lastPt = null;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * clamped;
    const deg = startDeg + t * sweepDeg;
    const rad = (deg * Math.PI) / 180;
    const endTaper =
      Math.sin(Math.min(1, (i / steps) * 6) * (Math.PI / 2)) *
      Math.sin(Math.min(1, ((steps - i) / steps) * 6) * (Math.PI / 2));
    const r = radius + waveAmp * endTaper * Math.sin(t * totalWaves * Math.PI * 2 - phaseOffset);
    const x = cx + r * Math.cos(rad);
    const y = cy + r * Math.sin(rad);
    lastPt = { x, y };
    d += `${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)} `;
  }
  return { d: d.trim(), endPt: lastPt };
}

function generateSmoothArcPath(cx, cy, radius, startDeg = 135, sweepDeg = 270) {
  const steps = 90;
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const deg = startDeg + (i / steps) * sweepDeg;
    const rad = (deg * Math.PI) / 180;
    const x = cx + radius * Math.cos(rad);
    const y = cy + radius * Math.sin(rad);
    d += `${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)} `;
  }
  return d.trim();
}

function buildSparklineGeometry(values, width, height, padY = 5, padRight = 6) {
  if (!values || values.length < 2) {
    return { linePath: '', areaPath: '', endPt: null };
  }
  const clean = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const peak = Math.max(...clean);
  const baseY = height - padY;
  const endX = Math.max(4, width - padRight);
  if (peak <= 0.001) {
    const linePath = `M 0 ${baseY.toFixed(1)} L ${endX.toFixed(1)} ${baseY.toFixed(1)}`;
    const areaPath = `${linePath} L ${endX.toFixed(1)} ${height} L 0 ${height} Z`;
    return { linePath, areaPath, endPt: { x: endX, y: baseY } };
  }
  const maxVal = peak * 1.18;
  const usableH = Math.max(4, height - padY * 2);
  const stepX = endX / (clean.length - 1);
  const clampY = (y) => Math.max(padY, Math.min(baseY, y));
  const pts = clean.map((v, i) => ({
    x: i * stepX,
    y: clampY(baseY - (v / maxVal) * usableH),
  }));

  // Smooth Catmull-Rom to cubic Bezier spline so lines glide without sharp corners
  let linePath = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = clampY(p1.y + (p2.y - p0.y) / 6);
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = clampY(p2.y - (p3.y - p1.y) / 6);
    linePath += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  const last = pts[pts.length - 1];
  const areaPath = `${linePath} L ${last.x.toFixed(2)} ${height} L ${pts[0].x.toFixed(2)} ${height} Z`;
  return { linePath, areaPath, endPt: last };
}

// ============================================================================
// INITIAL FALLBACK DATA (Replaced immediately by Tauri IPC on mount)
// ============================================================================
const INITIAL_NODES = [];
const INITIAL_WINDOWS_APPS = [];

const DNS_OPTIONS = ['Cloudflare 1.1.1.1', 'Cloudflare 1.1.1.2', 'Google 8.8.8.8', 'Quad9 9.9.9.9', 'Custom DoH'];
const MTU_OPTIONS = [1500, 1420, 1360, 1280];

function formatTimer(totalSec) {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

function formatThroughput(mbps) {
  if (!mbps || mbps <= 0.001) return { value: '0.0', unit: 'KB/s' };
  if (mbps < 1) {
    return { value: (mbps * 125).toFixed(1), unit: 'KB/s' };
  }
  return { value: mbps.toFixed(1), unit: 'Mbps' };
}

function formatUsageData(usedGB) {
  const bytes = Math.max(0, (usedGB || 0) * 1073741824);
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(usedGB || 0).toFixed(2)} GB`;
}

function safeDecodeURIComponent(str) {
  if (typeof str !== 'string') return '';
  try {
    return decodeURIComponent(str);
  } catch {
    return str;
  }
}

function safeDecodeBase64Utf8(raw) {
  try {
    let cleaned = String(raw || '').trim().replace(/-/g, '+').replace(/_/g, '/');
    if (!cleaned) return null;
    const pad = cleaned.length % 4;
    if (pad) cleaned += '='.repeat(4 - pad);
    const bin = atob(cleaned);
    const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return null;
  }
}

function detectIspNameFromText(text) {
  const lower = String(text || '').toLowerCase();
  if (lower.includes('mobitel')) return 'Mobitel';
  if (lower.includes('dialog')) return 'Dialog';
  if (lower.includes('hutch')) return 'Hutch';
  if (lower.includes('airtel')) return 'Airtel';
  if (lower.includes('slt') || lower.includes('stl') || lower.includes('fiber')) return 'SLT Fiber';
  return 'Custom';
}

function formatTransportLabel(rawTransport) {
  const rawTr = String(rawTransport || 'tcp').toLowerCase();
  if (rawTr === 'ws') return 'WS';
  if (rawTr === 'grpc') return 'gRPC';
  if (rawTr === 'httpupgrade') return 'HTTPUpgrade';
  if (rawTr === 'xhttp' || rawTr === 'splithttp') return 'XHTTP';
  if (rawTr === 'h2' || rawTr === 'http') return 'H2';
  if (rawTr === 'kcp') return 'mKCP';
  return 'TCP';
}

function speedToGaugeFraction(mbps) {
  const v = Math.max(0, Number(mbps) || 0);
  if (v <= 0.01) return 0.06;
  // Smooth Ookla-style nonlinear curve spanning 0 -> 1000+ Mbps
  const stops = [
    [0, 0.06],
    [10, 0.22],
    [50, 0.44],
    [100, 0.58],
    [250, 0.76],
    [500, 0.9],
    [1000, 0.98],
  ];
  for (let i = 1; i < stops.length; i++) {
    const [x0, y0] = stops[i - 1];
    const [x1, y1] = stops[i];
    if (v <= x1) {
      return y0 + ((v - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return 0.98;
}

function parsePreviewNode(raw, mode = 'uri') {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  if (mode === 'json' || trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed);
      const net = formatTransportLabel(obj?.streamSettings?.network || 'tcp');
      const sec = String(obj?.streamSettings?.security || 'tls').toUpperCase();
      const hasVcn = Boolean(obj?.streamSettings?.tlsSettings?.verifyPeerCertByName);
      const fallbackAddr =
        obj?.settings?.vnext?.[0]?.address || obj?.settings?.servers?.[0]?.address || '';
      const sni = String(
        obj.sni || obj?.streamSettings?.tlsSettings?.serverName || fallbackAddr || ''
      ).trim();
      const name = String(obj.tag || fallbackAddr || 'Imported Xray JSON Node').trim();
      return {
        name,
        isp: obj.isp || detectIspNameFromText(`${name} ${sni}`),
        sni: sni || '—',
        protocol: hasVcn ? `${net}+TLS+VCN` : `${net}+${sec}`,
      };
    } catch {
      return null;
    }
  }

  const firstLine =
    trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => /^(?:vless|vmess|trojan):\/\//i.test(l)) || trimmed;

  const lower = firstLine.toLowerCase();
  if (!lower.startsWith('vless://') && !lower.startsWith('vmess://') && !lower.startsWith('trojan://')) {
    return null;
  }

  if (lower.startsWith('vmess://')) {
    const b64Part = firstLine.slice('vmess://'.length).split('#')[0].trim();
    const decoded = safeDecodeBase64Utf8(b64Part);
    if (decoded) {
      try {
        const obj = JSON.parse(decoded);
        if (obj && typeof obj === 'object') {
          const name = String(obj.ps || obj.add || 'Imported VMess Node').trim();
          const sni = String(obj.sni || obj.host || obj.add || '').trim();
          const trLabel = formatTransportLabel(obj.net || 'tcp');
          const sec = String(obj.tls || '').toLowerCase();
          const baseProto = sec === 'tls' ? `${trLabel}+TLS` : sec === 'reality' ? `${trLabel}+REALITY` : trLabel;
          return {
            name: name || 'Imported VMess Node',
            isp: detectIspNameFromText(`${name} ${sni} ${obj.host || ''}`),
            sni: sni || '—',
            protocol: `VMess • ${baseProto}`,
          };
        }
      } catch {
        // Fall through to generic URI parsing for AEAD vmess:// links
      }
    }
  }

  const hashIdx = firstLine.indexOf('#');
  let name = 'Imported Tunnel Node';
  if (hashIdx !== -1 && hashIdx < firstLine.length - 1) {
    name = safeDecodeURIComponent(firstLine.slice(hashIdx + 1)).trim() || 'Imported Tunnel Node';
  }
  const sniMatch = firstLine.match(/[?&](?:sni|serverName|peer)=([^&#]+)/i);
  const hostMatch = firstLine.match(/@(?:\[([^\]]+)\]|([^:/?#]+))/i);
  const host = safeDecodeURIComponent(hostMatch ? hostMatch[1] || hostMatch[2] || '' : '').trim();
  const sni = sniMatch ? safeDecodeURIComponent(sniMatch[1]).trim() : host;
  const typeMatch = firstLine.match(/[?&](?:type|network)=([^&#]+)/i);
  const secMatch = firstLine.match(/[?&]security=([^&#]+)/i);
  const trLabel = formatTransportLabel(typeMatch ? safeDecodeURIComponent(typeMatch[1]) : 'tcp');
  const rawSec = (secMatch ? safeDecodeURIComponent(secMatch[1]) : 'tls').toLowerCase();
  const hasExplicitVcn = /[?&](?:vcn|verifyPeerCertByName)=/i.test(firstLine);
  const baseProto =
    rawSec === 'reality'
      ? `${trLabel}+REALITY`
      : rawSec === 'none'
      ? trLabel
      : hasExplicitVcn
      ? `${trLabel}+TLS+VCN`
      : `${trLabel}+TLS`;
  const protocol = lower.startsWith('trojan://')
    ? `Trojan • ${baseProto}`
    : lower.startsWith('vmess://')
    ? `VMess • ${baseProto}`
    : baseProto;

  return {
    name,
    isp: detectIspNameFromText(`${name} ${sni} ${host}`),
    sni: sni || '—',
    protocol,
  };
}

// ============================================================================
// SHARED LIVE APPLICATION STATE STORE (Backed by Tauri v2 IPC)
// ============================================================================
const MetroContext = createContext(null);

function useMetro() {
  const ctx = useContext(MetroContext);
  if (!ctx) throw new Error('useMetro must be used inside MetroProvider');
  return ctx;
}

const DEFAULT_SETTINGS_STATE = {
  systemMode: 'TUN',
  tunnelProfile: 'Strict VCN',
  lanProxySharing: false,
  splitTunneling: false,
  bypassLan: true,
  dnsResolver: 'Cloudflare 1.1.1.1',
  customDohUrl: 'https://dns.quad9.net/dns-query',
  mtu: 1420,
  certPinning: true,
  startWithWindows: false,
  activeNodeId: null,
  windowsApps: INITIAL_WINDOWS_APPS,
  socksPort: 10808,
  httpPort: 10809,
  udpEnabled: true,
  sniffingEnabled: true,
  sniffingRouteOnly: false,
  systemProxyExceptions:
    '<local>;localhost;127.*;10.*;172.16.*;172.17.*;172.18.*;172.19.*;172.2*;172.30.*;172.31.*;192.168.*',
  autoConnectOnLaunch: false,
  closeToTray: true,
  routingMode: 'rule',
  fragmentPackets: 'tlshello',
  fragmentLength: '10-20',
  fragmentInterval: '10-20',
  ipv6Enabled: false,
  tunStrictRoute: true,
  tunExcludeCidrs: '',
  bootstrapDns: '1.1.1.1',
  allowInsecureFallback: false,
  defaultFingerprint: 'chrome',
  muxEnabled: false,
  muxConcurrency: 8,
  logLevel: 'warning',
  savedSubscriptions: [],
  subUseProxy: false,
  subClearBeforeUpdate: false,
  latencyMode: 'http_204',
  latencyTestUrl: 'https://www.gstatic.com/generate_204',
  onboardingCompleted: false,
  autoCheckUpdates: true,
};

function MetroProvider({ children, isTray = false }) {
  const [activeRoute, setActiveRoute] = useState('home');
  const [railExpanded, setRailExpanded] = useState(false);
  const [windowMinimizedToTray, setWindowMinimizedToTray] = useState(false);
  const [trayFlyoutOpen, setTrayFlyoutOpen] = useState(false);

  const [connectionStatus, setConnectionStatus] = useState('disconnected');
  const [sessionSeconds, setSessionSeconds] = useState(0);

  const [nodes, setNodes] = useState(INITIAL_NODES);
  const [activeNodeId, setActiveNodeId] = useState(null);
  const [testingAllPings, setTestingAllPings] = useState(false);
  const [failedPingIds, setFailedPingIds] = useState({});
  const [syncingQuotaIds, setSyncingQuotaIds] = useState({});

  const [downHistory, setDownHistory] = useState(Array(14).fill(0));
  const [upHistory, setUpHistory] = useState(Array(14).fill(0));
  const [totalSessionBytes, setTotalSessionBytes] = useState({ down: 0, up: 0 });

  const [speedTestActive, setSpeedTestActive] = useState(false);
  const [speedTestProgress, setSpeedTestProgress] = useState(null);
  const [speedTestPhase, setSpeedTestPhase] = useState('ready');
  const [speedTestError, setSpeedTestError] = useState('');
  const [speedTestGauge, setSpeedTestGauge] = useState({ speed: 0, fraction: 0.06 });
  const [speedTestMetrics, setSpeedTestMetrics] = useState({
    ping: 0,
    jitter: 0,
    download: 0,
    upload: 0,
  });
  const [speedHistory, setSpeedHistory] = useState([]);

  const [settingsState, setSettingsState] = useState(DEFAULT_SETTINGS_STATE);
  const [localLanIp, setLocalLanIp] = useState('127.0.0.1');
  const [settingsNeedsReconnect, setSettingsNeedsReconnect] = useState(false);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addModalTab, setAddModalTab] = useState('uri');
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState('general');
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [appsModalOpen, setAppsModalOpen] = useState(false);
  const [scanningApps, setScanningApps] = useState(false);
  const [appsError, setAppsError] = useState('');
  const [logsDrawerOpen, setLogsDrawerOpen] = useState(false);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [pendingTunNodeId, setPendingTunNodeId] = useState(null);
  const [shareNodeModal, setShareNodeModal] = useState(null);
  const [editNodeModal, setEditNodeModal] = useState(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateCheckError, setUpdateCheckError] = useState('');
  const [updateInfo, setUpdateInfo] = useState(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [updateDownloadProgress, setUpdateDownloadProgress] = useState(null);
  const [licensesModalOpen, setLicensesModalOpen] = useState(false);

  const [logs, setLogs] = useState([]);
  const [logsStreaming, setLogsStreaming] = useState(true);
  const [toasts] = useState([]);
  const [connectionError, setConnectionError] = useState('');

  const settingsRef = useRef(settingsState);
  const connectionStatusRef = useRef(connectionStatus);
  const activeNodeIdRef = useRef(activeNodeId);
  const connectReqIdRef = useRef(0);

  useEffect(() => {
    settingsRef.current = settingsState;
  }, [settingsState]);

  useEffect(() => {
    connectionStatusRef.current = connectionStatus;
  }, [connectionStatus]);

  useEffect(() => {
    activeNodeIdRef.current = activeNodeId;
  }, [activeNodeId]);

  const appendLog = useCallback((tag, msg) => {
    const now = new Date();
    const time = [now.getHours(), now.getMinutes(), now.getSeconds()]
      .map((v) => String(v).padStart(2, '0'))
      .join(':');
    setLogs((prev) => [...prev.slice(-499), { id: `l-${Date.now()}-${Math.random()}`, time, tag, msg }]);
  }, []);

  const clearLogs = useCallback(async () => {
    setLogs([]);
    if (IN_TAURI) {
      try {
        await invokeCmd('clear_logs');
      } catch {
        // ignore clear_logs error
      }
    }
  }, []);

  // Floating toast popups are intentionally silenced (only native Windows toast fires on VPN connect).
  const pushToast = useCallback(
    (message, tone = 'neutral') => {
      const clean = String(message || '').trim();
      if (!clean) return;
      if (tone === 'amber') {
        appendLog('Warning', clean);
      }
    },
    [appendLog]
  );

  const syncingAllRef = useRef(false);
  const lastAllSyncMsRef = useRef(0);
  const syncAllQuotas = useCallback(async (force = false) => {
    if (!IN_TAURI || isTray || syncingAllRef.current) return;
    const now = Date.now();
    if (!force && now - lastAllSyncMsRef.current < 4000) return;
    syncingAllRef.current = true;
    lastAllSyncMsRef.current = now;
    try {
      const updatedList = await invokeCmd('sync_all_quotas');
      if (Array.isArray(updatedList)) {
        setNodes(updatedList);
      }
    } catch {
      // ignore silent background quota sync failure
    } finally {
      syncingAllRef.current = false;
    }
  }, [isTray]);

  const applySettingsObject = useCallback((s) => {
    if (!s) return;
    const prev = settingsRef.current;
    const next = {
      ...prev,
      ...s,
      socksPort: 10808,
      httpPort: 10809,
      windowsApps: Array.isArray(s.windowsApps) ? s.windowsApps : prev.windowsApps,
      savedSubscriptions: Array.isArray(s.savedSubscriptions) ? s.savedSubscriptions : prev.savedSubscriptions,
    };
    settingsRef.current = next;
    setSettingsState(next);
    if (s.activeNodeId !== undefined) {
      const nextId = s.activeNodeId || null;
      activeNodeIdRef.current = nextId;
      setActiveNodeId(nextId);
    }
  }, []);

  const patchSettingsLocal = useCallback((patch) => {
    if (!patch) return;
    const next = {
      ...settingsRef.current,
      ...patch,
      socksPort: 10808,
      httpPort: 10809,
    };
    settingsRef.current = next;
    setSettingsState(next);
    if (patch.activeNodeId !== undefined) {
      const nextId = patch.activeNodeId || null;
      activeNodeIdRef.current = nextId;
      setActiveNodeId(nextId);
    }
  }, []);

  const selectActiveNodeId = useCallback(
    (nodeId) => {
      const nextId = nodeId || null;
      activeNodeIdRef.current = nextId;
      setActiveNodeId(nextId);
      patchSettingsLocal({ activeNodeId: nextId });
    },
    [patchSettingsLocal]
  );

  const syncWindowsAppsLocal = useCallback(
    (apps) => {
      if (!Array.isArray(apps)) return;
      patchSettingsLocal({ windowsApps: apps });
    },
    [patchSettingsLocal]
  );

  const applyStatusSnapshot = useCallback(
    (status, { isEvent = false } = {}) => {
      if (!status) return;
      const rawNorm = (status.status || 'Disconnected').toLowerCase();
      const norm = rawNorm === 'error' ? 'disconnected' : rawNorm;
      connectionStatusRef.current = norm;
      setConnectionStatus(norm);
      setSessionSeconds(status.elapsedSecs || 0);
      if (status.systemMode) {
        patchSettingsLocal({ systemMode: status.systemMode });
      }
      if (status.activeNodeId !== undefined) {
        const nextId = status.activeNodeId || null;
        if (nextId || isEvent) {
          selectActiveNodeId(nextId);
        }
      }
      if (status.localLanIp) {
        setLocalLanIp(status.localLanIp);
      }
      if (rawNorm === 'connected') {
        setConnectionError(status.message ? String(status.message) : '');
      } else if (rawNorm === 'disconnected') {
        setDownHistory(Array(14).fill(0));
        setUpHistory(Array(14).fill(0));
        setTotalSessionBytes({ down: 0, up: 0 });
        setSettingsNeedsReconnect(false);
        setConnectionError('');
      } else if (rawNorm === 'error') {
        setDownHistory(Array(14).fill(0));
        setUpHistory(Array(14).fill(0));
        setTotalSessionBytes({ down: 0, up: 0 });
        setSettingsNeedsReconnect(false);
        setConnectionError(status.message ? String(status.message) : 'Connection failed');
      }
    },
    [patchSettingsLocal, selectActiveNodeId]
  );

  useEffect(() => {
    if (!IN_TAURI) return undefined;
    let mounted = true;
    const unsubs = [];

    const addListener = async (eventName, handler) => {
      const unsub = await listenEvent(eventName, handler);
      if (!mounted) {
        if (typeof unsub === 'function') unsub();
        return;
      }
      unsubs.push(unsub);
    };

    (async () => {
      try {
        // Register ALL listeners BEFORE initial IPC fetches so startup events are never missed
        const listenerPromises = [
          addListener('vpn://servers-updated', (updatedList) => {
            if (!mounted || !Array.isArray(updatedList)) return;
            setNodes(updatedList);
            const curId = activeNodeIdRef.current;
            if (!curId || !updatedList.some((n) => n.id === curId)) {
              const fallbackId = updatedList[0]?.id || null;
              selectActiveNodeId(fallbackId);
            }
          }),
          addListener('vpn://telemetry', (payload) => {
            if (!mounted || !payload) return;
            const downMbps = Number(((payload.downBps * 8) / 1_000_000).toFixed(2));
            const upMbps = Number(((payload.upBps * 8) / 1_000_000).toFixed(2));
            setSessionSeconds(payload.elapsedSecs || 0);
            setTotalSessionBytes({ down: payload.totalDown || 0, up: payload.totalUp || 0 });
            setDownHistory((prev) => [...prev.slice(1), downMbps]);
            setUpHistory((prev) => [...prev.slice(1), upMbps]);
            if (payload.activeNodeQuotaUsedGb != null) {
              const targetId = settingsRef.current?.activeNodeId || activeNodeIdRef.current;
              setNodes((prev) =>
                prev.map((n, idx) =>
                  (targetId ? n.id === targetId : idx === 0)
                    ? { ...n, quotaUsedGB: payload.activeNodeQuotaUsedGb }
                    : n
                )
              );
            }
          }),
          addListener('vpn://quota-updated', (updatedNode) => {
            if (!mounted || !updatedNode) return;
            setNodes((prev) => prev.map((n) => (n.id === updatedNode.id ? { ...n, ...updatedNode } : n)));
          }),
          addListener('vpn://status', (status) => {
            if (!mounted || !status) return;
            applyStatusSnapshot(status, { isEvent: true });
          }),
          addListener('vpn://ping-updated', (res) => {
            if (!mounted || !res) return;
            setNodes((prev) =>
              prev.map((n) =>
                n.id === res.id ? { ...n, ping: res.pingMs ?? null, online: Boolean(res.online) } : n
              )
            );
            setFailedPingIds((prev) => {
              const next = { ...prev };
              if (res.pingMs == null || !res.online) {
                next[res.id] = true;
              } else {
                delete next[res.id];
              }
              return next;
            });
          }),
        ];

        if (!isTray) {
          listenerPromises.push(
            addListener('update://progress', (prog) => {
              if (!mounted || !prog) return;
              setUpdateDownloadProgress(prog);
              if (prog.phase === 'error' || prog.phase === 'ready') {
                setDownloadingUpdate(false);
              }
            }),
            addListener('vpn://log', (entry) => {
              if (!mounted || !entry) return;
              setLogs((prev) => [...prev.slice(-499), entry]);
            }),
            addListener('speedtest://progress', (prog) => {
              if (!mounted || !prog) return;
              setSpeedTestProgress(prog);
              if (prog.phase === 'error') {
                setSpeedTestPhase('ready');
                setSpeedTestGauge({ speed: 0, fraction: 0.06 });
                return;
              }
              setSpeedTestPhase(prog.phase || 'ready');
              if (prog.mbps != null) {
                setSpeedTestGauge({
                  speed: prog.mbps,
                  fraction: speedToGaugeFraction(prog.mbps),
                });
              }
              setSpeedTestMetrics((prev) => ({
                ping: prog.pingMs ?? prev.ping,
                jitter: prog.jitterMs ?? prev.jitter,
                download: prog.downloadMbps ?? prev.download,
                upload: prog.uploadMbps ?? prev.upload,
              }));
            })
          );
        }

        await Promise.all(listenerPromises);
        if (!mounted) return;

        if (isTray) {
          const [srvList, settings, status] = await Promise.all([
            invokeCmd('list_servers'),
            invokeCmd('get_settings'),
            invokeCmd('get_status'),
          ]);
          if (!mounted) return;
          applySettingsObject(settings);
          if (Array.isArray(srvList)) {
            setNodes(srvList);
            if (!settings?.activeNodeId && srvList[0]) {
              selectActiveNodeId(srvList[0].id);
            }
          }
          if (status) {
            applyStatusSnapshot(status, { isEvent: false });
          }
        } else {
          const [srvList, settings, status, initLogs, history] = await Promise.all([
            invokeCmd('list_servers'),
            invokeCmd('get_settings'),
            invokeCmd('get_status'),
            invokeCmd('get_logs'),
            invokeCmd('get_speed_history'),
          ]);
          if (!mounted) return;
          applySettingsObject(settings);
          if (Array.isArray(srvList)) {
            setNodes(srvList);
            if (!settings?.activeNodeId && srvList[0]) {
              selectActiveNodeId(srvList[0].id);
            }
            if (srvList.length > 0) {
              syncAllQuotas(true);
            }
          }
          if (settings && !settings.onboardingCompleted) {
            setOnboardingOpen(true);
          }
          if (status) {
            applyStatusSnapshot(status, { isEvent: false });
          }
          if (Array.isArray(initLogs)) setLogs(initLogs);
          if (Array.isArray(history)) setSpeedHistory(history);

          // Auto-check for updates on launch if enabled (matching Android MainViewModel)
          if (!settings || settings.autoCheckUpdates !== false) {
            invokeCmd('check_github_update')
              .then((info) => {
                if (!mounted || !info) return;
                setUpdateInfo(info);
                if (info.updateAvailable) {
                  setUpdateModalOpen(true);
                }
              })
              .catch((err) => {
                if (mounted) appendLog('Info', `Auto-update check skipped: ${String(err)}`);
              });
          }
        }
      } catch (err) {
        if (mounted) {
          appendLog('Warning', `Initial backend hydration error: ${String(err)}`);
        }
      }
    })();

    const refreshTrayOnFocus = async () => {
      if (!mounted) return;
      try {
        const [srvList, status, settings] = await Promise.all([
          invokeCmd('list_servers'),
          invokeCmd('get_status'),
          invokeCmd('get_settings'),
        ]);
        if (!mounted) return;
        applySettingsObject(settings);
        if (Array.isArray(srvList)) {
          setNodes(srvList);
          if (!settings?.activeNodeId && srvList[0] && !status?.activeNodeId) {
            selectActiveNodeId(srvList[0].id);
          }
        }
        if (status) {
          applyStatusSnapshot(status, { isEvent: false });
        }
      } catch {
        // ignore focus refresh failure
      }
    };

    if (isTray) {
      window.addEventListener('focus', refreshTrayOnFocus);
    }

    const quotaTimer = isTray
      ? null
      : setInterval(() => {
          syncAllQuotas(false);
        }, 60000);

    return () => {
      mounted = false;
      if (isTray) {
        window.removeEventListener('focus', refreshTrayOnFocus);
      }
      if (quotaTimer) clearInterval(quotaTimer);
      unsubs.forEach((u) => typeof u === 'function' && u());
    };
  }, [isTray, applySettingsObject, applyStatusSnapshot, selectActiveNodeId, appendLog, syncAllQuotas]);

  const activeNode = useMemo(
    () => nodes.find((n) => n.id === activeNodeId) || nodes[0] || null,
    [nodes, activeNodeId]
  );

  const persistSettingsPatch = useCallback(
    async (patch, options = {}) => {
      const { reconnect = false, affectsTunnel = true } = options;
      const prevSettings = settingsRef.current;
      const next = {
        ...prevSettings,
        activeNodeId: activeNodeIdRef.current ?? prevSettings.activeNodeId,
        ...patch,
        socksPort: 10808,
        httpPort: 10809,
      };
      applySettingsObject(next);
      if (connectionStatusRef.current === 'connected' && affectsTunnel && !reconnect) {
        setSettingsNeedsReconnect(true);
      }
      if (IN_TAURI) {
        try {
          await invokeCmd('update_settings', { settings: next, reconnect });
          if (reconnect) setSettingsNeedsReconnect(false);
          return true;
        } catch (err) {
          applySettingsObject(prevSettings);
          const msg = String(err);
          if (msg.includes('ADMIN_REQUIRED')) {
            if (isTray) {
              setConnectionError('Administrator privileges required for TUN Mode.');
              showMainWindowFromTray();
            } else {
              setPendingTunNodeId(activeNodeIdRef.current || activeNode?.id || null);
              setAdminModalOpen(true);
            }
          } else {
            if (reconnect) setConnectionError(msg);
            pushToast(`Settings error: ${msg}`, 'amber');
          }
          return false;
        }
      }
      return true;
    },
    [isTray, activeNode, applySettingsObject, pushToast]
  );

  const applySettingsAndReconnect = useCallback(async () => {
    if (!IN_TAURI) {
      setSettingsNeedsReconnect(false);
      return;
    }
    try {
      await invokeCmd('reconnect_active');
      setSettingsNeedsReconnect(false);
    } catch (err) {
      const msg = String(err);
      if (msg.includes('ADMIN_REQUIRED')) {
        if (isTray) {
          setConnectionError('Administrator privileges required for TUN Mode.');
          showMainWindowFromTray();
        } else {
          setPendingTunNodeId(activeNodeIdRef.current || activeNode?.id || null);
          setAdminModalOpen(true);
        }
      } else {
        setConnectionError(msg);
        pushToast(`Reconnect failed: ${msg}`, 'amber');
      }
    }
  }, [isTray, activeNode, pushToast]);

  const resetSettingsToDefault = useCallback(async () => {
    if (!IN_TAURI) {
      applySettingsObject(DEFAULT_SETTINGS_STATE);
      return;
    }
    try {
      const fresh = await invokeCmd('reset_settings');
      applySettingsObject(fresh);
      if (connectionStatusRef.current === 'connected') setSettingsNeedsReconnect(true);
    } catch (err) {
      pushToast(`Reset failed: ${String(err)}`, 'amber');
    }
  }, [applySettingsObject, pushToast]);

  const completeOnboarding = useCallback(
    async (openImportTab = null) => {
      setOnboardingOpen(false);
      if (openImportTab) {
        setAddModalTab(openImportTab);
        setAddModalOpen(true);
      }
      await persistSettingsPatch({ onboardingCompleted: true }, { affectsTunnel: false });
    },
    [persistSettingsPatch]
  );

  const syncNodeQuota = useCallback(
    async (nodeId, silent = false) => {
      if (!nodeId || !IN_TAURI) return { ok: true };
      setSyncingQuotaIds((prev) => ({ ...prev, [nodeId]: true }));
      try {
        const updated = await invokeCmd('sync_node_quota', { id: nodeId });
        if (updated) {
          setNodes((prev) => prev.map((n) => (n.id === updated.id ? { ...n, ...updated } : n)));
        }
        return { ok: true };
      } catch (err) {
        const msg = String(err);
        if (!silent) {
          pushToast(`Quota sync: ${msg}`, 'amber');
        }
        return { ok: false, error: msg };
      } finally {
        setSyncingQuotaIds((prev) => {
          const copy = { ...prev };
          delete copy[nodeId];
          return copy;
        });
      }
    },
    [pushToast]
  );

  const connectToNode = useCallback(
    async (nodeId, forcedMode) => {
      const target = nodes.find((n) => n.id === nodeId);
      if (!target) {
        if (isTray) {
          await showMainWindowFromTray();
        } else {
          setAddModalTab('uri');
          setAddModalOpen(true);
        }
        return;
      }

      const modeToUse = forcedMode || settingsRef.current.systemMode;
      if (
        nodeId === activeNodeIdRef.current &&
        (connectionStatusRef.current === 'connected' || connectionStatusRef.current === 'connecting') &&
        (!forcedMode || forcedMode === settingsRef.current.systemMode)
      ) {
        return;
      }

      const reqId = ++connectReqIdRef.current;
      setConnectionError('');
      selectActiveNodeId(nodeId);
      connectionStatusRef.current = 'connecting';
      setConnectionStatus('connecting');
      setSettingsNeedsReconnect(false);

      if (!IN_TAURI) {
        setTimeout(() => {
          if (connectReqIdRef.current !== reqId) return;
          connectionStatusRef.current = 'connected';
          setConnectionStatus('connected');
          setSessionSeconds(1);
        }, 500);
        return;
      }

      try {
        await invokeCmd('connect_server', { id: nodeId, mode: modeToUse });
      } catch (err) {
        if (connectReqIdRef.current !== reqId) return;
        const msg = String(err);
        connectionStatusRef.current = 'disconnected';
        setConnectionStatus('disconnected');
        if (msg.includes('ADMIN_REQUIRED')) {
          if (isTray) {
            setConnectionError('Administrator privileges required for TUN Mode. Switch to Proxy or elevate in main window.');
            await showMainWindowFromTray();
          } else {
            setPendingTunNodeId(nodeId);
            setAdminModalOpen(true);
          }
        } else {
          setConnectionError(msg);
          pushToast(`Connection failed: ${msg}`, 'amber');
        }
      }
    },
    [nodes, isTray, selectActiveNodeId, pushToast]
  );

  const toggleConnection = useCallback(async () => {
    if (connectionStatusRef.current === 'connected' || connectionStatusRef.current === 'connecting') {
      connectReqIdRef.current += 1;
      if (IN_TAURI) {
        try {
          await invokeCmd('disconnect');
        } catch (err) {
          const msg = String(err);
          setConnectionError(msg);
          pushToast(`Disconnect error: ${msg}`, 'amber');
        }
      }
      setConnectionError('');
      connectionStatusRef.current = 'disconnected';
      setConnectionStatus('disconnected');
      setSessionSeconds(0);
      setDownHistory(Array(14).fill(0));
      setUpHistory(Array(14).fill(0));
      setTotalSessionBytes({ down: 0, up: 0 });
      setSettingsNeedsReconnect(false);
    } else if (activeNode) {
      await connectToNode(activeNode.id, settingsRef.current.systemMode);
    } else if (isTray) {
      await showMainWindowFromTray();
    } else {
      setAddModalTab('uri');
      setAddModalOpen(true);
    }
  }, [activeNode, isTray, connectToNode, pushToast]);

  const toggleStarNode = useCallback(
    async (nodeId) => {
      setNodes((prev) => prev.map((n) => (n.id === nodeId ? { ...n, starred: !n.starred } : n)));
      if (IN_TAURI) {
        try {
          await invokeCmd('toggle_star', { id: nodeId });
        } catch (err) {
          pushToast(String(err), 'amber');
        }
      }
    },
    [pushToast]
  );

  const deleteNode = useCallback(
    async (nodeId) => {
      const target = nodes.find((n) => n.id === nodeId);
      const deletingActive = activeNodeIdRef.current === nodeId;
      if (IN_TAURI) {
        try {
          const updated = await invokeCmd('delete_server', { id: nodeId });
          setNodes(updated);
          if (deletingActive) {
            const nextId = updated[0]?.id || null;
            selectActiveNodeId(nextId);
            if (connectionStatusRef.current === 'connected' || connectionStatusRef.current === 'connecting') {
              connectionStatusRef.current = 'disconnected';
              setConnectionStatus('disconnected');
              setSessionSeconds(0);
              setDownHistory(Array(14).fill(0));
              setUpHistory(Array(14).fill(0));
              setTotalSessionBytes({ down: 0, up: 0 });
              setSettingsNeedsReconnect(false);
            }
          }
          pushToast(`Removed ${target?.name || 'node'}`, 'neutral');
          return { ok: true };
        } catch (err) {
          const msg = String(err);
          pushToast(msg, 'amber');
          return { ok: false, error: msg };
        }
      }
      const remaining = nodes.filter((n) => n.id !== nodeId);
      setNodes(remaining);
      if (deletingActive) {
        selectActiveNodeId(remaining[0]?.id || null);
        if (connectionStatusRef.current === 'connected' || connectionStatusRef.current === 'connecting') {
          connectionStatusRef.current = 'disconnected';
          setConnectionStatus('disconnected');
          setSessionSeconds(0);
        }
      }
      return { ok: true };
    },
    [nodes, selectActiveNodeId, pushToast]
  );

  const updateNodeDetails = useCallback(
    async (updated) => {
      const prevNode = nodes.find((n) => n.id === updated.id);
      const sniChanged = prevNode && prevNode.sni !== updated.sni;
      if (IN_TAURI) {
        try {
          const saved = await invokeCmd('update_server', updated);
          setNodes((prev) => prev.map((n) => (n.id === saved.id ? saved : n)));
          if (sniChanged && activeNodeIdRef.current === saved.id && connectionStatusRef.current === 'connected') {
            setSettingsNeedsReconnect(true);
          }
          pushToast(`Updated ${saved.name}`, 'success');
          return { ok: true };
        } catch (err) {
          const msg = String(err);
          pushToast(msg, 'amber');
          return { ok: false, error: msg };
        }
      }
      setNodes((prev) => prev.map((n) => (n.id === updated.id ? { ...n, ...updated } : n)));
      return { ok: true };
    },
    [nodes, pushToast]
  );

  const testAllPings = useCallback(async () => {
    if (testingAllPings || nodes.length === 0) return { ok: true };
    setTestingAllPings(true);
    setFailedPingIds({});
    if (IN_TAURI) {
      try {
        const results = await invokeCmd('ping_all_servers');
        if (Array.isArray(results)) {
          const failedMap = {};
          results.forEach((r) => {
            if (r && (r.pingMs == null || !r.online)) {
              failedMap[r.id] = true;
            }
          });
          setFailedPingIds(failedMap);
        }
        invokeCmd('sync_all_quotas')
          .then((list) => Array.isArray(list) && setNodes(list))
          .catch(() => {});
        pushToast('Latency & 3x-ui quota probe complete', 'success');
        return { ok: true };
      } catch (err) {
        const msg = String(err);
        pushToast(`Ping failed: ${msg}`, 'amber');
        return { ok: false, error: msg };
      } finally {
        setTestingAllPings(false);
      }
    } else {
      setTimeout(() => setTestingAllPings(false), 600);
      return { ok: true };
    }
  }, [testingAllPings, nodes.length, pushToast]);

  const startSpeedTest = useCallback(
    async (testNode) => {
      if (speedTestActive || !testNode) return;
      setSpeedTestError('');
      if (!IN_TAURI) {
        setSpeedTestError('Speed test requires the Windows desktop backend.');
        return;
      }

      setSpeedTestActive(true);
      setSpeedTestProgress(null);
      setSpeedTestPhase('ping');
      setSpeedTestGauge({ speed: 0, fraction: 0.06 });
      setSpeedTestMetrics({ ping: testNode.ping ?? 0, jitter: 0, download: 0, upload: 0 });

      try {
        const entry = await invokeCmd('run_speed_test', { serverId: testNode.id });
        setSpeedTestPhase('complete');
        setSpeedTestGauge({
          speed: entry.download,
          fraction: speedToGaugeFraction(entry.download),
        });
        setSpeedTestMetrics({
          ping: entry.ping,
          jitter: entry.jitter,
          download: entry.download,
          upload: entry.upload,
        });
        setSpeedHistory((prev) => [entry, ...prev].slice(0, 10));
        pushToast(`Speed test complete: ↓ ${entry.download} / ↑ ${entry.upload} Mbps`, 'success');
      } catch (err) {
        const msg = String(err);
        setSpeedTestProgress(null);
        setSpeedTestPhase('ready');
        setSpeedTestGauge({ speed: 0, fraction: 0.06 });
        setSpeedTestError(msg);
        pushToast(`Speed test failed: ${msg}`, 'amber');
      } finally {
        setSpeedTestActive(false);
      }
    },
    [speedTestActive, pushToast]
  );

  const syncAllSubscriptions = useCallback(async () => {
    if (!IN_TAURI) return;
    try {
      const updated = await invokeCmd('update_all_subscriptions');
      setNodes(updated);
      const s = await invokeCmd('get_settings');
      applySettingsObject(s);
      pushToast(`Subscriptions synced (${updated.length} total nodes)`, 'success');
    } catch (err) {
      pushToast(String(err), 'amber');
    }
  }, [applySettingsObject, pushToast]);

  const checkForUpdates = useCallback(async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    setUpdateCheckError('');
    try {
      if (!IN_TAURI) {
        const mockInfo = {
          currentVersion: APP_VERSION,
          latestVersion: APP_VERSION,
          updateAvailable: false,
          releaseUrl: 'https://github.com/Metro-dens/MetroVPN-for-Windows/releases',
          downloadUrl: `https://github.com/Metro-dens/MetroVPN-for-Windows/releases/download/v${APP_VERSION}/Metrovpn_${APP_VERSION}_x64-setup.exe`,
          assetName: `Metrovpn_${APP_VERSION}_x64-setup.exe`,
          title: `Metrovpn v${APP_VERSION}`,
          message: 'You are running the latest version of Metrovpn for Windows.',
          mandatory: false,
        };
        setUpdateInfo(mockInfo);
        pushToast(`You are on the latest version (v${APP_VERSION})`, 'success');
        return;
      }
      const info = await invokeCmd('check_github_update');
      setUpdateInfo(info);
      setUpdateDownloadProgress(null);
      if (info.updateAvailable) {
        setUpdateModalOpen(true);
      }
      pushToast(
        info.updateAvailable
          ? `New version v${info.latestVersion} available!`
          : `You are on the latest version (v${info.currentVersion})`,
        info.updateAvailable ? 'amber' : 'success'
      );
    } catch (err) {
      const msg = String(err);
      setUpdateCheckError(msg);
      pushToast(`Update check failed: ${msg}`, 'amber');
    } finally {
      setCheckingUpdate(false);
    }
  }, [checkingUpdate, pushToast]);

  const downloadAndInstallUpdate = useCallback(async () => {
    if (!updateInfo?.downloadUrl || downloadingUpdate) return;
    if (!IN_TAURI) {
      openExternalUrl(updateInfo.downloadUrl);
      return;
    }
    setUpdateModalOpen(true);
    setDownloadingUpdate(true);
    setUpdateDownloadProgress({
      percent: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      phase: 'downloading',
      error: null,
    });
    try {
      await invokeCmd('download_and_install_update', {
        downloadUrl: updateInfo.downloadUrl,
        assetName: updateInfo.assetName || 'Metrovpn-Update-Setup.exe',
      });
    } catch (err) {
      const errMsg = String(err);
      setDownloadingUpdate(false);
      setUpdateDownloadProgress({
        percent: 0,
        downloadedBytes: 0,
        totalBytes: 0,
        phase: 'error',
        error: errMsg,
      });
      pushToast(`Update install failed: ${errMsg}`, 'amber');
    }
  }, [updateInfo, downloadingUpdate, pushToast]);

  const toggleSystemMode = useCallback(
    async (forcedMode) => {
      const next = forcedMode || (settingsRef.current.systemMode === 'TUN' ? 'PROXY' : 'TUN');
      if (next === 'TUN' && IN_TAURI) {
        try {
          const elevated = await invokeCmd('is_admin');
          if (!elevated) {
            setPendingTunNodeId(null);
            setAdminModalOpen(true);
            return false;
          }
        } catch {
          // fallback to backend ADMIN_REQUIRED check
        }
      }
      const ok = await persistSettingsPatch(
        { systemMode: next },
        { reconnect: connectionStatusRef.current === 'connected' }
      );
      if (ok) {
        pushToast(
          next === 'TUN'
            ? 'TUN Mode selected (Wintun NIC)'
            : 'System Proxy selected (127.0.0.1:10809)',
          'neutral'
        );
      }
      return ok;
    },
    [persistSettingsPatch, pushToast]
  );

  const openAddModal = useCallback((tab = 'uri') => {
    setAddModalTab(tab);
    setAddModalOpen(true);
  }, []);

  const minimizeToTray = useCallback(async () => {
    if (IN_TAURI) {
      await windowHide();
    } else {
      setWindowMinimizedToTray(true);
      setTrayFlyoutOpen(true);
      pushToast('Minimized to Windows System Tray — Tunnel stays active', 'amber');
    }
  }, [pushToast]);

  const restoreFromTray = useCallback(async () => {
    if (IN_TAURI) {
      await showMainWindowFromTray();
    } else {
      setWindowMinimizedToTray(false);
    }
  }, []);

  const clearSpeedHistory = useCallback(async () => {
    setSpeedHistory([]);
    if (IN_TAURI) {
      try {
        await invokeCmd('clear_speed_history');
      } catch {
        // ignore
      }
    }
    pushToast('Cleared recent speed test history', 'neutral');
  }, [pushToast]);

  const toggleWindowsAppBypass = useCallback(
    async (appId) => {
      const nextApps = settingsRef.current.windowsApps.map((a) =>
        a.id === appId ? { ...a, bypassed: !a.bypassed } : a
      );
      await persistSettingsPatch({ windowsApps: nextApps }, { affectsTunnel: false });
    },
    [persistSettingsPatch]
  );

  const scanWindowsApps = useCallback(async () => {
    if (!IN_TAURI) return;
    setScanningApps(true);
    setAppsError('');
    try {
      const scanned = await invokeCmd('scan_windows_apps');
      if (Array.isArray(scanned)) {
        syncWindowsAppsLocal(scanned);
      }
    } catch (err) {
      const msg = String(err);
      setAppsError(msg);
      pushToast(`App scan error: ${msg}`, 'amber');
    } finally {
      setScanningApps(false);
    }
  }, [syncWindowsAppsLocal, pushToast]);

  const setSystemMode = useCallback((mode) => toggleSystemMode(mode), [toggleSystemMode]);

  const resolvedActiveNodeId = activeNode?.id || activeNodeId || null;

  const value = {
    // Spread persisted settings first so live state values (especially activeNodeId) always win
    ...settingsState,
    settings: settingsState,

    isTray,
    activeRoute,
    setActiveRoute,
    railExpanded,
    setRailExpanded,
    windowMinimizedToTray,
    setWindowMinimizedToTray,
    trayFlyoutOpen,
    setTrayFlyoutOpen,
    minimizeToTray,
    restoreFromTray,
    connectionStatus,
    sessionSeconds,
    toggleConnection,
    nodes,
    setNodes,
    activeNode,
    activeNodeId: resolvedActiveNodeId,
    setActiveNodeId,
    selectActiveNodeId,
    connectToNode,
    toggleStarNode,
    deleteNode,
    updateNodeDetails,
    testingAllPings,
    testAllPings,
    failedPingIds,
    setFailedPingIds,
    syncNodeQuota,
    syncAllQuotas,
    syncingQuotaIds,
    connectionError,
    setConnectionError,
    downHistory,
    upHistory,
    totalSessionBytes,
    speedTestActive,
    setSpeedTestActive,
    speedTestProgress,
    setSpeedTestProgress,
    speedTestPhase,
    speedTestError,
    setSpeedTestError,
    speedTestGauge,
    speedTestMetrics,
    startSpeedTest,
    speedHistory,
    setSpeedHistory,
    clearSpeedHistory,
    localLanIp,
    setLocalLanIp,
    settingsNeedsReconnect,
    applySettingsAndReconnect,
    resetSettingsToDefault,
    syncAllSubscriptions,
    checkForUpdates,
    checkingUpdate,
    updateCheckError,
    setUpdateCheckError,
    updateInfo,
    updateModalOpen,
    setUpdateModalOpen,
    downloadingUpdate,
    updateDownloadProgress,
    downloadAndInstallUpdate,
    persistSettingsPatch,
    applySettingsObject,

    socksPort: 10808,
    httpPort: 10809,
    systemMode: settingsState.systemMode,
    setSystemMode,
    toggleSystemMode,
    setTunnelProfile: (v) => persistSettingsPatch({ tunnelProfile: v }),
    setLanProxySharing: (v) => persistSettingsPatch({ lanProxySharing: v }),
    setSplitTunneling: (v) => persistSettingsPatch({ splitTunneling: v }, { affectsTunnel: false }),
    setWindowsApps: (apps) => persistSettingsPatch({ windowsApps: apps }, { affectsTunnel: false }),
    syncWindowsAppsLocal,
    toggleWindowsAppBypass,
    scanWindowsApps,
    scanningApps,
    appsError,
    setAppsError,
    setBypassLan: (v) => persistSettingsPatch({ bypassLan: v }),
    setDnsResolver: (v) => persistSettingsPatch({ dnsResolver: v }),
    setCustomDohUrl: (v) => persistSettingsPatch({ customDohUrl: v }),
    setMtu: (v) => persistSettingsPatch({ mtu: v }),
    setCertPinning: (v) => persistSettingsPatch({ certPinning: v }),
    setStartWithWindows: (v) => persistSettingsPatch({ startWithWindows: v }, { affectsTunnel: false }),
    setAutoCheckUpdates: (v) => persistSettingsPatch({ autoCheckUpdates: v }, { affectsTunnel: false }),

    addModalOpen,
    setAddModalOpen,
    addModalTab,
    setAddModalTab,
    openAddModal,
    qrModalOpen,
    setQrModalOpen,
    settingsTab,
    setSettingsTab,
    onboardingOpen,
    setOnboardingOpen,
    completeOnboarding,
    appsModalOpen,
    setAppsModalOpen,
    logsDrawerOpen,
    setLogsDrawerOpen,
    adminModalOpen,
    setAdminModalOpen,
    pendingTunNodeId,
    setPendingTunNodeId,
    logs,
    clearLogs,
    logsStreaming,
    setLogsStreaming,
    appendLog,
    shareNodeModal,
    setShareNodeModal,
    editNodeModal,
    setEditNodeModal,
    licensesModalOpen,
    setLicensesModalOpen,
    toasts,
    pushToast,
  };

  return <MetroContext.Provider value={value}>{children}</MetroContext.Provider>;
}

// ============================================================================
// CUSTOM GEOMETRIC WHITE WOLF EMBLEM SVG
// ============================================================================
function WolfEmblem({ className = 'w-5 h-5' }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M6.2 4.4L11.7 10.6H20.3L25.8 4.4L27.1 13.8L23.7 19.1L16 27.8L8.3 19.1L4.9 13.8L6.2 4.4Z"
        fill="#F4ECEC"
      />
      <path d="M8.3 7.8L10.7 11.4L7.2 13.3L8.3 7.8Z" fill="#141112" />
      <path d="M23.7 7.8L21.3 11.4L24.8 13.3L23.7 7.8Z" fill="#141112" />
      <path d="M10.3 15.2L14.2 16.8L11.2 17.9L10.3 15.2Z" fill="#9B0A12" />
      <path d="M21.7 15.2L17.8 16.8L20.8 17.9L21.7 15.2Z" fill="#9B0A12" />
      <path d="M16 14.2L18.3 21.8L16 24.4L13.7 21.8L16 14.2Z" fill="#141112" fillOpacity="0.18" />
      <path d="M14.3 21.8H17.7L16 24.3L14.3 21.8Z" fill="#141112" />
    </svg>
  );
}

// ============================================================================
// MATERIAL 3 EXPRESSIVE SWITCH
// ============================================================================
function M3ExpressiveSwitch({ checked, onChange, ariaLabel }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className="relative inline-flex items-center w-[50px] h-[28px] rounded-full transition-colors duration-200 cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5449]/60"
      style={{
        backgroundColor: checked ? COLORS.coral : '#2E2627',
        border: checked ? '1px solid #FF7970' : '1px solid #453A3B',
      }}
    >
      <motion.span
        layout
        transition={SPRING}
        className="flex items-center justify-center rounded-full shadow-sm"
        style={{
          width: checked ? 22 : 16,
          height: checked ? 22 : 16,
          backgroundColor: checked ? '#FFF5F5' : '#968788',
          marginLeft: checked ? 24 : 5,
        }}
      >
        {checked && <Check className="w-3 h-3" strokeWidth={3.2} style={{ color: COLORS.crimson }} />}
      </motion.span>
    </button>
  );
}

// ============================================================================
// HERO 12-LOBE SCALLOPED CONNECT BUTTON
// ============================================================================
function ScallopedConnectButton({ size = 220, status, onClick }) {
  const isConnected = status === 'connected';
  const isConnecting = status === 'connecting';
  const isActive = isConnected || isConnecting;

  const innerScallop = useMemo(() => generateScallopedPath(110, 110, 74, 5.4, 12, 144), []);
  const innerCircle = useMemo(() => generateScallopedPath(110, 110, 74, 0, 12, 144), []);
  const outerWavyRing = useMemo(() => generateScallopedPath(110, 110, 96, 4.0, 14, 168), []);

  const iconSize = size >= 180 ? 'w-14 h-14' : 'w-7 h-7';

  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileTap={{ scale: 0.96 }}
      transition={SPRING}
      aria-label={isConnected ? 'Disconnect VPN' : 'Connect VPN'}
      className="relative flex items-center justify-center cursor-pointer select-none focus:outline-none group"
      style={{ width: size, height: size }}
    >
      {/* Static idle outer track circle */}
      <svg viewBox="0 0 220 220" className="absolute inset-0 w-full h-full pointer-events-none">
        <circle
          cx="110"
          cy="110"
          r="94"
          fill="none"
          stroke="#3B2E2F"
          strokeWidth="2"
          strokeOpacity={isActive ? 0 : 0.65}
          style={{ transition: 'stroke-opacity 220ms ease' }}
        />
      </svg>

      {/* Fixed-position outer wavy ring rotating strictly around its own 50% 50% center */}
      <motion.svg
        viewBox="0 0 220 220"
        className="absolute inset-0 w-full h-full pointer-events-none"
        style={{ transformOrigin: '50% 50%' }}
        animate={{
          rotate: isActive ? 360 : 0,
          opacity: isActive ? 1 : 0,
        }}
        transition={{
          rotate: isActive
            ? {
                repeat: Infinity,
                duration: isConnecting ? 6 : 18,
                ease: 'linear',
              }
            : { duration: 0.25 },
          opacity: { duration: 0.22 },
        }}
      >
        <path
          d={outerWavyRing}
          fill="none"
          stroke={isConnected ? COLORS.coral : COLORS.amber}
          strokeOpacity={0.95}
          strokeWidth={3.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </motion.svg>

      {/* Fixed-position inner scalloped shield button */}
      <svg viewBox="0 0 220 220" className="relative w-full h-full pointer-events-none">
        <path
          d={isActive ? innerScallop : innerCircle}
          fill={isConnected ? COLORS.crimson : isConnecting ? '#6E1419' : '#261F20'}
          stroke={isConnected ? '#BA1D25' : isConnecting ? COLORS.amber : '#4A3637'}
          strokeWidth={1.8}
          style={{ transition: 'fill 220ms ease, stroke 220ms ease' }}
        />
      </svg>

      <motion.div
        className="absolute inset-0 flex items-center justify-center pointer-events-none"
        animate={isConnecting ? { opacity: [0.65, 1, 0.65] } : { opacity: 1 }}
        transition={isConnecting ? { repeat: Infinity, duration: 1.1 } : {}}
      >
        {isConnected ? (
          <ShieldCheck className={iconSize} strokeWidth={1.85} style={{ color: '#F8E3E3' }} />
        ) : isConnecting ? (
          <Shield className={iconSize} strokeWidth={1.85} style={{ color: COLORS.amber }} />
        ) : (
          <Power
            className={size >= 180 ? 'w-12 h-12' : size >= 130 ? 'w-9 h-9' : 'w-6 h-6'}
            strokeWidth={1.9}
            style={{ color: COLORS.coral }}
          />
        )}
      </motion.div>
    </motion.button>
  );
}

// ============================================================================
// CUSTOM 42px WINDOWS 11 FRAMELESS TITLEBAR (Compact NetMod-Inspired)
// ============================================================================
function Titlebar() {
  const {
    openAddModal,
    setQrModalOpen,
    setOnboardingOpen,
    minimizeToTray,
    closeToTray,
  } = useMetro();

  const handleCloseClick = async () => {
    if (closeToTray) {
      await minimizeToTray();
    } else if (IN_TAURI) {
      try {
        await invokeCmd('quit_app');
      } catch {
        await minimizeToTray();
      }
    } else {
      await minimizeToTray();
    }
  };

  return (
    <header
      className="h-[42px] w-full flex items-center justify-between pl-3 pr-2 select-none shrink-0 border-b relative z-30"
      style={{
        backgroundColor: 'rgba(20, 15, 16, 0.72)',
        backdropFilter: 'blur(20px) saturate(150%)',
        WebkitBackdropFilter: 'blur(20px) saturate(150%)',
        borderColor: 'rgba(255, 224, 222, 0.09)',
        boxShadow: 'inset 0 -1px 0 rgba(255, 255, 255, 0.03)',
      }}
    >
      <div data-tauri-drag-region="" className="flex-1 flex items-center gap-2 min-w-0 h-full">
        <div
          className="w-6 h-6 rounded-[8px] flex items-center justify-center shrink-0 pointer-events-none overflow-hidden"
          style={{
            backgroundColor: 'rgba(42, 26, 28, 0.75)',
            border: '1px solid rgba(255, 140, 130, 0.25)',
          }}
        >
          <img src={metrovpnApkIcon} alt="Metrovpn" className="w-4 h-4 object-contain" />
        </div>
        <img
          src={metrovpnWordmark}
          alt="Metrovpn"
          className="h-[18px] w-auto object-contain pointer-events-none select-none"
        />
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium pointer-events-none shrink-0"
          style={{
            ...GLASS_CARD,
            color: COLORS.textMuted,
          }}
        >
          <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: COLORS.coral }} />
          v{APP_VERSION}
        </span>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => openAddModal('uri')}
          title="Paste VLESS / VMess Config"
          className="h-[28px] px-2.5 rounded-full flex items-center gap-1 text-[11.5px] font-semibold cursor-pointer transition-colors duration-150 metro-btn-taupe"
          style={{
            backgroundColor: COLORS.taupe,
            color: COLORS.textPrimary,
            border: '1px solid rgba(255, 200, 196, 0.20)',
            boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.12)',
          }}
        >
          <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
          <span>Add</span>
        </button>

        <button
          type="button"
          onClick={() => setQrModalOpen(true)}
          title="Scan QR (Snip Screen or Camera)"
          className="w-[28px] h-[28px] rounded-full flex items-center justify-center cursor-pointer transition-colors duration-150 metro-btn-surface"
          style={{
            ...GLASS_CARD,
            color: COLORS.textPrimary,
          }}
        >
          <QrCode className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setOnboardingOpen(true)}
          title="Step-by-Step Setup Guide"
          className="w-[28px] h-[28px] rounded-full flex items-center justify-center cursor-pointer transition-colors duration-150 metro-btn-surface"
          style={{
            ...GLASS_CARD,
            color: COLORS.amber,
          }}
        >
          <HelpCircle className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 mx-0.5" style={{ backgroundColor: 'rgba(255, 220, 218, 0.12)' }} />

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            title="Minimize"
            aria-label="Minimize"
            onClick={() => windowMinimize()}
            className="w-7 h-7 rounded-[7px] flex items-center justify-center cursor-pointer transition-colors duration-150 text-[#B2A1A2] hover:bg-[#2A2022] hover:text-[#F4ECEC]"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title={closeToTray ? 'Hide to System Tray' : 'Quit Metrovpn'}
            aria-label={closeToTray ? 'Hide to System Tray' : 'Quit Metrovpn'}
            onClick={handleCloseClick}
            className="w-7 h-7 rounded-[7px] flex items-center justify-center cursor-pointer transition-colors duration-150 text-[#B2A1A2] hover:bg-[#9B0A12] hover:text-[#F4ECEC]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}

// ============================================================================
// LEFT FLOATING VERTICAL PILL RAIL
// ============================================================================
const NAV_ROUTES = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'servers', label: 'Servers', icon: Globe },
  { id: 'speed', label: 'Speed', icon: Gauge },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function NavigationRail() {
  const {
    activeRoute,
    setActiveRoute,
    connectionStatus,
    systemMode,
    toggleSystemMode,
  } = useMetro();

  const statusColor =
    connectionStatus === 'connected'
      ? COLORS.mint
      : connectionStatus === 'connecting'
      ? COLORS.amber
      : '#7B6D6E';

  const statusLabel =
    connectionStatus === 'connected'
      ? 'Protected'
      : connectionStatus === 'connecting'
      ? 'Connecting'
      : 'Offline';

  return (
    <aside
      className="w-[62px] h-full rounded-[22px] flex flex-col justify-between py-2.5 px-2 shrink-0 relative z-20 select-none"
      style={GLASS_CARD}
    >
      <nav className="flex flex-col gap-1.5" aria-label="Main navigation">
        {NAV_ROUTES.map((item) => {
          const Icon = item.icon;
          const active = activeRoute === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-active={active ? 'true' : 'false'}
              onClick={() => setActiveRoute(item.id)}
              title={item.label}
              aria-label={item.label}
              className="relative w-full py-2 rounded-[14px] flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors duration-150 metro-nav-btn"
              style={{
                backgroundColor: active ? COLORS.crimson : 'transparent',
                color: active ? COLORS.textPrimary : COLORS.textMuted,
                border: `1px solid ${active ? 'rgba(255, 130, 120, 0.45)' : 'transparent'}`,
                boxShadow: active ? '0 6px 18px -6px rgba(255, 84, 73, 0.55)' : 'none',
              }}
            >
              <Icon className="w-[17px] h-[17px] shrink-0" strokeWidth={active ? 2.25 : 1.9} />
              <span className="text-[9.5px] font-semibold tracking-tight leading-none">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      <div className="flex flex-col gap-2 pt-2 border-t" style={{ borderColor: 'rgba(255, 224, 222, 0.08)' }}>
        <div
          className="flex flex-col items-center justify-center rounded-[12px] py-1.5 gap-1"
          style={GLASS_INSET}
          title={`Tunnel Status: ${statusLabel}`}
        >
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            {connectionStatus !== 'disconnected' && (
              <span
                className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-55"
                style={{ backgroundColor: statusColor }}
              />
            )}
            <span className="relative inline-flex rounded-full h-2.5 w-2.5" style={{ backgroundColor: statusColor }} />
          </span>
          <span className="text-[8.5px] font-semibold uppercase tracking-wider" style={{ color: COLORS.textMuted }}>
            {connectionStatus === 'connected' ? 'ON' : connectionStatus === 'connecting' ? '...' : 'OFF'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => toggleSystemMode()}
          title={
            systemMode === 'TUN'
              ? 'TUN Mode Active (All PC apps & games • Default Admin) — Click to switch to System Proxy'
              : 'System Proxy Mode Active (Browsers & chat apps) — Click to switch to TUN Mode'
          }
          className="w-full rounded-[14px] py-2 flex flex-col items-center justify-center gap-0.5 cursor-pointer metro-card-hover"
          style={
            systemMode === 'TUN'
              ? GLASS_ACTIVE
              : {
                  ...GLASS_INSET,
                  border: `1px solid ${COLORS.surfaceBorder}`,
                }
          }
        >
          <Layers className="w-3.5 h-3.5 shrink-0" style={{ color: systemMode === 'TUN' ? COLORS.coral : COLORS.amber }} />
          <span
            className="font-mono text-[9.5px] font-semibold tracking-wider"
            style={{ color: systemMode === 'TUN' ? COLORS.textPrimary : COLORS.amber }}
          >
            {systemMode === 'TUN' ? 'TUN' : 'PRX'}
          </span>
        </button>
      </div>
    </aside>
  );
}

// ============================================================================
// SCREEN 1: HOME DASHBOARD (Compact NetMod-Inspired 520x620 Layout)
// ============================================================================
function HomeScreen() {
  const {
    connectionStatus,
    sessionSeconds,
    toggleConnection,
    activeNode,
    downHistory,
    upHistory,
    tunnelProfile,
    systemMode,
    lanProxySharing,
    localLanIp,
    socksPort,
    setActiveRoute,
    openAddModal,
    setQrModalOpen,
    setOnboardingOpen,
    setLogsDrawerOpen,
    connectionError,
    setConnectionError,
    pushToast,
  } = useMetro();

  const [copiedProxy, setCopiedProxy] = useState(false);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const isConnected = connectionStatus === 'connected';
  const isConnecting = connectionStatus === 'connecting';

  const smoothDownSeries = useSmoothedSeries(downHistory, 300);
  const smoothUpSeries = useSmoothedSeries(upHistory, 300);
  const downNow = formatThroughput(downHistory[downHistory.length - 1] || 0);
  const upNow = formatThroughput(upHistory[upHistory.length - 1] || 0);

  const downGeo = useMemo(() => buildSparklineGeometry(smoothDownSeries, 180, 28, 6, 7), [smoothDownSeries]);
  const upGeo = useMemo(() => buildSparklineGeometry(smoothUpSeries, 180, 28, 6, 7), [smoothUpSeries]);

  const proxyHost = lanProxySharing ? localLanIp : '127.0.0.1';
  const proxyAddr = `${proxyHost}:${socksPort || 10808}`;

  const handleCopyLocalProxy = async () => {
    const ok = await copyClipboard(proxyAddr);
    if (ok) {
      setCopiedProxy(true);
      pushToast(`Copied local SOCKS5 proxy ${proxyAddr}`, 'success');
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedProxy(false), 1800);
    } else {
      setConnectionError('Could not copy proxy address to clipboard.');
    }
  };

  return (
    <motion.div
      key="screen-home"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.14 }}
      className="flex flex-col gap-2.5 pb-1"
    >
      {/* Hero Orb Glass Card */}
      <div
        className="rounded-[22px] px-4 py-3.5 flex flex-col items-center justify-center relative overflow-hidden"
        style={GLASS_CARD}
      >
        <div
          className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11.5px] font-semibold"
          style={{
            ...GLASS_INSET,
            color: COLORS.textPrimary,
          }}
        >
          <span className="relative flex h-2 w-2">
            {connectionStatus !== 'disconnected' && (
              <span
                className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-60"
                style={{ backgroundColor: isConnected ? COLORS.mint : COLORS.amber }}
              />
            )}
            <span
              className="relative inline-flex rounded-full h-2 w-2"
              style={{
                backgroundColor: isConnected ? COLORS.mint : isConnecting ? COLORS.amber : '#7B6D6E',
              }}
            />
          </span>
          <span>
            {isConnected
              ? `Protected • ${activeNode?.protocol || 'Encrypted'}`
              : isConnecting
              ? 'Connecting...'
              : activeNode
              ? 'Disconnected'
              : 'Ready • Add Config'}
          </span>
        </div>

        <div
          className="mt-2 mb-2.5 font-mono tabular-nums text-[32px] font-bold tracking-[-0.03em] leading-none"
          style={{ color: isConnected ? COLORS.textPrimary : '#6E6162' }}
        >
          {isConnected ? formatTimer(sessionSeconds) : '00:00:00'}
        </div>

        <ScallopedConnectButton size={146} status={connectionStatus} onClick={toggleConnection} />

        <p
          className="mt-2.5 text-[11.5px] font-medium text-center"
          style={{ color: isConnected ? '#CBBBBC' : COLORS.textMuted }}
        >
          {isConnected
            ? 'Encrypted tunnel active • Click orb to disconnect'
            : isConnecting
            ? `Performing Xray ${tunnelProfile} handshake...`
            : activeNode
            ? 'Click orb to connect'
            : 'No server yet • Paste link or scan QR to start'}
        </p>

        {connectionError && (
          <div
            className="mt-2 w-full rounded-[12px] px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]"
            style={{ backgroundColor: 'rgba(84, 24, 29, 0.72)', border: '1px solid rgba(255, 84, 73, 0.45)', color: '#FFD4D0' }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" style={{ color: COLORS.coral }} />
              <span className="truncate" title={connectionError}>{connectionError}</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setLogsDrawerOpen(true)}
                className="px-2 h-5 rounded-full text-[10px] font-semibold cursor-pointer hover:bg-black/35"
                style={{ backgroundColor: 'rgba(0,0,0,0.28)', color: '#FFE2DF', border: '1px solid rgba(255,180,171,0.28)' }}
              >
                Logs
              </button>
              <button
                type="button"
                onClick={() => setConnectionError('')}
                aria-label="Dismiss error"
                className="w-5 h-5 rounded-full flex items-center justify-center cursor-pointer hover:bg-black/25"
                style={{ color: COLORS.textMuted }}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {!activeNode && (
          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
            <button
              type="button"
              onClick={() => openAddModal('uri')}
              className="h-[28px] px-3 rounded-full text-[11px] font-semibold cursor-pointer transition-colors duration-150 metro-btn-taupe"
              style={{ backgroundColor: COLORS.taupe, color: COLORS.textPrimary, border: '1px solid rgba(255,200,196,0.2)' }}
            >
              + Add Config
            </button>
            <button
              type="button"
              onClick={() => setQrModalOpen(true)}
              className="h-[28px] px-3 rounded-full text-[11px] font-semibold cursor-pointer transition-colors duration-150 metro-btn-surface"
              style={{ ...GLASS_INSET, color: COLORS.textPrimary }}
            >
              Scan QR
            </button>
            <button
              type="button"
              onClick={() => setOnboardingOpen(true)}
              className="h-[28px] px-3 rounded-full text-[11px] font-semibold cursor-pointer transition-colors duration-150 metro-btn-surface"
              style={{ ...GLASS_INSET, color: COLORS.amber }}
            >
              Setup Guide
            </button>
          </div>
        )}
      </div>

      {/* Live Neon Speed Pair */}
      <div className="grid grid-cols-2 gap-2.5">
        <div
          className="rounded-[18px] pt-3 px-3.5 pb-0 flex flex-col justify-between overflow-hidden"
          style={{
            ...GLASS_CARD,
            minHeight: 90,
          }}
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold" style={{ color: COLORS.textMuted }}>
                Download
              </span>
              <span
                className="w-6 h-6 rounded-full flex items-center justify-center"
                style={{ backgroundColor: 'rgba(84, 24, 29, 0.72)', border: '1px solid rgba(255, 91, 82, 0.45)', color: COLORS.neonDown }}
              >
                <ArrowDown className="w-3.5 h-3.5" strokeWidth={2.4} />
              </span>
            </div>
            <div className="mt-1 flex items-baseline gap-1">
              <span
                className="font-mono tabular-nums text-[20px] font-bold tracking-tight leading-none"
                style={{ color: COLORS.textPrimary }}
              >
                {downNow.value}
              </span>
              <span className="font-mono text-[11px] font-medium" style={{ color: COLORS.neonDown }}>
                {downNow.unit}
              </span>
            </div>
          </div>

          <div className="h-[28px] mt-1 -mx-3.5" style={{ width: 'calc(100% + 1.75rem)' }}>
            <svg viewBox="0 0 180 28" preserveAspectRatio="none" className="w-full h-full block overflow-visible">
              <defs>
                <linearGradient id="homeDownSpark" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={COLORS.neonDown} stopOpacity="0.34" />
                  <stop offset="100%" stopColor={COLORS.neonDown} stopOpacity="0" />
                </linearGradient>
                <filter id="neonDownGlow" x="-20%" y="-40%" width="140%" height="180%">
                  <feGaussianBlur stdDeviation="2.1" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>
              {downGeo.linePath && (
                <>
                  <path d={downGeo.areaPath} fill="url(#homeDownSpark)" />
                  <path
                    d={downGeo.linePath}
                    fill="none"
                    stroke={COLORS.neonDown}
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    filter="url(#neonDownGlow)"
                  />
                  {downGeo.endPt && (
                    <g filter="url(#neonDownGlow)">
                      <circle cx={downGeo.endPt.x} cy={downGeo.endPt.y} r="4.6" fill={COLORS.neonDown} fillOpacity="0.34" />
                      <circle cx={downGeo.endPt.x} cy={downGeo.endPt.y} r="2.7" fill={COLORS.neonDown} />
                      <circle cx={downGeo.endPt.x} cy={downGeo.endPt.y} r="1.2" fill="#FFF2F1" />
                    </g>
                  )}
                </>
              )}
            </svg>
          </div>
        </div>

        <div
          className="rounded-[18px] pt-3 px-3.5 pb-0 flex flex-col justify-between overflow-hidden"
          style={{
            ...GLASS_CARD,
            minHeight: 90,
          }}
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold" style={{ color: COLORS.textMuted }}>
                Upload
              </span>
              <span
                className="w-6 h-6 rounded-full flex items-center justify-center"
                style={{ backgroundColor: 'rgba(72, 54, 24, 0.72)', border: '1px solid rgba(255, 201, 102, 0.42)', color: COLORS.neonUp }}
              >
                <ArrowUp className="w-3.5 h-3.5" strokeWidth={2.4} />
              </span>
            </div>
            <div className="mt-1 flex items-baseline gap-1">
              <span
                className="font-mono tabular-nums text-[20px] font-bold tracking-tight leading-none"
                style={{ color: COLORS.textPrimary }}
              >
                {upNow.value}
              </span>
              <span className="font-mono text-[11px] font-medium" style={{ color: COLORS.neonUp }}>
                {upNow.unit}
              </span>
            </div>
          </div>

          <div className="h-[28px] mt-1 -mx-3.5" style={{ width: 'calc(100% + 1.75rem)' }}>
            <svg viewBox="0 0 180 28" preserveAspectRatio="none" className="w-full h-full block overflow-visible">
              <defs>
                <linearGradient id="homeUpSpark" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={COLORS.neonUp} stopOpacity="0.32" />
                  <stop offset="100%" stopColor={COLORS.neonUp} stopOpacity="0" />
                </linearGradient>
                <filter id="neonUpGlow" x="-20%" y="-40%" width="140%" height="180%">
                  <feGaussianBlur stdDeviation="2.1" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>
              {upGeo.linePath && (
                <>
                  <path d={upGeo.areaPath} fill="url(#homeUpSpark)" />
                  <path
                    d={upGeo.linePath}
                    fill="none"
                    stroke={COLORS.neonUp}
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    filter="url(#neonUpGlow)"
                  />
                  {upGeo.endPt && (
                    <g filter="url(#neonUpGlow)">
                      <circle cx={upGeo.endPt.x} cy={upGeo.endPt.y} r="4.6" fill={COLORS.neonUp} fillOpacity="0.34" />
                      <circle cx={upGeo.endPt.x} cy={upGeo.endPt.y} r="2.7" fill={COLORS.neonUp} />
                      <circle cx={upGeo.endPt.x} cy={upGeo.endPt.y} r="1.2" fill="#FFFBF0" />
                    </g>
                  )}
                </>
              )}
            </svg>
          </div>
        </div>
      </div>

      {/* Active Server Glass Card */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => (activeNode ? setActiveRoute('servers') : openAddModal('uri'))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            if (e.key === ' ') e.preventDefault();
            activeNode ? setActiveRoute('servers') : openAddModal('uri');
          }
        }}
        className="rounded-[18px] p-3.5 cursor-pointer flex flex-col gap-2 metro-card-hover"
        style={GLASS_ACTIVE}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <IspBadge node={activeNode} size={36} isActive={Boolean(activeNode)} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="font-jakarta font-bold text-[13.5px] leading-tight truncate" style={{ color: COLORS.textPrimary }}>
                  {activeNode?.name || 'No Exit Server Selected'}
                </h2>
                {activeNode?.vcn && (
                  <span
                    className="px-1.5 py-0.5 rounded-[5px] font-mono text-[9.5px] font-bold shrink-0"
                    style={{ backgroundColor: COLORS.amberBg, color: COLORS.amber }}
                  >
                    VCN
                  </span>
                )}
              </div>
              <p className="text-[11px] mt-0.5 truncate" style={{ color: '#CEB4B3' }}>
                {activeNode
                  ? `${activeNode.protocol} • Quota: ${formatUsageData(activeNode.quotaUsedGB || 0)}${
                      activeNode.quotaTotalGB > 0
                        ? ` / ${activeNode.quotaTotalGB.toFixed(1)} GB`
                        : activeNode.quotaUpdatedAtMs > 0
                        ? ' / Unlimited'
                        : ''
                    }`
                  : 'Click to paste VLESS / VMess URI'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className="px-2 py-0.5 rounded-full font-mono tabular-nums text-[11px] font-semibold"
              style={{ backgroundColor: COLORS.amberBg, color: COLORS.amber }}
            >
              {activeNode?.ping != null ? `${activeNode.ping}ms` : activeNode ? 'Ping' : 'Setup'}
            </span>
            <ChevronRight className="w-4 h-4" style={{ color: COLORS.textMuted }} />
          </div>
        </div>
      </div>

      {/* Compact Tunneling Mode & Local Proxy Footer */}
      <div
        className="rounded-[16px] px-3.5 py-2.5 flex items-center justify-between gap-2"
        style={GLASS_CARD}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="min-w-0">
            <span className="text-[9.5px] uppercase tracking-wider block" style={{ color: COLORS.textMuted }}>
              Profile
            </span>
            <span className="font-jakarta font-semibold text-[12px] truncate block" style={{ color: COLORS.textPrimary }}>
              {tunnelProfile}
            </span>
          </div>
          <div className="w-px h-6 shrink-0" style={{ backgroundColor: 'rgba(255, 224, 222, 0.10)' }} />
          <div>
            <span className="text-[9.5px] uppercase tracking-wider block" style={{ color: COLORS.textMuted }}>
              Mode
            </span>
            <span
              className="inline-flex items-center gap-1 font-jakarta font-semibold text-[12px]"
              style={{ color: isConnected ? COLORS.mint : COLORS.textMuted }}
            >
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: isConnected ? COLORS.mint : COLORS.textMuted }}
              />
              {systemMode === 'TUN' ? 'TUN' : 'Proxy'}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleCopyLocalProxy}
          title={`Copy ${proxyAddr}`}
          className="h-[30px] px-3 rounded-full text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors duration-150 metro-btn-taupe shrink-0"
          style={{ backgroundColor: COLORS.taupe, color: COLORS.textPrimary, border: '1px solid #634947' }}
        >
          {copiedProxy ? <Check className="w-3.5 h-3.5" style={{ color: COLORS.mint }} /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copiedProxy ? 'Copied!' : ':10808 / :10809'}</span>
        </button>
      </div>
    </motion.div>
  );
}

// ============================================================================
// SMOOTH DATA USAGE / QUOTA PROGRESS BAR (No Crazy Zigzag!)
// ============================================================================
function WavyQuotaBar({ usedGB, totalGB, isConnectedCard, hasQuotaSynced = false }) {
  const [hovered, setHovered] = useState(false);
  const hasLimit = totalGB > 0;
  const pct = hasLimit
    ? Math.max(usedGB > 0 ? 3 : 0, Math.min(100, (usedGB / totalGB) * 100))
    : usedGB > 0
    ? 25
    : 0;
  const remainingGB = hasLimit ? Math.max(0, totalGB - usedGB) : 0;

  return (
    <div
      className="relative pt-1.5 pb-0.5 cursor-help"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="w-full h-[5px] rounded-full overflow-hidden"
        style={{ backgroundColor: isConnectedCard ? '#563D3B' : '#2E2627' }}
      >
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{
            width: `${pct}%`,
            backgroundColor: hasLimit && pct > 85 ? COLORS.amber : COLORS.coral,
          }}
        />
      </div>

      {hovered && (
        <div
          className="absolute -top-8 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-[8px] font-mono tabular-nums text-[10.5px] font-medium whitespace-nowrap z-30 shadow-xl pointer-events-none"
          style={{ backgroundColor: '#231C1D', border: '1px solid #493839', color: COLORS.textPrimary }}
        >
          <span style={{ color: COLORS.coral }}>{formatUsageData(usedGB)}</span> used
          {hasLimit ? (
            <>
              {' '}• <span style={{ color: COLORS.mint }}>{remainingGB.toFixed(1)} GB</span> left
            </>
          ) : hasQuotaSynced ? (
            ' • 3x-ui Unlimited Plan'
          ) : (
            ' • Not synced yet'
          )}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// SCREEN 2: SERVERS & TUNNEL NODES
// ============================================================================
function ServersScreen() {
  const {
    nodes,
    activeNode,
    activeNodeId,
    connectionStatus,
    connectToNode,
    toggleStarNode,
    deleteNode,
    testingAllPings,
    testAllPings,
    failedPingIds,
    setFailedPingIds,
    syncNodeQuota,
    syncAllQuotas,
    syncingQuotaIds,
    setShareNodeModal,
    setEditNodeModal,
    pushToast,
    openAddModal,
  } = useMetro();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState('all');
  const [openMenuId, setOpenMenuId] = useState(null);
  const [pingingIds, setPingingIds] = useState({});
  const [copiedNodeId, setCopiedNodeId] = useState(null);
  const [serverActionError, setServerActionError] = useState('');
  const searchInputRef = useRef(null);
  const pingingIdsRef = useRef({});
  const copyTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (nodes.length > 0) {
      syncAllQuotas(false);
    }
  }, [syncAllQuotas, nodes.length]);

  useEffect(() => {
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  useEffect(() => {
    const closeMenu = () => setOpenMenuId(null);
    if (openMenuId) {
      window.addEventListener('click', closeMenu);
      return () => window.removeEventListener('click', closeMenu);
    }
  }, [openMenuId]);

  const filterChips = useMemo(
    () => [
      { id: 'all', label: 'All' },
      { id: 'starred', label: 'Starred' },
      { id: 'lowping', label: 'Low Ping' },
      { id: 'tlsvcn', label: 'TLS+VCN' },
      { id: 'isp:SLT', label: 'SLT', brand: ISP_BRANDS.SLT },
      { id: 'isp:Dialog', label: 'Dialog', brand: ISP_BRANDS.Dialog },
      { id: 'isp:Hutch', label: 'Hutch', brand: ISP_BRANDS.Hutch },
      { id: 'isp:Airtel', label: 'Airtel', brand: ISP_BRANDS.Airtel },
      { id: 'isp:Mobitel', label: 'Mobitel', brand: ISP_BRANDS.Mobitel },
    ],
    []
  );

  const filteredNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = nodes.filter((node) => {
      const ispBrand = detectIspBrand(node);
      const matchesQuery =
        !q ||
        node.name.toLowerCase().includes(q) ||
        node.isp.toLowerCase().includes(q) ||
        (ispBrand && ispBrand.displayName.toLowerCase().includes(q)) ||
        node.sni.toLowerCase().includes(q) ||
        node.protocol.toLowerCase().includes(q) ||
        node.region.toLowerCase().includes(q);
      if (!matchesQuery) return false;

      if (selectedFilter === 'starred') return node.starred;
      if (selectedFilter === 'lowping') return node.online && node.ping != null;
      if (selectedFilter === 'tlsvcn') return node.vcn;
      if (selectedFilter.startsWith('isp:')) {
        return ispBrand?.id === selectedFilter.slice(4);
      }
      return true;
    });

    if (selectedFilter === 'lowping') {
      return [...list].sort((a, b) => (a.ping ?? 9999) - (b.ping ?? 9999));
    }
    return list;
  }, [nodes, searchQuery, selectedFilter]);

  const onlineCount = nodes.filter((n) => n.online).length;

  const handleTestAllPings = async () => {
    setServerActionError('');
    const res = await testAllPings();
    if (res && !res.ok && res.error) {
      setServerActionError(`Ping failed: ${res.error}`);
    }
  };

  const handleSinglePing = async (e, nodeId) => {
    e.stopPropagation();
    if (!IN_TAURI || testingAllPings || pingingIdsRef.current[nodeId]) return;
    setServerActionError('');
    pingingIdsRef.current[nodeId] = true;
    setPingingIds((prev) => ({ ...prev, [nodeId]: true }));
    setFailedPingIds((prev) => {
      if (!prev[nodeId]) return prev;
      const next = { ...prev };
      delete next[nodeId];
      return next;
    });
    try {
      const res = await invokeCmd('ping_server', { id: nodeId });
      if (!res?.online || res?.pingMs == null) {
        setFailedPingIds((prev) => ({ ...prev, [nodeId]: true }));
      }
    } catch (err) {
      const msg = String(err);
      setFailedPingIds((prev) => ({ ...prev, [nodeId]: true }));
      setServerActionError(`Ping failed: ${msg}`);
      pushToast(msg, 'amber');
    } finally {
      delete pingingIdsRef.current[nodeId];
      setPingingIds((prev) => {
        const next = { ...prev };
        delete next[nodeId];
        return next;
      });
    }
  };

  const handleSyncQuota = async (e, nodeId) => {
    e.stopPropagation();
    setServerActionError('');
    const res = await syncNodeQuota(nodeId, false);
    if (res && !res.ok && res.error) {
      setServerActionError(`Quota sync failed: ${res.error}`);
    }
  };

  const handleDeleteNode = async (nodeId) => {
    setServerActionError('');
    const res = await deleteNode(nodeId);
    if (res && !res.ok && res.error) {
      setServerActionError(`Could not remove server: ${res.error}`);
    }
  };

  return (
    <motion.div
      key="screen-servers"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={SPRING_SOFT}
      className="flex flex-col gap-3.5 pb-12"
    >
      <div
        className="rounded-[24px] px-5 py-4 flex items-center justify-between gap-4"
        style={connectionStatus === 'connected' ? GLASS_CONNECTED : GLASS_CARD}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <span className="relative flex h-3 w-3 shrink-0">
            {connectionStatus === 'connected' && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-55" style={{ backgroundColor: COLORS.mint }} />
            )}
            <span
              className="relative inline-flex rounded-full h-3 w-3"
              style={{
                backgroundColor:
                  connectionStatus === 'connected'
                    ? COLORS.mint
                    : connectionStatus === 'connecting'
                    ? COLORS.amber
                    : '#7B6D6E',
              }}
            />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[10.5px] font-bold uppercase tracking-[0.13em]" style={{ color: COLORS.textMuted }}>
                {connectionStatus === 'connected' ? 'CONNECTED SERVER' : 'SELECTED SERVER'}
              </span>
              {connectionStatus === 'connected' && (
                <span
                  className="px-1.5 py-0.5 rounded-full text-[9px] font-bold tracking-wider uppercase"
                  style={{ backgroundColor: 'rgba(26, 62, 48, 0.92)', border: '1px solid rgba(109, 213, 176, 0.5)', color: COLORS.mint }}
                >
                  ACTIVE
                </span>
              )}
            </div>
            <div className="font-jakarta font-bold text-[15.5px] leading-snug truncate mt-0.5" style={{ color: COLORS.textPrimary }}>
              {activeNode?.name || 'No Server'}
            </div>
          </div>
        </div>

        <div className="text-right shrink-0">
          <div className="font-mono tabular-nums text-[15px] font-bold leading-tight" style={{ color: COLORS.amber }}>
            {activeNode?.ping != null ? `${activeNode.ping} ms` : '— ms'}
          </div>
          <div className="text-[11px] font-mono font-semibold mt-0.5" style={{ color: COLORS.textMuted }}>
            {activeNode?.protocol}
          </div>
        </div>
      </div>

      <div
        className="rounded-[24px] p-4 flex flex-col gap-3"
        style={GLASS_CARD}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="flex-1 min-w-[230px] h-[40px] rounded-full px-4 flex items-center gap-2.5 metro-input-focus"
            style={GLASS_INSET}
          >
            <Search className="w-4 h-4 shrink-0" style={{ color: COLORS.textMuted }} />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search locations, ISPs, or SNI..."
              className="w-full bg-transparent text-[13px] focus:outline-none placeholder-[#7E6F70]"
              style={{ color: COLORS.textPrimary }}
            />
            <kbd
              className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full font-mono text-[10px] shrink-0"
              style={{ ...GLASS_CARD, color: COLORS.textMuted }}
            >
              Ctrl+K
            </kbd>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleTestAllPings}
              disabled={testingAllPings}
              className="h-[34px] px-3 rounded-full text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors duration-150 metro-btn-taupe disabled:opacity-70"
              style={{ backgroundColor: COLORS.taupe, color: COLORS.textPrimary, border: '1px solid rgba(255,200,196,0.2)' }}
            >
              <Zap className={`w-3.5 h-3.5 ${testingAllPings ? 'animate-pulse' : ''}`} style={{ color: COLORS.amber }} />
              <span>{testingAllPings ? 'Testing...' : 'Test Pings'}</span>
            </button>

            <button
              type="button"
              onClick={handleTestAllPings}
              disabled={testingAllPings}
              className="h-[34px] px-3 rounded-full text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors duration-150 metro-btn-surface disabled:opacity-70"
              style={{ ...GLASS_INSET, border: `1px solid ${COLORS.surfaceBorder}`, color: COLORS.textPrimary }}
            >
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: COLORS.mint }} />
              <span className="font-mono tabular-nums">{onlineCount} Online</span>
              <RefreshCw className={`w-3 h-3 ${testingAllPings ? 'animate-spin' : ''}`} style={{ color: COLORS.textMuted }} />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {filterChips.map((chip) => {
            const isActive = selectedFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setSelectedFilter(chip.id)}
                className="h-[28px] px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors duration-150 metro-btn-surface"
                style={{
                  backgroundColor: isActive ? COLORS.taupe : 'rgba(18, 13, 14, 0.7)',
                  color: isActive ? COLORS.textPrimary : COLORS.textMuted,
                  border: `1px solid ${isActive ? 'rgba(255, 195, 190, 0.25)' : COLORS.surfaceBorder}`,
                }}
              >
                {chip.brand ? (
                  <span
                    className="w-3.5 h-3.5 rounded-full overflow-hidden flex items-center justify-center shrink-0"
                    style={{ backgroundColor: chip.brand.bg, padding: 1 }}
                  >
                    <img src={chip.brand.img} alt={chip.label} className="w-full h-full object-cover rounded-full" />
                  </span>
                ) : (
                  isActive && <Check className="w-3 h-3" strokeWidth={2.6} />
                )}
                <span>{chip.label}</span>
              </button>
            );
          })}
        </div>

        {serverActionError && (
          <div
            className="rounded-[12px] px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]"
            style={{ backgroundColor: 'rgba(84, 24, 29, 0.72)', border: '1px solid rgba(255, 84, 73, 0.45)', color: '#FFD4D0' }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" style={{ color: COLORS.coral }} />
              <span className="truncate" title={serverActionError}>{serverActionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setServerActionError('')}
              aria-label="Dismiss error"
              className="w-5 h-5 rounded-full flex items-center justify-center cursor-pointer hover:bg-black/25 shrink-0"
              style={{ color: COLORS.textMuted }}
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {filteredNodes.length === 0 ? (
        <div
          className="rounded-[22px] p-8 text-center flex flex-col items-center gap-2.5"
          style={GLASS_CARD}
        >
          <Globe className="w-7 h-7" style={{ color: COLORS.textMuted }} />
          <p className="font-jakarta font-semibold text-[14px]" style={{ color: COLORS.textPrimary }}>
            No servers match your filter
          </p>
          <button
            type="button"
            onClick={() => openAddModal('uri')}
            className="px-4 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer transition-colors duration-150 metro-btn-taupe"
            style={{ backgroundColor: COLORS.taupe, color: COLORS.textPrimary }}
          >
            + Add Tunnel Node
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {filteredNodes.map((node, idx) => {
            const effectiveActiveId = activeNode?.id || activeNodeId;
            const isActiveNode = Boolean(effectiveActiveId && node.id === effectiveActiveId);
            const isConnectedCard = isActiveNode && connectionStatus === 'connected';
            const isConnectingCard = isActiveNode && connectionStatus === 'connecting';
            const isSyncingQuota = Boolean(syncingQuotaIds?.[node.id]);
            const isPinging = Boolean(pingingIds[node.id]);
            const isPingFailed = Boolean(failedPingIds?.[node.id]);
            const isCopiedCard = copiedNodeId === node.id;
            const hasQuotaSynced = (node.quotaUpdatedAtMs || 0) > 0;
            const remainingGB =
              node.quotaTotalGB > 0 ? Math.max(0, node.quotaTotalGB - (node.quotaUsedGB || 0)) : null;
            const isMenuOpen = openMenuId === node.id;
            const openMenuUpward = idx >= filteredNodes.length - 1 && filteredNodes.length > 1;

            return (
              <div
                key={node.id}
                role="button"
                tabIndex={0}
                data-connected={isConnectedCard ? 'true' : 'false'}
                data-active={isActiveNode ? 'true' : 'false'}
                onClick={() => connectToNode(node.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    if (e.key === ' ') e.preventDefault();
                    connectToNode(node.id);
                  }
                }}
                className="rounded-[20px] p-3.5 cursor-pointer flex flex-col justify-between gap-2.5 relative metro-card-hover"
                style={{
                  ...(isConnectedCard ? GLASS_CONNECTED : isActiveNode ? GLASS_ACTIVE : GLASS_CARD),
                  zIndex: isMenuOpen ? 50 : 1,
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <IspBadge node={node} size={36} isActive={isConnectedCard || isActiveNode} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <h3 className="font-jakarta font-bold text-[13.5px] truncate min-w-0 flex-1" style={{ color: COLORS.textPrimary }}>
                          {node.name}
                        </h3>
                        {isCopiedCard && (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold tracking-wider uppercase shrink-0"
                            style={{ backgroundColor: 'rgba(18, 66, 48, 0.96)', border: '1px solid rgba(109, 213, 176, 0.75)', color: COLORS.mint }}
                          >
                            <Check className="w-2.5 h-2.5" strokeWidth={3} />
                            Copied!
                          </span>
                        )}
                        {isConnectedCard && (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold tracking-wider uppercase shrink-0"
                            style={{
                              backgroundColor: 'rgba(18, 66, 48, 0.96)',
                              border: '1px solid rgba(109, 213, 176, 0.85)',
                              color: COLORS.mint,
                              boxShadow: '0 0 12px rgba(109, 213, 176, 0.35)',
                            }}
                          >
                            <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ backgroundColor: COLORS.mint }} />
                            CONNECTED
                          </span>
                        )}
                        {isConnectingCard && (
                          <span
                            className="px-2 py-0.5 rounded-full text-[9.5px] font-bold tracking-wider uppercase shrink-0"
                            style={{ backgroundColor: COLORS.amberBg, color: COLORS.amber }}
                          >
                            CONNECTING
                          </span>
                        )}
                        {isActiveNode && !isConnectedCard && !isConnectingCard && (
                          <span
                            className="px-2 py-0.5 rounded-full text-[9px] font-bold tracking-wider uppercase shrink-0"
                            style={{
                              backgroundColor: 'rgba(92, 34, 38, 0.85)',
                              border: '1px solid rgba(255, 130, 120, 0.45)',
                              color: '#FFD4D0',
                            }}
                          >
                            SELECTED
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] truncate mt-0.5" style={{ color: isConnectedCard ? '#BCE3D4' : isActiveNode ? '#D2B7B6' : COLORS.textMuted }}>
                        {node.isp} — <span className="font-mono text-[10.5px]">{node.sni}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0 relative" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={(e) => handleSyncQuota(e, node.id)}
                      title="Sync 3x-ui Inbound Data Quota"
                      className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors hover:bg-black/20"
                      style={{ color: hasQuotaSynced ? COLORS.mint : COLORS.textMuted }}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isSyncingQuota ? 'animate-spin' : ''}`} />
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleStarNode(node.id)}
                      title={node.starred ? 'Unstar node' : 'Star node'}
                      className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors hover:bg-black/20"
                    >
                      <Star
                        className="w-3.5 h-3.5"
                        fill={node.starred ? COLORS.amber : 'none'}
                        style={{ color: node.starred ? COLORS.amber : COLORS.textMuted }}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => setOpenMenuId(isMenuOpen ? null : node.id)}
                      title="Node options"
                      className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors hover:bg-black/20"
                      style={{ color: COLORS.textMuted }}
                    >
                      <MoreVertical className="w-3.5 h-3.5" />
                    </button>

                    <AnimatePresence>
                      {isMenuOpen && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.96, y: openMenuUpward ? 4 : -4 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.96, y: openMenuUpward ? 4 : -4 }}
                          transition={{ duration: 0.12 }}
                          className={`absolute right-0 ${openMenuUpward ? 'bottom-8' : 'top-8'} w-[162px] rounded-[14px] p-1 z-50 shadow-2xl`}
                          style={GLASS_MODAL}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              setOpenMenuId(null);
                              handleSyncQuota(e, node.id);
                            }}
                            className="w-full px-2.5 py-1.5 rounded-[9px] text-[11.5px] font-medium flex items-center gap-2 cursor-pointer hover:bg-[#312829]"
                            style={{ color: COLORS.textPrimary }}
                          >
                            <RefreshCw className="w-3.5 h-3.5" style={{ color: COLORS.mint }} />
                            <span>Sync 3x-ui Quota</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              setEditNodeModal(node);
                            }}
                            className="w-full px-2.5 py-1.5 rounded-[9px] text-[11.5px] font-medium flex items-center gap-2 cursor-pointer hover:bg-[#312829]"
                            style={{ color: COLORS.textPrimary }}
                          >
                            <Edit3 className="w-3.5 h-3.5" style={{ color: COLORS.textMuted }} />
                            <span>Edit Node</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              setShareNodeModal(node);
                            }}
                            className="w-full px-2.5 py-1.5 rounded-[9px] text-[11.5px] font-medium flex items-center gap-2 cursor-pointer hover:bg-[#312829]"
                            style={{ color: COLORS.textPrimary }}
                          >
                            <Share2 className="w-3.5 h-3.5" style={{ color: COLORS.amber }} />
                            <span>Share QR</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setOpenMenuId(null);
                              setServerActionError('');
                              if (!node.uri) {
                                setServerActionError(`No shareable URI available for ${node.name}.`);
                                return;
                              }
                              const copied = await copyClipboard(node.uri);
                              if (copied) {
                                setCopiedNodeId(node.id);
                                if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
                                copyTimerRef.current = setTimeout(() => setCopiedNodeId(null), 1800);
                                pushToast(`Copied URI for ${node.name}`, 'success');
                              } else {
                                setServerActionError('Could not write URI to clipboard.');
                              }
                            }}
                            className="w-full px-2.5 py-1.5 rounded-[9px] text-[11.5px] font-medium flex items-center gap-2 cursor-pointer hover:bg-[#312829]"
                            style={{ color: COLORS.textPrimary }}
                          >
                            <Copy className="w-3.5 h-3.5" style={{ color: COLORS.textMuted }} />
                            <span>Copy URI</span>
                          </button>
                          <div className="my-1 h-px" style={{ backgroundColor: '#342A2B' }} />
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              handleDeleteNode(node.id);
                            }}
                            className="w-full px-2.5 py-1.5 rounded-[9px] text-[11.5px] font-medium flex items-center gap-2 cursor-pointer hover:bg-[#3F1B1D]"
                            style={{ color: COLORS.coral }}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={testingAllPings || isPinging}
                    onClick={(e) => handleSinglePing(e, node.id)}
                    title="Click to test real node latency"
                    className="px-2 py-0.5 rounded-[7px] font-mono tabular-nums text-[11px] font-semibold cursor-pointer transition-colors duration-150 hover:opacity-90 disabled:opacity-70"
                    style={{
                      backgroundColor: isPingFailed ? 'rgba(84, 24, 29, 0.72)' : COLORS.amberBg,
                      color: isPingFailed
                        ? COLORS.coral
                        : node.online || node.ping != null
                        ? COLORS.amber
                        : COLORS.textMuted,
                    }}
                  >
                    {testingAllPings || isPinging
                      ? '...'
                      : node.ping != null
                      ? `${node.ping}ms`
                      : isPingFailed
                      ? 'Timeout'
                      : node.online
                      ? 'Online'
                      : 'Ping'}
                  </button>
                  <span
                    className="px-2 py-0.5 rounded-[7px] font-mono text-[10.5px] font-semibold"
                    style={{
                      backgroundColor: node.vcn
                        ? COLORS.amberBg
                        : isConnectedCard
                        ? 'rgba(20, 48, 37, 0.9)'
                        : isActiveNode
                        ? '#2A1C1C'
                        : '#151213',
                      border: `1px solid ${
                        node.vcn
                          ? 'rgba(230, 194, 128, 0.35)'
                          : isConnectedCard
                          ? 'rgba(109, 213, 176, 0.38)'
                          : isActiveNode
                          ? '#523837'
                          : '#2A2324'
                      }`,
                      color: node.vcn ? COLORS.amber : isConnectedCard ? COLORS.mint : isActiveNode ? '#DFC7C6' : COLORS.textMuted,
                    }}
                  >
                    {node.protocol}
                  </span>
                  {node.quotaEmail && (
                    <span
                      className="px-2 py-0.5 rounded-[7px] font-mono text-[10px] truncate max-w-[130px]"
                      style={{ backgroundColor: '#1E2C27', color: COLORS.mint }}
                    >
                      {node.quotaEmail}
                    </span>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums mb-0.5">
                    <span style={{ color: isConnectedCard ? '#BCE3D4' : isActiveNode ? '#CCB1B0' : COLORS.textMuted }}>
                      {isSyncingQuota
                        ? 'Syncing 3x-ui Quota...'
                        : `Used: ${formatUsageData(node.quotaUsedGB || 0)}`}
                    </span>
                    <span style={{ color: COLORS.textPrimary }}>
                      {node.quotaTotalGB > 0
                        ? `Left: ${remainingGB.toFixed(1)} GB / ${node.quotaTotalGB.toFixed(1)} GB`
                        : hasQuotaSynced
                        ? 'Unlimited Plan'
                        : isSyncingQuota
                        ? 'Updating...'
                        : 'Auto-Sync'}
                    </span>
                  </div>
                  <WavyQuotaBar
                    usedGB={node.quotaUsedGB || 0}
                    totalGB={node.quotaTotalGB || 0}
                    isConnectedCard={isActiveNode || isConnectedCard}
                    hasQuotaSynced={hasQuotaSynced}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </motion.div>
  );
}

// ============================================================================
// SCREEN 3: SPEED & TELEMETRY
// ============================================================================
function SpeedScreen() {
  const {
    nodes,
    activeNode,
    speedHistory,
    clearSpeedHistory,
    speedTestActive,
    speedTestPhase,
    speedTestError,
    setSpeedTestError,
    speedTestGauge,
    speedTestMetrics,
    startSpeedTest,
    downHistory,
    upHistory,
    totalSessionBytes,
    connectionStatus,
  } = useMetro();

  const [selectedTestNodeId, setSelectedTestNodeId] = useState(activeNode?.id || '');
  const [serverDropdownOpen, setServerDropdownOpen] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    if (!nodes.some((n) => n.id === selectedTestNodeId)) {
      setSelectedTestNodeId(activeNode?.id || nodes[0]?.id || '');
    }
  }, [nodes, activeNode, selectedTestNodeId]);

  useEffect(() => {
    if (speedTestActive && serverDropdownOpen) {
      setServerDropdownOpen(false);
    }
  }, [speedTestActive, serverDropdownOpen]);

  useEffect(() => {
    if (!serverDropdownOpen) return undefined;
    const onPointerDown = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setServerDropdownOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setServerDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [serverDropdownOpen]);

  const testNode = useMemo(
    () => nodes.find((n) => n.id === selectedTestNodeId) || activeNode,
    [nodes, selectedTestNodeId, activeNode]
  );

  const phase = speedTestPhase;
  const gaugeSpeed = speedTestGauge.speed;
  const gaugeFraction = speedTestGauge.fraction;
  const displayedPing =
    phase === 'ready' && !speedTestActive && speedTestMetrics.ping === 0
      ? testNode?.ping ?? 0
      : speedTestMetrics.ping;

  const smoothGaugeSpeed = useSmoothedNumber(gaugeSpeed, 280);
  const smoothGaugeFraction = useSmoothedNumber(gaugeFraction, 300);
  const [wavePhase, setWavePhase] = useState(0);

  useEffect(() => {
    if (!speedTestActive) return undefined;
    let raf = 0;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setWavePhase((p) => (p + dt * 4.2) % (Math.PI * 2));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [speedTestActive]);

  const [bars, setBars] = useState(() => Array(22).fill(10));

  const latestDownMbps = downHistory[downHistory.length - 1] || 0;
  const latestUpMbps = upHistory[upHistory.length - 1] || 0;
  const telemetryLive = connectionStatus === 'connected' || speedTestActive;
  const liveThroughputRef = useRef({ mbps: 0, active: false });
  useEffect(() => {
    liveThroughputRef.current = {
      mbps: speedTestActive ? gaugeSpeed : latestDownMbps + latestUpMbps,
      active: telemetryLive,
    };
  }, [latestDownMbps, latestUpMbps, speedTestActive, gaugeSpeed, telemetryLive]);

  // Rolling 22-bar live telemetry ring — paused when disconnected and idle to avoid idle CPU burn
  useEffect(() => {
    if (!telemetryLive) {
      setBars(Array(22).fill(10));
      return undefined;
    }
    const tick = () => {
      const { mbps, active } = liveThroughputRef.current;
      let nextHeight = 10;
      if (active) {
        if (mbps > 0.002) {
          // Logarithmic scaling so KB/s browsing AND 500+ Mbps speed tests both read clearly
          const norm = Math.log10(1 + mbps * 12) / Math.log10(1 + 600 * 12);
          nextHeight = Math.max(20, Math.min(96, Math.round(18 + norm * 78)));
        } else {
          nextHeight = 16;
        }
      }
      setBars((prev) => [...prev.slice(1), nextHeight]);
    };
    tick();
    const id = setInterval(tick, 350);
    return () => clearInterval(id);
  }, [telemetryLive]);

  const downReadout = formatThroughput(latestDownMbps);
  const upReadout = formatThroughput(latestUpMbps);
  const totalBytesGB = ((totalSessionBytes?.down || 0) + (totalSessionBytes?.up || 0)) / 1073741824;

  const statusPillLabel =
    phase === 'ping'
      ? 'TESTING PING'
      : phase === 'download'
      ? 'TESTING DOWNLOAD'
      : phase === 'upload'
      ? 'TESTING UPLOAD'
      : phase === 'complete'
      ? 'TEST COMPLETE'
      : 'READY';

  const trackArcPath = useMemo(() => generateSmoothArcPath(130, 130, 102, 135, 270), []);
  const wavyArc = useMemo(
    () =>
      generateWavyArcPath(
        130,
        130,
        102,
        smoothGaugeFraction,
        135,
        270,
        speedTestActive ? 3.4 : 2.5,
        20,
        wavePhase
      ),
    [smoothGaugeFraction, speedTestActive, wavePhase]
  );
  const gaugeStrokeColor = phase === 'upload' ? COLORS.neonUp : COLORS.neonDown;

  return (
    <motion.div
      key="screen-speed"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.14 }}
      className="flex flex-col gap-2.5 pb-2"
    >
      {/* Server selector */}
      <div
        className="rounded-[18px] p-3 flex items-center justify-between gap-2 relative"
        style={GLASS_CARD}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <IspBadge node={testNode} size={36} isActive={Boolean(testNode)} />
          <div className="min-w-0">
            <div className="text-[9.5px] font-bold uppercase tracking-[0.1em]" style={{ color: COLORS.textMuted }}>
              Test Server
            </div>
            <div className="font-jakarta font-bold text-[13px] truncate" style={{ color: COLORS.textPrimary }}>
              {testNode?.name || 'No Server Selected'}
            </div>
            <div className="text-[11px] font-mono tabular-nums truncate" style={{ color: COLORS.textMuted }}>
              {testNode ? (
                <>
                  {testNode.isp} • <span style={{ color: COLORS.amber }}>{testNode.ping != null ? `${testNode.ping} ms` : '— ms'}</span>
                </>
              ) : (
                'Add a server to test speed'
              )}
            </div>
          </div>
        </div>

        <div ref={dropdownRef} className="relative shrink-0">
          <button
            type="button"
            disabled={speedTestActive}
            onClick={() => setServerDropdownOpen((o) => !o)}
            className="h-[30px] px-3 rounded-full text-[11.5px] font-semibold flex items-center gap-1 cursor-pointer transition-colors duration-150 metro-btn-taupe disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ backgroundColor: COLORS.taupe, color: COLORS.textPrimary, border: '1px solid rgba(255,200,196,0.2)' }}
          >
            <span>Change</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          <AnimatePresence>
            {serverDropdownOpen && !speedTestActive && (
              <motion.div
                initial={{ opacity: 0, y: -4, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.96 }}
                transition={{ duration: 0.12 }}
                className="absolute right-0 top-9 w-[230px] max-h-[200px] overflow-y-auto custom-scrollbar rounded-[16px] p-1.5 z-40 shadow-2xl"
                style={GLASS_MODAL}
              >
                {nodes.length === 0 ? (
                  <div className="px-3 py-2 text-[11px]" style={{ color: COLORS.textMuted }}>
                    No servers imported yet
                  </div>
                ) : (
                  nodes.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        setSelectedTestNodeId(n.id);
                        setServerDropdownOpen(false);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-[10px] flex items-center justify-between text-left text-[11.5px] cursor-pointer hover:bg-[#312728]"
                      style={{
                        backgroundColor: n.id === testNode?.id ? COLORS.surfaceActive : 'transparent',
                        color: COLORS.textPrimary,
                      }}
                    >
                      <span className="truncate font-medium pr-2">{n.name}</span>
                      <span className="font-mono tabular-nums text-[10.5px]" style={{ color: COLORS.amber }}>
                        {n.ping != null ? `${n.ping}ms` : '—'}
                      </span>
                    </button>
                  ))
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Smooth Neon Gauge + Test Button */}
      <div
        className="rounded-[22px] px-4 py-3.5 flex flex-col items-center justify-center relative"
        style={GLASS_CARD}
      >
        <div className="relative w-[196px] h-[178px] flex items-center justify-center">
          <svg viewBox="0 0 260 245" className="w-full h-full overflow-visible">
            <defs>
              <filter id="gaugeNeonGlow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="3.2" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>
            <path d={trackArcPath} fill="none" stroke="rgba(255,224,222,0.09)" strokeWidth="8" strokeLinecap="round" />
            {wavyArc.d && (
              <>
                <path
                  d={wavyArc.d}
                  fill="none"
                  stroke={gaugeStrokeColor}
                  strokeWidth="4.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  filter="url(#gaugeNeonGlow)"
                />
                {wavyArc.endPt && (
                  <g filter="url(#gaugeNeonGlow)">
                    <circle cx={wavyArc.endPt.x} cy={wavyArc.endPt.y} r="7" fill={gaugeStrokeColor} fillOpacity="0.32" />
                    <circle cx={wavyArc.endPt.x} cy={wavyArc.endPt.y} r="4" fill={gaugeStrokeColor} />
                    <circle cx={wavyArc.endPt.x} cy={wavyArc.endPt.y} r="1.7" fill="#FFF7F6" />
                  </g>
                )}
              </>
            )}
          </svg>

          <div className="absolute inset-0 flex flex-col items-center justify-center pt-3">
            <span
              className="px-2 py-0.5 rounded-full text-[9px] font-bold tracking-[0.1em] uppercase"
              style={{
                backgroundColor: speedTestActive ? COLORS.surfaceActive : 'rgba(26, 20, 21, 0.78)',
                border: `1px solid ${speedTestActive ? COLORS.surfaceActiveBorder : 'rgba(255,224,222,0.12)'}`,
                color: phase === 'upload' ? COLORS.amber : speedTestActive ? COLORS.coral : COLORS.textMuted,
              }}
            >
              {statusPillLabel}
            </span>
            <div
              className="mt-1.5 font-mono tabular-nums text-[38px] font-bold leading-none tracking-[-0.03em]"
              style={{ color: COLORS.textPrimary }}
            >
              {smoothGaugeSpeed.toFixed(1)}
            </div>
            <span className="mt-0.5 font-mono text-[11.5px] font-medium" style={{ color: COLORS.textMuted }}>
              Mbps
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => startSpeedTest(testNode)}
          disabled={speedTestActive || !testNode}
          className="-mt-1 h-[34px] px-5 rounded-full font-jakarta font-semibold text-[12.5px] flex items-center gap-2 cursor-pointer transition-colors duration-150 metro-btn-taupe disabled:opacity-60"
          style={{ backgroundColor: COLORS.taupe, color: COLORS.textPrimary, border: '1px solid rgba(255,200,196,0.22)' }}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${speedTestActive ? 'animate-spin' : ''}`} />
          <span>{speedTestActive ? 'Running Test...' : 'Run Speed Test'}</span>
        </button>

        {speedTestError && (
          <div
            className="mt-2.5 w-full rounded-[12px] px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]"
            style={{ backgroundColor: 'rgba(84, 24, 29, 0.72)', border: '1px solid rgba(255, 84, 73, 0.45)', color: '#FFD4D0' }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" style={{ color: COLORS.coral }} />
              <span className="truncate" title={speedTestError}>{speedTestError}</span>
            </div>
            <button
              type="button"
              onClick={() => setSpeedTestError('')}
              aria-label="Dismiss speed test error"
              className="w-5 h-5 rounded-full flex items-center justify-center cursor-pointer hover:bg-black/25 shrink-0"
              style={{ color: COLORS.textMuted }}
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {/* 4 Compact Stat Cards */}
      <div className="grid grid-cols-4 gap-2">
        <div className="rounded-[14px] p-2.5" style={GLASS_CARD}>
          <span className="text-[9px] font-bold uppercase tracking-wider block" style={{ color: COLORS.textMuted }}>
            Ping
          </span>
          <div className="mt-1 font-mono tabular-nums text-[14px] font-bold leading-none" style={{ color: COLORS.textPrimary }}>
            {displayedPing}
            <span className="text-[9.5px] font-medium ml-0.5" style={{ color: COLORS.amber }}>
              ms
            </span>
          </div>
        </div>

        <div className="rounded-[14px] p-2.5" style={GLASS_CARD}>
          <span className="text-[9px] font-bold uppercase tracking-wider block" style={{ color: COLORS.textMuted }}>
            Jitter
          </span>
          <div className="mt-1 font-mono tabular-nums text-[14px] font-bold leading-none" style={{ color: COLORS.textPrimary }}>
            {speedTestMetrics.jitter.toFixed(1)}
            <span className="text-[9.5px] font-medium ml-0.5" style={{ color: COLORS.textMuted }}>
              ms
            </span>
          </div>
        </div>

        <div className="rounded-[14px] p-2.5" style={GLASS_CARD}>
          <span className="text-[9px] font-bold uppercase tracking-wider block" style={{ color: COLORS.coral }}>
            Down
          </span>
          <div className="mt-1 font-mono tabular-nums text-[14px] font-bold leading-none" style={{ color: COLORS.textPrimary }}>
            {speedTestMetrics.download.toFixed(1)}
            <span className="text-[9px] font-medium ml-0.5" style={{ color: COLORS.coral }}>
              Mbps
            </span>
          </div>
        </div>

        <div className="rounded-[14px] p-2.5" style={GLASS_CARD}>
          <span className="text-[9px] font-bold uppercase tracking-wider block" style={{ color: COLORS.amber }}>
            Up
          </span>
          <div className="mt-1 font-mono tabular-nums text-[14px] font-bold leading-none" style={{ color: COLORS.textPrimary }}>
            {speedTestMetrics.upload.toFixed(1)}
            <span className="text-[9px] font-medium ml-0.5" style={{ color: COLORS.amber }}>
              Mbps
            </span>
          </div>
        </div>
      </div>

      {/* Live Rolling Telemetry Stream */}
      <div className="rounded-[20px] p-3.5 flex flex-col gap-2.5" style={GLASS_CARD}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div
              className="w-7 h-7 rounded-[9px] flex items-center justify-center shrink-0"
              style={{ backgroundColor: '#361A1C', color: COLORS.coral }}
            >
              <Activity className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-jakarta font-bold text-[13px] truncate" style={{ color: COLORS.textPrimary }}>
                Realtime Telemetry Stream
              </h3>
              <p className="text-[10.5px] font-mono tabular-nums truncate" style={{ color: COLORS.textMuted }}>
                ↓ {downReadout.value} {downReadout.unit} • ↑ {upReadout.value} {upReadout.unit} • Session {formatUsageData(totalBytesGB)}
              </p>
            </div>
          </div>

          <span
            className="px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold shrink-0 inline-flex items-center gap-1"
            style={{
              backgroundColor: COLORS.obsidian,
              border: `1px solid ${COLORS.surfaceBorder}`,
              color: telemetryLive ? COLORS.mint : COLORS.textMuted,
            }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: telemetryLive ? COLORS.mint : '#7B6D6E' }}
            />
            {speedTestActive ? 'Benchmark' : connectionStatus === 'connected' ? 'Live' : 'Idle'}
          </span>
        </div>

        <div
          className="h-[64px] rounded-[14px] px-3 py-2 flex items-end justify-between gap-1"
          style={{ backgroundColor: COLORS.obsidian, border: '1px solid #262021' }}
        >
          {bars.map((pct, idx) => {
            const isCoral = idx % 2 === 0;
            return (
              <div
                key={idx}
                className="flex-1 rounded-full transition-all duration-200"
                style={{
                  height: `${pct}%`,
                  backgroundColor: isCoral ? COLORS.coral : COLORS.amber,
                  opacity: telemetryLive ? 0.92 : 0.35,
                }}
              />
            );
          })}
        </div>
      </div>

      {/* Recent History */}
      <div
        className="rounded-[20px] p-3.5 flex flex-col"
        style={{ backgroundColor: COLORS.surface, border: `1px solid ${COLORS.surfaceBorder}` }}
      >
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2">
            <h3 className="font-jakarta font-bold text-[13px]" style={{ color: COLORS.textPrimary }}>
              Recent Tests
            </h3>
            <span
              className="px-2 py-0.5 rounded-full text-[10px] font-semibold"
              style={{ backgroundColor: '#272122', color: COLORS.textMuted }}
            >
              {speedHistory.length}
            </span>
          </div>
          {speedHistory.length > 0 && (
            <button
              type="button"
              onClick={clearSpeedHistory}
              className="text-[11px] font-semibold cursor-pointer hover:underline"
              style={{ color: COLORS.coral }}
            >
              Clear
            </button>
          )}
        </div>

        {speedHistory.length === 0 ? (
          <div className="text-center py-4">
            <p className="text-[11.5px]" style={{ color: COLORS.textMuted }}>
              No speed tests recorded yet.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {speedHistory.slice(0, 5).map((item) => (
              <div
                key={item.id}
                className="rounded-[14px] px-3 py-2 flex items-center justify-between gap-2"
                style={{ backgroundColor: '#161314', border: '1px solid #282122' }}
              >
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold truncate" style={{ color: COLORS.textPrimary }}>
                    {item.serverName}
                  </div>
                  <div className="text-[10.5px] font-mono tabular-nums" style={{ color: COLORS.textMuted }}>
                    {item.timestamp} • <span style={{ color: COLORS.amber }}>{item.ping}ms</span>
                  </div>
                </div>

                <div className="text-right font-mono tabular-nums shrink-0 text-[11px]">
                  <div className="font-bold" style={{ color: COLORS.coral }}>
                    ↓ {item.download.toFixed(1)} Mbps
                  </div>
                  <div className="font-semibold" style={{ color: COLORS.amber }}>
                    ↑ {item.upload.toFixed(1)} Mbps
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
}

// ============================================================================
// SCREEN 4: SETTINGS
// ============================================================================
const TUNNEL_PROFILES = [
  {
    id: 'Strict VCN',
    subtitle: 'Recommended',
    detail: 'uTLS + strict SNI & peer certificate hostname verification (no packet fragmentation).',
  },
  {
    id: 'TLS Frag',
    subtitle: 'DPI Bypass',
    detail: 'Splits TLS ClientHello packets via Xray fragment dialer to bypass ISP DPI.',
  },
  {
    id: 'Standard',
    subtitle: 'Direct TLS',
    detail: 'Direct native Xray TLS 1.3 / REALITY stream without fragmentation.',
  },
];

function SectionHeader({ title, badge }) {
  return (
    <div className="flex items-center justify-between mb-2.5 px-1">
      <h2 className="font-jakarta font-bold text-[15px]" style={{ color: COLORS.textPrimary }}>
        {title}
      </h2>
      <span
        className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-[0.12em]"
        style={{ backgroundColor: COLORS.amberBg, color: COLORS.amber }}
      >
        {badge}
      </span>
    </div>
  );
}

const SETTINGS_TABS = [
  { id: 'general', label: 'General' },
  { id: 'tun', label: 'TUN & DNS' },
  { id: 'about', label: 'About & Guide' },
];

function isValidHttpsUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed.toLowerCase().startsWith('https://')) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

function SettingsScreen() {
  const {
    connectionStatus,
    settingsNeedsReconnect,
    applySettingsAndReconnect,
    resetSettingsToDefault,
    persistSettingsPatch,
    systemMode,
    setSystemMode,
    lanProxySharing,
    setLanProxySharing,
    localLanIp,
    setLocalLanIp,
    autoConnectOnLaunch,
    closeToTray,
    autoCheckUpdates,
    setAutoCheckUpdates,
    tunnelProfile,
    setTunnelProfile,
    splitTunneling,
    setSplitTunneling,
    windowsApps,
    setAppsModalOpen,
    bypassLan,
    setBypassLan,
    dnsResolver,
    setDnsResolver,
    customDohUrl,
    setCustomDohUrl,
    mtu,
    setMtu,
    certPinning,
    setCertPinning,
    startWithWindows,
    setStartWithWindows,
    checkForUpdates,
    checkingUpdate,
    updateCheckError,
    setUpdateCheckError,
    updateInfo,
    setUpdateModalOpen,
    downloadingUpdate,
    updateDownloadProgress,
    downloadAndInstallUpdate,
    setLogsDrawerOpen,
    setOnboardingOpen,
    setLicensesModalOpen,
    settingsTab,
    setSettingsTab,
    appendLog,
    pushToast,
  } = useMetro();

  const [refreshingIp, setRefreshingIp] = useState(false);
  const [copiedLanProxy, setCopiedLanProxy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [dohDraft, setDohDraft] = useState(customDohUrl || '');
  const [dohError, setDohError] = useState('');

  const copyLanTimerRef = useRef(null);
  const resetConfirmTimerRef = useRef(null);
  const dohDebounceRef = useRef(null);

  const bypassedCount = windowsApps.filter((a) => a.bypassed).length;
  const activeTab = SETTINGS_TABS.some((t) => t.id === settingsTab) ? settingsTab : 'general';
  const activeProfileMeta = TUNNEL_PROFILES.find((p) => p.id === tunnelProfile) || TUNNEL_PROFILES[0];

  useEffect(() => {
    setDohDraft(customDohUrl || '');
    setDohError('');
  }, [customDohUrl]);

  useEffect(() => {
    return () => {
      if (copyLanTimerRef.current) clearTimeout(copyLanTimerRef.current);
      if (resetConfirmTimerRef.current) clearTimeout(resetConfirmTimerRef.current);
      if (dohDebounceRef.current) clearTimeout(dohDebounceRef.current);
    };
  }, []);

  useEffect(() => {
    if (activeTab !== 'general' && confirmReset) {
      setConfirmReset(false);
      if (resetConfirmTimerRef.current) clearTimeout(resetConfirmTimerRef.current);
    }
  }, [activeTab, confirmReset]);

  const commitCustomDoh = useCallback(
    (rawVal, { showError = true } = {}) => {
      if (dohDebounceRef.current) {
        clearTimeout(dohDebounceRef.current);
        dohDebounceRef.current = null;
      }
      const trimmed = String(rawVal || '').trim();
      if (!isValidHttpsUrl(trimmed)) {
        if (showError) {
          setDohError('Enter a valid https:// DNS-over-HTTPS endpoint URL.');
        }
        return;
      }
      setDohError('');
      if (trimmed !== customDohUrl) {
        setCustomDohUrl(trimmed);
      }
    },
    [customDohUrl, setCustomDohUrl]
  );

  const handleDohInputChange = (e) => {
    const val = e.target.value;
    setDohDraft(val);
    if (dohDebounceRef.current) clearTimeout(dohDebounceRef.current);
    const trimmed = val.trim();
    if (!trimmed) {
      setDohError('Enter a valid https:// DNS-over-HTTPS endpoint URL.');
      return;
    }
    if (!isValidHttpsUrl(trimmed)) {
      setDohError('DoH URL must start with https://');
      return;
    }
    setDohError('');
    dohDebounceRef.current = setTimeout(() => {
      commitCustomDoh(trimmed, { showError: false });
    }, 500);
  };

  const handleRefreshIp = async () => {
    if (refreshingIp) return;
    setRefreshingIp(true);
    try {
      const nextIp = IN_TAURI ? await invokeCmd('refresh_local_ip') : localLanIp;
      setLocalLanIp(nextIp);
      appendLog('Info', `Adapter IP refreshed -> ${nextIp}:10808 (SOCKS5) / :10809 (HTTP)`);
      pushToast(`Active adapter IP: ${nextIp}`, 'success');
    } catch (err) {
      pushToast(String(err), 'amber');
    } finally {
      setRefreshingIp(false);
    }
  };

  const handleCopyProxy = async (port) => {
    const proxy = `${localLanIp}:${port}`;
    const ok = await copyClipboard(proxy);
    if (ok) {
      setCopiedLanProxy(true);
      pushToast(`Copied LAN proxy ${proxy}`, 'success');
      if (copyLanTimerRef.current) clearTimeout(copyLanTimerRef.current);
      copyLanTimerRef.current = setTimeout(() => setCopiedLanProxy(false), 1800);
    }
  };

  const handleResetClick = async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      if (resetConfirmTimerRef.current) clearTimeout(resetConfirmTimerRef.current);
      resetConfirmTimerRef.current = setTimeout(() => setConfirmReset(false), 4000);
      return;
    }
    if (resetConfirmTimerRef.current) clearTimeout(resetConfirmTimerRef.current);
    setConfirmReset(false);
    await resetSettingsToDefault();
  };

  return (
    <motion.div
      key="screen-settings"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.14 }}
      className="flex flex-col gap-3 pb-4"
    >
      {/* Clean 3-Tab Switcher */}
      <div
        className="rounded-[16px] p-1 grid grid-cols-3 gap-1 sticky top-0 z-20"
        style={GLASS_CARD}
      >
        {SETTINGS_TABS.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSettingsTab(t.id)}
              className="py-1.5 px-2 rounded-[12px] text-[12px] font-semibold flex items-center justify-center cursor-pointer transition-colors duration-150"
              style={{
                backgroundColor: active ? COLORS.crimson : 'transparent',
                color: active ? COLORS.textPrimary : COLORS.textMuted,
                border: `1px solid ${active ? 'rgba(255, 130, 120, 0.45)' : 'transparent'}`,
                boxShadow: active ? '0 4px 14px -4px rgba(255, 84, 73, 0.5)' : 'none',
              }}
            >
              <span className="truncate">{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Pending Reconnect Banner */}
      {settingsNeedsReconnect && connectionStatus === 'connected' && (
        <div
          className="rounded-[16px] px-3.5 py-2.5 flex items-center justify-between gap-2"
          style={{ backgroundColor: 'rgba(58, 47, 27, 0.78)', border: '1px solid rgba(230, 194, 128, 0.35)', backdropFilter: 'blur(16px)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" style={{ color: COLORS.amber }} />
            <span className="text-[11.5px] font-medium truncate" style={{ color: COLORS.textPrimary }}>
              Reconnect tunnel to apply changes
            </span>
          </div>
          <button
            type="button"
            onClick={applySettingsAndReconnect}
            className="h-[28px] px-3 rounded-full text-[11px] font-semibold cursor-pointer shrink-0 metro-btn-crimson"
            style={{ backgroundColor: COLORS.crimson, color: COLORS.textPrimary, border: '1px solid #BC1F27' }}
          >
            Reconnect
          </button>
        </div>
      )}

      {/* TAB 1: GENERAL */}
      {activeTab === 'general' && (
        <div className="flex flex-col gap-3">
          {/* Tunneling Profile */}
          <div className="rounded-[20px] p-3.5 flex flex-col gap-2.5" style={GLASS_CARD}>
            <div className="flex items-center justify-between">
              <span className="font-jakarta font-bold text-[13.5px]" style={{ color: COLORS.textPrimary }}>
                Tunneling Profile
              </span>
              <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full" style={{ backgroundColor: COLORS.amberBg, color: COLORS.amber }}>
                {tunnelProfile === 'TLS Frag' ? 'TLS Fragment' : tunnelProfile === 'Strict VCN' ? 'Strict VCN' : 'Direct TLS'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {TUNNEL_PROFILES.map((prof) => {
                const active = tunnelProfile === prof.id;
                return (
                  <button
                    key={prof.id}
                    type="button"
                    title={prof.detail}
                    onClick={() => setTunnelProfile(prof.id)}
                    className="rounded-[14px] p-2.5 text-left cursor-pointer metro-card-hover"
                    style={active ? GLASS_ACTIVE : GLASS_INSET}
                  >
                    <div className="font-jakarta font-bold text-[12px] truncate" style={{ color: COLORS.textPrimary }}>
                      {prof.id}
                    </div>
                    <div className="text-[10px] mt-0.5 leading-tight" style={{ color: active ? COLORS.amber : COLORS.textMuted }}>
                      {prof.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="text-[10.5px] leading-snug px-0.5" style={{ color: COLORS.textMuted }}>
              {activeProfileMeta.detail}
            </p>
          </div>

          {/* Startup & Tray Behavior */}
          <div className="rounded-[20px] p-3.5 flex flex-col gap-3" style={GLASS_CARD}>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold" style={{ color: COLORS.textPrimary }}>
                  Auto-Connect on Launch
                </div>
                <p className="text-[11px]" style={{ color: COLORS.textMuted }}>
                  Connect last selected server automatically
                </p>
              </div>
              <M3ExpressiveSwitch
                checked={autoConnectOnLaunch}
                onChange={(v) => persistSettingsPatch({ autoConnectOnLaunch: v }, { affectsTunnel: false })}
                ariaLabel="Auto-Connect on Launch"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-2.5 border-t" style={{ borderColor: '#292223' }}>
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold" style={{ color: COLORS.textPrimary }}>
                  Start with Windows
                </div>
                <p className="text-[11px]" style={{ color: COLORS.textMuted }}>
                  Launch silently in system tray at sign-in
                </p>
              </div>
              <M3ExpressiveSwitch
                checked={startWithWindows}
                onChange={setStartWithWindows}
                ariaLabel="Start with Windows"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-2.5 border-t" style={{ borderColor: '#292223' }}>
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold" style={{ color: COLORS.textPrimary }}>
                  Minimize to Tray on Close
                </div>
                <p className="text-[11px]" style={{ color: COLORS.textMuted }}>
                  Keep VPN running when clicking X
                </p>
              </div>
              <M3ExpressiveSwitch
                checked={closeToTray}
                onChange={(v) => persistSettingsPatch({ closeToTray: v }, { affectsTunnel: false })}
                ariaLabel="Minimize to Tray on Close"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-2.5 border-t" style={{ borderColor: '#292223' }}>
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold" style={{ color: COLORS.textPrimary }}>
                  Bypass LAN &amp; Local IPs
                </div>
                <p className="text-[11px]" style={{ color: COLORS.textMuted }}>
                  Keep router &amp; printer traffic direct
                </p>
              </div>
              <M3ExpressiveSwitch checked={bypassLan} onChange={setBypassLan} ariaLabel="Bypass LAN" />
            </div>
          </div>

          {/* Fixed Inbound Ports (10808 SOCKS5 & 10809 HTTP) & LAN Sharing */}
          <div className="rounded-[20px] p-3.5 flex flex-col gap-3" style={{ backgroundColor: COLORS.surface, border: `1px solid ${COLORS.surfaceBorder}` }}>
            <div className="flex items-center justify-between">
              <span className="font-jakarta font-bold text-[12.5px]" style={{ color: COLORS.textPrimary }}>
                Fixed Inbound Proxy Ports
              </span>
              <span
                className="px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase"
                style={{ backgroundColor: '#1E332B', color: COLORS.mint }}
              >
                FIXED • ANDROID SYNCED
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div
                className="rounded-[12px] px-3 py-2 flex items-center justify-between"
                style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${COLORS.surfaceBorder}` }}
              >
                <div>
                  <span className="text-[10px] font-semibold uppercase block" style={{ color: COLORS.textMuted }}>
                    SOCKS5 Inbound
                  </span>
                  <span className="font-mono text-[13px] font-bold" style={{ color: COLORS.textPrimary }}>
                    127.0.0.1:10808
                  </span>
                </div>
                <Lock className="w-3.5 h-3.5 shrink-0" style={{ color: COLORS.amber }} />
              </div>

              <div
                className="rounded-[12px] px-3 py-2 flex items-center justify-between"
                style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${COLORS.surfaceBorder}` }}
              >
                <div>
                  <span className="text-[10px] font-semibold uppercase block" style={{ color: COLORS.textMuted }}>
                    HTTP Inbound
                  </span>
                  <span className="font-mono text-[13px] font-bold" style={{ color: COLORS.textPrimary }}>
                    127.0.0.1:10809
                  </span>
                </div>
                <Lock className="w-3.5 h-3.5 shrink-0" style={{ color: COLORS.amber }} />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: '#292223' }}>
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold" style={{ color: COLORS.textPrimary }}>
                  Share VPN on LAN / Wi-Fi
                </div>
                <p className="text-[11px]" style={{ color: COLORS.textMuted }}>
                  Allow phone/PS5 on same Wi-Fi to connect
                </p>
              </div>
              <M3ExpressiveSwitch checked={lanProxySharing} onChange={setLanProxySharing} ariaLabel="LAN Proxy Sharing" />
            </div>

            {lanProxySharing && (
              <div className="rounded-[12px] p-2.5 flex items-center justify-between gap-2" style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${COLORS.surfaceBorder}` }}>
                <span className="font-mono text-[11px] truncate" style={{ color: COLORS.amber }}>
                  SOCKS {localLanIp}:10808 • HTTP :10809
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={handleRefreshIp}
                    className="p-1.5 rounded-full cursor-pointer hover:bg-[#241E1F]"
                    style={{ color: COLORS.textMuted }}
                    title="Refresh LAN IP"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshingIp ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyProxy(10808)}
                    className="px-2.5 py-1 rounded-full text-[10.5px] font-semibold cursor-pointer inline-flex items-center gap-1 metro-btn-taupe"
                    style={{ backgroundColor: COLORS.taupe, color: COLORS.textPrimary }}
                  >
                    {copiedLanProxy && <Check className="w-3 h-3" style={{ color: COLORS.mint }} />}
                    <span>{copiedLanProxy ? 'Copied!' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Core Tools */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setLogsDrawerOpen(true)}
              className="flex-1 h-[34px] px-3 rounded-full text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors duration-150 metro-btn-taupe"
              style={{ backgroundColor: COLORS.taupe, border: '1px solid #634947', color: COLORS.textPrimary }}
            >
              <Terminal className="w-3.5 h-3.5" style={{ color: COLORS.amber }} />
              <span>Xray Core Logs</span>
            </button>

            <button
              type="button"
              onClick={handleResetClick}
              className={`h-[34px] px-3.5 rounded-full text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors duration-150 ${
                confirmReset ? 'metro-btn-crimson' : 'metro-btn-danger'
              }`}
              style={
                confirmReset
                  ? { backgroundColor: COLORS.crimson, border: '1px solid #FF7369', color: COLORS.textPrimary }
                  : { backgroundColor: COLORS.surface, border: `1px solid ${COLORS.surfaceBorder}`, color: COLORS.coral }
              }
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{confirmReset ? 'Confirm Reset?' : 'Reset'}</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: TUN & DNS (With Simple Plain-English Proxy vs TUN Knowledge) */}
      {activeTab === 'tun' && (
        <div className="flex flex-col gap-3">
          {/* Plain-English Guide: System Proxy vs TUN Mode */}
          <div className="rounded-[20px] p-3.5 flex flex-col gap-2.5" style={GLASS_CARD}>
            <div className="flex items-center gap-2">
              <Info className="w-4 h-4 shrink-0" style={{ color: COLORS.amber }} />
              <span className="font-jakarta font-bold text-[13px]" style={{ color: COLORS.textPrimary }}>
                Which Windows Mode Should You Use?
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => setSystemMode('TUN')}
                className="rounded-[14px] p-3 text-left cursor-pointer metro-card-hover"
                style={systemMode === 'TUN' ? GLASS_ACTIVE : GLASS_INSET}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-jakarta font-bold text-[12.5px]" style={{ color: COLORS.textPrimary }}>
                    TUN Mode (Full PC Tunnel)
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[9.5px] font-bold" style={{ backgroundColor: COLORS.amberBg, color: COLORS.amber }}>
                    DEFAULT • ADMIN • WINTUN
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: systemMode === 'TUN' ? '#DFC7C6' : COLORS.textMuted }}>
                  Creates a virtual network adapter (<span className="font-mono">Metrovpn-TUN</span>) so 100% of apps, games &amp; UDP traffic go through the VPN.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setSystemMode('PROXY')}
                className="rounded-[14px] p-3 text-left cursor-pointer metro-card-hover"
                style={systemMode === 'PROXY' ? GLASS_ACTIVE : GLASS_INSET}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-jakarta font-bold text-[12.5px]" style={{ color: COLORS.textPrimary }}>
                    System Proxy Mode
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[9.5px] font-bold" style={{ backgroundColor: '#1E332B', color: COLORS.mint }}>
                    BROWSERS &amp; CHAT
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: systemMode === 'PROXY' ? '#DFC7C6' : COLORS.textMuted }}>
                  Routes Chrome, Edge, Telegram &amp; Discord instantly on fixed HTTP port <span className="font-mono">10809</span> without creating a virtual adapter.
                </p>
              </button>
            </div>
          </div>

          {/* MTU & Split Tunneling */}
          <div className="rounded-[20px] p-3.5 flex flex-col gap-3" style={GLASS_CARD}>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[12.5px] font-semibold" style={{ color: COLORS.textPrimary }}>
                    Split Tunneling (Bypass Apps)
                  </span>
                  <span
                    className="px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider"
                    style={{ backgroundColor: COLORS.amberBg, color: COLORS.amber }}
                  >
                    PREVIEW • WFP PENDING
                  </span>
                </div>
                <p className="text-[11px] mt-0.5" style={{ color: COLORS.textMuted }}>
                  Prepare per-app .exe bypass list for upcoming WFP driver
                </p>
              </div>
              <M3ExpressiveSwitch checked={splitTunneling} onChange={setSplitTunneling} ariaLabel="Split Tunneling" />
            </div>

            <div
              className="rounded-[12px] px-3 py-2 text-[10.5px] leading-relaxed flex items-start gap-2"
              style={{ backgroundColor: 'rgba(62, 47, 24, 0.36)', border: '1px solid rgba(230, 194, 128, 0.25)', color: '#DFCFAF' }}
            >
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: COLORS.amber }} />
              <span>
                Per-app <span className="font-mono">.exe</span> bypass rules are saved for a future Windows WFP kernel driver release. Current TUN and System Proxy modes route traffic globally (except LAN &amp; excluded CIDRs).
              </span>
            </div>

            {splitTunneling && (
              <button
                type="button"
                onClick={() => setAppsModalOpen(true)}
                className="w-full h-[36px] px-3.5 rounded-[12px] flex items-center justify-between cursor-pointer transition-colors duration-150 metro-btn-surface"
                style={GLASS_INSET}
              >
                <div className="flex items-center gap-2">
                  <AppWindow className="w-4 h-4" style={{ color: COLORS.coral }} />
                  <span className="text-[12px] font-semibold" style={{ color: COLORS.textPrimary }}>
                    Scan PC &amp; Manage Saved Apps (.exe)
                  </span>
                </div>
                <span className="font-mono text-[11px] px-2 py-0.5 rounded-full" style={{ backgroundColor: COLORS.amberBg, color: COLORS.amber }}>
                  {bypassedCount} Saved
                </span>
              </button>
            )}

            <div className="pt-2 border-t flex items-center justify-between gap-2" style={{ borderColor: 'rgba(255,224,222,0.08)' }}>
              <span className="text-[12px] font-semibold" style={{ color: COLORS.textPrimary }}>
                TUN Adapter MTU
              </span>
              <div className="flex items-center gap-1">
                {MTU_OPTIONS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMtu(m)}
                    className="px-2 py-1 rounded-full font-mono text-[11px] font-semibold cursor-pointer transition-colors duration-150"
                    style={{
                      backgroundColor: mtu === m ? COLORS.crimson : COLORS.obsidian,
                      color: mtu === m ? COLORS.textPrimary : COLORS.textMuted,
                      border: `1px solid ${mtu === m ? '#BC1F27' : COLORS.surfaceBorder}`,
                    }}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* DNS & VCN Security */}
          <div className="rounded-[20px] p-3.5 flex flex-col gap-3" style={GLASS_CARD}>
            <div>
              <div className="text-[12.5px] font-semibold mb-2" style={{ color: COLORS.textPrimary }}>
                DNS Resolver (Zero-Rating Safe)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {DNS_OPTIONS.map((opt) => {
                  const active = dnsResolver === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setDnsResolver(opt)}
                      className="px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-colors duration-150 metro-btn-surface"
                      style={{
                        backgroundColor: active ? COLORS.taupe : COLORS.obsidian,
                        color: active ? COLORS.textPrimary : COLORS.textMuted,
                        border: `1px solid ${active ? 'rgba(255,200,196,0.28)' : COLORS.surfaceBorder}`,
                      }}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
              {dnsResolver === 'Custom DoH' && (
                <div className="mt-2">
                  <input
                    type="url"
                    value={dohDraft}
                    onChange={handleDohInputChange}
                    onBlur={() => commitCustomDoh(dohDraft, { showError: true })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitCustomDoh(dohDraft, { showError: true });
                      }
                    }}
                    placeholder="https://dns.quad9.net/dns-query"
                    className="w-full h-[34px] rounded-[10px] px-2.5 font-mono text-[11.5px] metro-input-focus"
                    style={{
                      ...GLASS_INSET,
                      border: `1px solid ${dohError ? COLORS.coral : 'rgba(255, 220, 218, 0.08)'}`,
                      color: COLORS.textPrimary,
                    }}
                  />
                  {dohError && (
                    <p className="mt-1 text-[10.5px] flex items-center gap-1" style={{ color: COLORS.coral }}>
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      <span>{dohError}</span>
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t" style={{ borderColor: 'rgba(255,224,222,0.08)' }}>
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold" style={{ color: COLORS.textPrimary }}>
                  Strict VCN Cert Pinning
                </div>
                <p className="text-[11px]" style={{ color: COLORS.textMuted }}>
                  Verify SNI &amp; peer certificate hostname
                </p>
              </div>
              <M3ExpressiveSwitch checked={certPinning} onChange={setCertPinning} ariaLabel="Strict VCN Cert Pinning" />
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: ABOUT & GUIDE */}
      {activeTab === 'about' && (
        <div className="flex flex-col gap-3">
          <div className="rounded-[20px] p-4 flex flex-col gap-3.5" style={GLASS_CARD}>
            <div className="flex items-center gap-3">
              <div
                className="w-11 h-11 rounded-[14px] flex items-center justify-center overflow-hidden shrink-0"
                style={{ backgroundColor: 'rgba(42, 26, 28, 0.78)', border: '1px solid rgba(255, 160, 150, 0.25)' }}
              >
                <img src={metrovpnApkIcon} alt="Metrovpn" className="w-7 h-7 object-contain" />
              </div>
              <div className="min-w-0">
                <img src={metrovpnWordmark} alt="Metrovpn" className="h-[20px] w-auto object-contain mb-0.5" />
                <div className="font-mono text-[11px] truncate" style={{ color: COLORS.textMuted }}>
                  v{APP_VERSION} • Xray v26.12.22 • Fixed :10808/:10809
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 py-2 px-3 rounded-[14px]" style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${COLORS.surfaceBorder}` }}>
              <div className="min-w-0">
                <div className="text-[12px] font-semibold" style={{ color: COLORS.textPrimary }}>
                  Auto-Check for Updates
                </div>
                <p className="text-[10.5px]" style={{ color: COLORS.textMuted }}>
                  Automatically check GitHub Releases on launch
                </p>
              </div>
              <M3ExpressiveSwitch
                checked={autoCheckUpdates !== false}
                onChange={setAutoCheckUpdates}
                ariaLabel="Auto-Check for Updates"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setOnboardingOpen(true)}
                className="h-[36px] px-3 rounded-full text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors duration-150 metro-btn-surface"
                style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${COLORS.surfaceBorder}`, color: COLORS.amber }}
              >
                <Compass className="w-3.5 h-3.5" />
                <span>Step-by-Step Tour</span>
              </button>
              <button
                type="button"
                onClick={checkForUpdates}
                disabled={checkingUpdate || downloadingUpdate}
                className="h-[36px] px-3 rounded-full text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors duration-150 metro-btn-crimson disabled:opacity-60"
                style={{ backgroundColor: COLORS.crimson, color: COLORS.textPrimary, border: '1px solid #BC1F27' }}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                <span>{checkingUpdate ? 'Checking...' : 'Check Updates'}</span>
              </button>
            </div>

            {updateCheckError && (
              <div
                className="rounded-[12px] px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                style={{ backgroundColor: 'rgba(84, 24, 29, 0.72)', border: '1px solid rgba(255, 84, 73, 0.45)', color: '#FFD4D0' }}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" style={{ color: COLORS.coral }} />
                  <span className="truncate" title={updateCheckError}>Update check failed: {updateCheckError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setUpdateCheckError('')}
                  aria-label="Dismiss update error"
                  className="w-5 h-5 rounded-full flex items-center justify-center cursor-pointer hover:bg-black/25 shrink-0"
                  style={{ color: COLORS.textMuted }}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {updateInfo && (
              <div
                className="rounded-[14px] p-3 flex flex-col gap-2"
                style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${updateInfo.updateAvailable ? COLORS.coral : COLORS.surfaceBorder}` }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold" style={{ color: updateInfo.updateAvailable ? COLORS.amber : COLORS.mint }}>
                    {updateInfo.updateAvailable
                      ? `New Update v${updateInfo.latestVersion} Ready!`
                      : `Up to date (v${updateInfo.currentVersion})`}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateInfo.updateAvailable ? setUpdateModalOpen(true) : openExternalUrl(updateInfo.releaseUrl)
                    }
                    className="text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer hover:underline"
                    style={{ color: COLORS.coral }}
                  >
                    <span>{updateInfo.updateAvailable ? 'Details' : 'Releases'}</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>

                {updateInfo.updateAvailable && (
                  <button
                    type="button"
                    onClick={downloadAndInstallUpdate}
                    disabled={downloadingUpdate || !updateInfo.downloadUrl}
                    className="w-full h-[32px] px-3 rounded-full text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer metro-btn-crimson disabled:opacity-60"
                    style={{ backgroundColor: COLORS.crimson, color: COLORS.textPrimary, border: '1px solid #BC1F27' }}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {downloadingUpdate
                        ? `Downloading Update (${updateDownloadProgress?.percent || 0}%)...`
                        : `Auto-Update to v${updateInfo.latestVersion}`}
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Open Source Licenses & Third-Party Notices */}
            <div
              className="rounded-[14px] p-3 flex flex-col gap-2"
              style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${COLORS.surfaceBorder}` }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Scale className="w-3.5 h-3.5 shrink-0" style={{ color: COLORS.amber }} />
                  <span className="font-jakarta font-semibold text-[12px]" style={{ color: COLORS.textPrimary }}>
                    Open Source Licenses
                  </span>
                </div>
                <span
                  className="px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase tracking-wider"
                  style={{ backgroundColor: '#2A2223', color: COLORS.mint }}
                >
                  MIT
                </span>
              </div>
              <div className="text-[10.5px] leading-relaxed space-y-0.5" style={{ color: COLORS.textMuted }}>
                <div>• Metrovpn Desktop — MIT License (© 2026 Metro Dens)</div>
                <div>• Xray-core v26.12.22 — MPL-2.0 (XTLS/Xray-core)</div>
                <div>• tun2socks v2.7.0 — GPL-3.0 (xjasonlyu/tun2socks)</div>
                <div>• Wintun Driver — WireGuard Prebuilt / GPL-2.0</div>
                <div>• v2fly GeoIP/GeoSite — CC-BY-SA-4.0 (MaxMind) &amp; MIT</div>
                <div>• Tauri v2, Rust Crates, React, qrcode &amp; jsQR — MIT / Apache-2.0</div>
              </div>
              <button
                type="button"
                onClick={() => setLicensesModalOpen(true)}
                className="mt-0.5 w-full h-[30px] px-3 rounded-full text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors metro-btn-surface"
                style={{ backgroundColor: '#1E1819', border: `1px solid ${COLORS.surfaceBorder}`, color: COLORS.coral }}
              >
                <Scale className="w-3 h-3" />
                <span>View Full Notices &amp; Source Links</span>
              </button>
            </div>

            <div className="flex flex-col gap-2 pt-2 border-t" style={{ borderColor: '#292223' }}>
              <button
                type="button"
                onClick={() => openExternalUrl('https://t.me/MetroVpnPaidProof')}
                className="rounded-[14px] p-3 flex items-center justify-between cursor-pointer transition-colors duration-150 metro-btn-surface"
                style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${COLORS.surfaceBorder}` }}
              >
                <div className="flex items-center gap-2.5 text-left">
                  <Send className="w-4 h-4 shrink-0" style={{ color: COLORS.coral }} />
                  <div>
                    <div className="font-jakarta font-semibold text-[12.5px]" style={{ color: COLORS.textPrimary }}>
                      Telegram Channel
                    </div>
                    <div className="font-mono text-[11px]" style={{ color: COLORS.textMuted }}>
                      @MetroVpnPaidProof
                    </div>
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5" style={{ color: COLORS.textMuted }} />
              </button>

              <button
                type="button"
                onClick={() => openExternalUrl('https://t.me/Metrodens_bot')}
                className="rounded-[14px] p-3 flex items-center justify-between cursor-pointer transition-colors duration-150 metro-btn-surface"
                style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${COLORS.surfaceBorder}` }}
              >
                <div className="flex items-center gap-2.5 text-left">
                  <Cpu className="w-4 h-4 shrink-0" style={{ color: COLORS.amber }} />
                  <div>
                    <div className="font-jakarta font-semibold text-[12.5px]" style={{ color: COLORS.textPrimary }}>
                      Telegram Bot
                    </div>
                    <div className="font-mono text-[11px]" style={{ color: COLORS.textMuted }}>
                      @Metrodens_bot
                    </div>
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5" style={{ color: COLORS.textMuted }} />
              </button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}

// ============================================================================
// ADD CONFIG MODAL (VLESS / VMess / Trojan URI — Add Manually)
// ============================================================================
function AddConfigModal() {
  const {
    addModalOpen,
    setAddModalOpen,
    setNodes,
    selectActiveNodeId,
    setActiveRoute,
    connectionStatus,
  } = useMetro();

  const [uriText, setUriText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!addModalOpen) {
      setUriText('');
      setErrorMsg('');
      setSubmitting(false);
    }
  }, [addModalOpen]);

  const parsedUri = useMemo(() => parsePreviewNode(uriText, 'uri'), [uriText]);

  const handleClose = () => {
    if (submitting) return;
    setUriText('');
    setErrorMsg('');
    setAddModalOpen(false);
  };

  const handleClipboardPaste = async () => {
    setErrorMsg('');
    const text = await readClipboard();
    const low = String(text || '').toLowerCase();
    if (low.includes('vless://') || low.includes('vmess://') || low.includes('trojan://')) {
      setUriText(text.trim());
    } else {
      setErrorMsg('Clipboard does not contain a vless://, vmess://, or trojan:// link.');
    }
  };

  const handleConfirm = async () => {
    if (submitting) return;
    setErrorMsg('');
    if (!uriText.trim()) {
      setErrorMsg('Paste a valid vless://, vmess://, or trojan:// link first.');
      return;
    }
    setSubmitting(true);
    try {
      if (!IN_TAURI) {
        if (!parsedUri) {
          setErrorMsg('Paste a valid vless://, vmess://, or trojan:// link first.');
          return;
        }
        const safeSni = parsedUri.sni === '—' ? '' : parsedUri.sni;
        const localNode = {
          id: `node-${Date.now()}`,
          name: parsedUri.name,
          region: 'SG',
          isp: parsedUri.isp,
          address: safeSni,
          port: 443,
          uuid: '',
          sni: safeSni,
          protocol: parsedUri.protocol,
          transport: 'tcp',
          tlsMode: 'tls',
          vcn: parsedUri.protocol.includes('VCN'),
          quotaUsedGB: 0,
          quotaTotalGB: 0,
          quotaUpdatedAtMs: 0,
          starred: false,
          online: false,
          uri: uriText.trim(),
        };
        setNodes((prev) => [localNode, ...prev]);
        if (connectionStatus === 'disconnected') {
          selectActiveNodeId(localNode.id);
        }
        setUriText('');
        setAddModalOpen(false);
        setActiveRoute('servers');
        return;
      }
      const imported = await invokeCmd('import_uri', { input: uriText.trim(), mode: 'uri' });
      const all = await invokeCmd('list_servers');
      setNodes(all);
      if (imported[0] && connectionStatus === 'disconnected') {
        selectActiveNodeId(imported[0].id);
      }
      setUriText('');
      setAddModalOpen(false);
      setActiveRoute('servers');
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {addModalOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 z-50 flex items-center justify-center p-3"
          style={{ backgroundColor: 'rgba(12, 10, 11, 0.78)', backdropFilter: 'blur(5px)' }}
          onClick={handleClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: 0.16 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[440px] rounded-[22px] p-4 shadow-2xl"
            style={GLASS_MODAL}
          >
            <div className="flex items-center justify-between mb-3.5">
              <div className="flex items-center gap-2.5">
                <div
                  className="w-8 h-8 rounded-[10px] flex items-center justify-center"
                  style={{ backgroundColor: COLORS.surfaceActive, border: `1px solid ${COLORS.surfaceActiveBorder}`, color: COLORS.coral }}
                >
                  <Plus className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-jakarta font-bold text-[14.5px]" style={{ color: COLORS.textPrimary }}>
                    Add Server Config
                  </h3>
                  <p className="text-[11px]" style={{ color: COLORS.textMuted }}>
                    Paste your vless://, vmess://, or trojan:// link
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleClose}
                disabled={submitting}
                className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer hover:bg-[#2A2223] disabled:opacity-50"
                style={{ color: COLORS.textMuted }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleClipboardPaste}
                disabled={submitting}
                className="w-full h-[34px] px-3 rounded-[11px] text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors duration-150 metro-btn-taupe disabled:opacity-60"
                style={{ backgroundColor: COLORS.taupe, color: COLORS.textPrimary, border: '1px solid rgba(255,200,196,0.2)' }}
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>Paste from Clipboard</span>
              </button>

              <textarea
                rows={4}
                value={uriText}
                onChange={(e) => {
                  setUriText(e.target.value);
                  setErrorMsg('');
                }}
                placeholder="vless://uuid@host:443?security=tls&sni=example.com#NodeName"
                className="w-full rounded-[14px] p-3 font-mono text-[11px] leading-relaxed resize-none metro-input-focus"
                style={{ ...GLASS_INSET, color: COLORS.textPrimary }}
              />

              {parsedUri && (
                <div
                  className="rounded-[13px] p-2.5 flex items-center justify-between gap-2"
                  style={{ backgroundColor: COLORS.surfaceActive, border: `1px solid ${COLORS.surfaceActiveBorder}` }}
                >
                  <div className="min-w-0">
                    <div className="text-[12px] font-bold truncate" style={{ color: COLORS.textPrimary }}>
                      {parsedUri.name}
                    </div>
                    <div className="text-[10.5px] font-mono truncate" style={{ color: '#D0B4B3' }}>
                      {parsedUri.isp} — {parsedUri.sni}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full font-mono text-[10px] font-bold shrink-0" style={{ backgroundColor: '#1E332B', color: COLORS.mint }}>
                    {parsedUri.protocol}
                  </span>
                </div>
              )}
            </div>

            {errorMsg && (
              <p className="mt-2.5 text-[11.5px] flex items-center gap-1.5" style={{ color: COLORS.coral }}>
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{errorMsg}</span>
              </p>
            )}

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleClose}
                disabled={submitting}
                className="px-3.5 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer hover:bg-[#2A2223] disabled:opacity-50"
                style={{ color: COLORS.textMuted }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={submitting}
                className="px-5 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer transition-colors duration-150 metro-btn-crimson disabled:opacity-60"
                style={{ backgroundColor: COLORS.crimson, color: COLORS.textPrimary, border: '1px solid #BC1F27' }}
              >
                {submitting ? 'Adding...' : 'Add'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ============================================================================
// DEDICATED QR SCANNER MODAL (NetMod Screen Capture + Live Camera — No Upload)
// ============================================================================
function QrScannerModal() {
  const {
    qrModalOpen,
    setQrModalOpen,
    setNodes,
    selectActiveNodeId,
    setActiveRoute,
    connectionStatus,
  } = useMetro();

  const [scanTab, setScanTab] = useState('screen'); // 'screen' | 'camera'
  const [capturing, setCapturing] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [decodedUri, setDecodedUri] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const lastInvalidRef = useRef({ text: '', ts: 0 });
  const connectionStatusRef = useRef(connectionStatus);

  useEffect(() => {
    connectionStatusRef.current = connectionStatus;
  }, [connectionStatus]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (!qrModalOpen) {
      stopCamera();
      setCapturing(false);
      setDecodedUri('');
      setErrorMsg('');
      lastInvalidRef.current = { text: '', ts: 0 };
    }
  }, [qrModalOpen, stopCamera]);

  useEffect(() => {
    setCapturing(false);
    lastInvalidRef.current = { text: '', ts: 0 };
  }, [scanTab]);

  const importDecodedQr = useCallback(
    async (rawQrText) => {
      const cleaned = String(rawQrText || '').trim();
      if (!cleaned) return false;
      try {
        if (!IN_TAURI) {
          const preview = parsePreviewNode(cleaned, 'uri');
          if (!preview) {
            setErrorMsg('QR code does not contain a valid vless://, vmess://, or trojan:// link.');
            return false;
          }
          setDecodedUri(cleaned);
          setErrorMsg('');
          return true;
        }
        const imported = await invokeCmd('import_uri', { input: cleaned, mode: 'uri' });
        const all = await invokeCmd('list_servers');
        setNodes(all);
        if (imported[0] && connectionStatusRef.current === 'disconnected') {
          selectActiveNodeId(imported[0].id);
        }
        stopCamera();
        setQrModalOpen(false);
        setActiveRoute('servers');
        return true;
      } catch (err) {
        setErrorMsg(String(err));
        return false;
      }
    },
    [setNodes, selectActiveNodeId, stopCamera, setQrModalOpen, setActiveRoute]
  );

  // Live Camera QR Loop using jsQR
  useEffect(() => {
    if (!qrModalOpen || scanTab !== 'camera') {
      stopCamera();
      return undefined;
    }

    let cancelled = false;
    let timerId = null;

    (async () => {
      setErrorMsg('');
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setErrorMsg('Camera access is not available on this system.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraActive(true);

        const scanFrame = async () => {
          if (cancelled || !videoRef.current || !canvasRef.current) return;
          const v = videoRef.current;
          if (v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            const c = canvasRef.current;
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const imgData = ctx.getImageData(0, 0, c.width, c.height);
              const hit = jsQR(imgData.data, c.width, c.height, { inversionAttempts: 'attemptBoth' });
              if (hit && hit.data) {
                const now = Date.now();
                if (
                  hit.data === lastInvalidRef.current.text &&
                  now - lastInvalidRef.current.ts < 2500
                ) {
                  timerId = setTimeout(scanFrame, 300);
                  return;
                }
                const ok = await importDecodedQr(hit.data);
                if (cancelled) return;
                if (ok) {
                  setDecodedUri(hit.data);
                  return;
                }
                lastInvalidRef.current = { text: hit.data, ts: Date.now() };
                timerId = setTimeout(scanFrame, 1200);
                return;
              }
            }
          }
          if (!cancelled) {
            timerId = setTimeout(scanFrame, 140);
          }
        };
        timerId = setTimeout(scanFrame, 250);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(`Camera error: ${err?.message || String(err)}`);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
      stopCamera();
    };
  }, [qrModalOpen, scanTab, stopCamera, importDecodedQr]);

  useEffect(() => {
    if (!IN_TAURI) return undefined;
    let unsubResult = null;
    let unsubCancel = null;
    let active = true;

    (async () => {
      try {
        const fnResult = await listenEvent('vpn://snip-result', async (payload) => {
          if (!active) return;
          setCapturing(false);
          if (payload?.ok && payload?.text) {
            const ok = await importDecodedQr(payload.text);
            if (active && ok) {
              setDecodedUri(payload.text);
            }
          } else if (payload?.error) {
            setErrorMsg(String(payload.error));
          }
        });
        if (!active) {
          if (typeof fnResult === 'function') fnResult();
          return;
        }
        unsubResult = fnResult;

        const fnCancel = await listenEvent('vpn://snip-cancelled', () => {
          if (!active) return;
          setCapturing(false);
        });
        if (!active) {
          if (typeof fnCancel === 'function') fnCancel();
          return;
        }
        unsubCancel = fnCancel;
      } catch {
        // ignore listener setup error
      }
    })();

    return () => {
      active = false;
      if (typeof unsubResult === 'function') unsubResult();
      if (typeof unsubCancel === 'function') unsubCancel();
    };
  }, [importDecodedQr]);

  const handleScreenCaptureQr = async () => {
    setErrorMsg('');
    setDecodedUri('');
    setCapturing(true);
    try {
      if (!IN_TAURI) {
        setErrorMsg('Mouse Snip Screen QR requires the Windows desktop app.');
        setCapturing(false);
        return;
      }
      await invokeCmd('start_screen_snip');
    } catch (err) {
      setErrorMsg(String(err));
      setCapturing(false);
    }
  };

  return (
    <AnimatePresence>
      {qrModalOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 z-50 flex items-center justify-center p-3"
          style={{ backgroundColor: 'rgba(12, 10, 11, 0.78)', backdropFilter: 'blur(6px)' }}
          onClick={() => setQrModalOpen(false)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: 0.16 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[430px] rounded-[22px] p-4 shadow-2xl"
            style={GLASS_MODAL}
          >
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2.5">
                <div
                  className="w-8 h-8 rounded-[10px] flex items-center justify-center"
                  style={{ backgroundColor: COLORS.surfaceActive, border: `1px solid ${COLORS.surfaceActiveBorder}`, color: COLORS.coral }}
                >
                  <QrCode className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-jakarta font-bold text-[14.5px]" style={{ color: COLORS.textPrimary }}>
                    Scan QR Config
                  </h3>
                  <p className="text-[11px]" style={{ color: COLORS.textMuted }}>
                    Snip QR region on screen or scan with webcam
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQrModalOpen(false)}
                className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer hover:bg-[#2A2223]"
                style={{ color: COLORS.textMuted }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Strictly 2 QR Modes: Screen Snip & Camera */}
            <div
              className="grid grid-cols-2 p-1 rounded-[14px] mb-3.5 gap-1"
              style={GLASS_INSET}
            >
              <button
                type="button"
                onClick={() => {
                  setScanTab('screen');
                  setCapturing(false);
                  setErrorMsg('');
                }}
                className="py-1.5 px-2 rounded-[10px] text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors duration-150"
                style={{
                  backgroundColor: scanTab === 'screen' ? COLORS.taupe : 'transparent',
                  color: scanTab === 'screen' ? COLORS.textPrimary : COLORS.textMuted,
                }}
              >
                <ScanLine className="w-3.5 h-3.5" />
                <span>Screen Capture</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setScanTab('camera');
                  setCapturing(false);
                  setErrorMsg('');
                }}
                className="py-1.5 px-2 rounded-[10px] text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors duration-150"
                style={{
                  backgroundColor: scanTab === 'camera' ? COLORS.taupe : 'transparent',
                  color: scanTab === 'camera' ? COLORS.textPrimary : COLORS.textMuted,
                }}
              >
                <Video className="w-3.5 h-3.5" />
                <span>Camera</span>
              </button>
            </div>

            {scanTab === 'screen' && (
              <div
                className="rounded-[16px] p-5 flex flex-col items-center text-center gap-3"
                style={GLASS_INSET}
              >
                <div
                  className="w-12 h-12 rounded-[15px] flex items-center justify-center"
                  style={{ backgroundColor: COLORS.surfaceActive, border: `1px solid ${COLORS.surfaceActiveBorder}`, color: COLORS.coral }}
                >
                  <ScanLine className={`w-6 h-6 ${capturing ? 'animate-pulse' : ''}`} />
                </div>
                <div>
                  <p className="text-[13px] font-semibold" style={{ color: COLORS.textPrimary }}>
                    {capturing ? 'Drag across the QR code on screen...' : 'Snip QR Area With Your Mouse'}
                  </p>
                  <p className="text-[11px] mt-1 leading-relaxed max-w-[310px]" style={{ color: COLORS.textMuted }}>
                    Works like Windows Snipping Tool: click below, then drag a box around any QR code on your desktop or browser and release to import.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={capturing}
                  onClick={handleScreenCaptureQr}
                  className="h-[36px] px-5 rounded-full text-[12px] font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors duration-150 metro-btn-crimson disabled:opacity-60"
                  style={{ backgroundColor: COLORS.crimson, color: COLORS.textPrimary, border: '1px solid #BC1F27' }}
                >
                  <ScanLine className="w-3.5 h-3.5" />
                  <span>{capturing ? 'Snipping Tool Active...' : 'Snip QR from Screen'}</span>
                </button>
              </div>
            )}

            {scanTab === 'camera' && (
              <div
                className="rounded-[16px] p-3 flex flex-col items-center gap-2.5"
                style={GLASS_INSET}
              >
                <div className="relative w-full h-[210px] rounded-[12px] overflow-hidden bg-black flex items-center justify-center">
                  <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
                  <canvas ref={canvasRef} className="hidden" />
                  <div
                    className="absolute w-[140px] h-[140px] rounded-[16px] pointer-events-none"
                    style={{ border: `2px solid ${cameraActive ? COLORS.coral : COLORS.textMuted}` }}
                  />
                  {!cameraActive && !errorMsg && (
                    <span className="absolute text-[11.5px] font-medium" style={{ color: COLORS.textMuted }}>
                      Starting webcam...
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-center" style={{ color: COLORS.textMuted }}>
                  Hold a phone or printed QR code in front of your camera to import automatically.
                </p>
              </div>
            )}

            {decodedUri && (
              <div
                className="mt-2.5 rounded-[12px] p-2.5 text-[11px] font-mono truncate"
                style={{ backgroundColor: '#1E332B', color: COLORS.mint }}
              >
                Decoded: {decodedUri}
              </div>
            )}

            {errorMsg && (
              <p className="mt-2.5 text-[11.5px] flex items-center gap-1.5" style={{ color: COLORS.coral }}>
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{errorMsg}</span>
              </p>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ============================================================================
// FULLSCREEN MOUSE SNIPPING OVERLAY WINDOW (?window=snip)
// ============================================================================
function SnipOverlayView() {
  const [previewUrl, setPreviewUrl] = useState('');
  const [dragStart, setDragStart] = useState(null);
  const [dragCurrent, setDragCurrent] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    let unsub = null;

    if (IN_TAURI) {
      invokeCmd('get_snip_preview')
        .then((url) => {
          if (active && url) setPreviewUrl(url);
        })
        .catch(() => {});

      listenEvent('vpn://snip-ready', (url) => {
        if (!active) return;
        setDragStart(null);
        setDragCurrent(null);
        setSubmitting(false);
        if (url) setPreviewUrl(url);
      })
        .then((fn) => {
          unsub = fn;
        })
        .catch(() => {});
    }

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setDragStart(null);
        setDragCurrent(null);
        if (IN_TAURI) invokeCmd('cancel_screen_snip').catch(() => {});
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKeyDown);
      if (typeof unsub === 'function') unsub();
    };
  }, []);

  const selRect = useMemo(() => {
    if (!dragStart || !dragCurrent) return null;
    const x = Math.min(dragStart.x, dragCurrent.x);
    const y = Math.min(dragStart.y, dragCurrent.y);
    const w = Math.abs(dragCurrent.x - dragStart.x);
    const h = Math.abs(dragCurrent.y - dragStart.y);
    return { x, y, w, h };
  }, [dragStart, dragCurrent]);

  const handleCancel = (e) => {
    if (e) e.preventDefault();
    setDragStart(null);
    setDragCurrent(null);
    if (IN_TAURI) invokeCmd('cancel_screen_snip').catch(() => {});
  };

  const handlePointerDown = (e) => {
    if (submitting) return;
    if (e.button === 2) {
      handleCancel(e);
      return;
    }
    if (e.button !== 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore pointer capture fallback
    }
    const pt = { x: e.clientX, y: e.clientY };
    setDragStart(pt);
    setDragCurrent(pt);
  };

  const handlePointerMove = (e) => {
    if (!dragStart || submitting) return;
    setDragCurrent({ x: e.clientX, y: e.clientY });
  };

  const handlePointerUp = async (e) => {
    if (!dragStart || submitting) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const x = Math.min(dragStart.x, e.clientX);
    const y = Math.min(dragStart.y, e.clientY);
    const w = Math.abs(e.clientX - dragStart.x);
    const h = Math.abs(e.clientY - dragStart.y);
    setDragStart(null);
    setDragCurrent(null);

    if (w < 12 || h < 12) return;
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    setSubmitting(true);
    try {
      if (IN_TAURI) {
        await invokeCmd('finish_screen_snip', {
          xRatio: x / vw,
          yRatio: y / vh,
          wRatio: w / vw,
          hRatio: h / vh,
        });
      }
    } catch {
      // error emitted back to main window
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 w-screen h-screen overflow-hidden select-none cursor-crosshair bg-black"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onContextMenu={handleCancel}
    >
      {previewUrl && (
        <img
          src={previewUrl}
          alt="Desktop snip surface"
          draggable={false}
          className="w-full h-full object-fill pointer-events-none select-none"
        />
      )}

      {!selRect ? (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{ backgroundColor: 'rgba(10, 7, 9, 0.52)' }}
        />
      ) : (
        <>
          <div
            className="fixed left-0 right-0 top-0 pointer-events-none"
            style={{ height: selRect.y, backgroundColor: 'rgba(10, 7, 9, 0.58)' }}
          />
          <div
            className="fixed left-0 right-0 bottom-0 pointer-events-none"
            style={{ top: selRect.y + selRect.h, backgroundColor: 'rgba(10, 7, 9, 0.58)' }}
          />
          <div
            className="fixed left-0 pointer-events-none"
            style={{
              top: selRect.y,
              height: selRect.h,
              width: selRect.x,
              backgroundColor: 'rgba(10, 7, 9, 0.58)',
            }}
          />
          <div
            className="fixed right-0 pointer-events-none"
            style={{
              top: selRect.y,
              height: selRect.h,
              left: selRect.x + selRect.w,
              backgroundColor: 'rgba(10, 7, 9, 0.58)',
            }}
          />

          <div
            className="fixed pointer-events-none"
            style={{
              left: selRect.x,
              top: selRect.y,
              width: selRect.w,
              height: selRect.h,
              border: '1.5px solid #FF5449',
              boxShadow: '0 0 18px rgba(255, 84, 73, 0.55), inset 0 0 0 1px rgba(255, 255, 255, 0.35)',
            }}
          >
            <div className="absolute -top-0.5 -left-0.5 w-3 h-3 border-t-2 border-l-2 border-white" />
            <div className="absolute -top-0.5 -right-0.5 w-3 h-3 border-t-2 border-r-2 border-white" />
            <div className="absolute -bottom-0.5 -left-0.5 w-3 h-3 border-b-2 border-l-2 border-white" />
            <div className="absolute -bottom-0.5 -right-0.5 w-3 h-3 border-b-2 border-r-2 border-white" />

            <div
              className="absolute left-0 px-2 py-0.5 rounded-full font-mono text-[10.5px] font-semibold whitespace-nowrap"
              style={{
                top: selRect.y > 28 ? -24 : selRect.h + 6,
                backgroundColor: 'rgba(18, 13, 14, 0.88)',
                border: '1px solid rgba(255, 84, 73, 0.55)',
                color: '#F4ECEC',
              }}
            >
              {Math.round(selRect.w)} × {Math.round(selRect.h)} px
            </div>
          </div>
        </>
      )}

      {/* Top Glass HUD */}
      <div
        className="fixed top-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-4 py-2 rounded-full shadow-2xl"
        style={GLASS_MODAL}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <ScanLine className="w-4 h-4 shrink-0" style={{ color: COLORS.coral }} />
        <span className="text-[12px] font-semibold whitespace-nowrap" style={{ color: COLORS.textPrimary }}>
          Drag mouse around the QR code &amp; release to scan
        </span>
        <button
          type="button"
          onClick={handleCancel}
          className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold cursor-pointer hover:bg-[#3A2224]"
          style={{ backgroundColor: 'rgba(255, 84, 73, 0.18)', color: COLORS.coral, border: '1px solid rgba(255, 84, 73, 0.4)' }}
        >
          Cancel (Esc)
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// WINDOWS APPS (.EXE) SPLIT TUNNELING PICKER MODAL (Scans Real PC Executables)
// ============================================================================
function WindowsAppsModal() {
  const {
    appsModalOpen,
    setAppsModalOpen,
    windowsApps,
    setWindowsApps,
    toggleWindowsAppBypass,
    scanWindowsApps,
    scanningApps,
    pushToast,
  } = useMetro();
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (appsModalOpen) {
      scanWindowsApps();
    }
  }, [appsModalOpen, scanWindowsApps]);

  const filtered = windowsApps.filter(
    (a) =>
      a.name.toLowerCase().includes(search.toLowerCase()) ||
      a.exe.toLowerCase().includes(search.toLowerCase())
  );

  const handleBrowseExe = async () => {
    try {
      const path = await pickExeFile();
      if (!path) return;
      const updated = await invokeCmd('add_custom_windows_app', { path });
      setWindowsApps(updated);
      pushToast('Added executable to Split Tunneling bypass list', 'success');
    } catch (err) {
      pushToast(String(err), 'amber');
    }
  };

  return (
    <AnimatePresence>
      {appsModalOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 z-50 flex items-center justify-center p-3"
          style={{ backgroundColor: 'rgba(12, 10, 11, 0.78)', backdropFilter: 'blur(5px)' }}
          onClick={() => setAppsModalOpen(false)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: 0.16 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[440px] rounded-[22px] p-4 shadow-2xl"
            style={{ backgroundColor: COLORS.surface, border: '1px solid #3D3132' }}
          >
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="font-jakarta font-bold text-[14.5px]" style={{ color: COLORS.textPrimary }}>
                  Split Tunneling Apps (.exe)
                </h3>
                <p className="text-[11px]" style={{ color: COLORS.textMuted }}>
                  Checked apps bypass VPN and use direct internet
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAppsModalOpen(false)}
                className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer hover:bg-[#2A2223]"
                style={{ color: COLORS.textMuted }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 mb-2.5">
              <div
                className="flex-1 h-[34px] rounded-full px-3 flex items-center gap-1.5"
                style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${COLORS.surfaceBorder}` }}
              >
                <Search className="w-3.5 h-3.5 shrink-0" style={{ color: COLORS.textMuted }} />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search installed / running .exe..."
                  className="w-full bg-transparent text-[11.5px] focus:outline-none"
                  style={{ color: COLORS.textPrimary }}
                />
              </div>
              <button
                type="button"
                onClick={scanWindowsApps}
                disabled={scanningApps}
                title="Rescan PC executables"
                className="h-[34px] px-2.5 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer shrink-0 transition-colors duration-150 hover:bg-[#2A2223]"
                style={{ backgroundColor: COLORS.obsidian, color: COLORS.amber, border: `1px solid ${COLORS.surfaceBorder}` }}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${scanningApps ? 'animate-spin' : ''}`} />
                <span>Scan</span>
              </button>
              <button
                type="button"
                onClick={handleBrowseExe}
                className="h-[34px] px-2.5 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer shrink-0 transition-colors duration-150 hover:bg-[#5C4341]"
                style={{ backgroundColor: COLORS.taupe, color: COLORS.textPrimary, border: '1px solid #634947' }}
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Browse</span>
              </button>
            </div>

            <div className="max-h-[250px] overflow-y-auto flex flex-col gap-1.5 pr-1 custom-scrollbar">
              {scanningApps && filtered.length === 0 ? (
                <div className="py-8 text-center text-[12px]" style={{ color: COLORS.textMuted }}>
                  Scanning installed &amp; running apps on your PC...
                </div>
              ) : filtered.length === 0 ? (
                <div className="py-8 text-center text-[12px]" style={{ color: COLORS.textMuted }}>
                  No executables found. Click Scan or Browse to pick an .exe file.
                </div>
              ) : (
                filtered.map((app) => (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => toggleWindowsAppBypass(app.id)}
                    className="w-full rounded-[12px] px-3 py-2 flex items-center justify-between cursor-pointer transition-colors duration-150"
                    style={{
                      backgroundColor: app.bypassed ? COLORS.surfaceActive : '#151213',
                      border: `1px solid ${app.bypassed ? COLORS.surfaceActiveBorder : '#272021'}`,
                    }}
                  >
                    <div className="text-left min-w-0 pr-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[12px] font-semibold truncate" style={{ color: COLORS.textPrimary }}>
                          {app.name}
                        </span>
                        <span
                          className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full shrink-0"
                          style={{
                            backgroundColor: app.category === 'Running' ? '#1E332B' : '#262021',
                            color: app.category === 'Running' ? COLORS.mint : COLORS.textMuted,
                          }}
                        >
                          {app.category}
                        </span>
                      </div>
                      <div className="font-mono text-[10.5px] truncate" style={{ color: COLORS.textMuted }}>
                        {app.exe}
                      </div>
                    </div>
                    <div
                      className="w-4.5 h-4.5 rounded-[5px] flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: app.bypassed ? COLORS.coral : '#2A2223',
                        border: `1px solid ${app.bypassed ? '#FF7970' : '#443839'}`,
                      }}
                    >
                      {app.bypassed && <Check className="w-3 h-3 text-[#141112]" strokeWidth={3} />}
                    </div>
                  </button>
                ))
              )}
            </div>

            <div className="mt-3.5 flex justify-end">
              <button
                type="button"
                onClick={() => setAppsModalOpen(false)}
                className="px-4 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer"
                style={{ backgroundColor: COLORS.crimson, color: COLORS.textPrimary }}
              >
                Done
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ============================================================================
// ADMIN ELEVATION MODAL (UAC Restart for Windows TUN Mode)
// ============================================================================
function AdminElevationModal() {
  const {
    adminModalOpen,
    setAdminModalOpen,
    pendingTunNodeId,
    setPendingTunNodeId,
    persistSettingsPatch,
    connectToNode,
    pushToast,
  } = useMetro();

  useEffect(() => {
    if (!adminModalOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setAdminModalOpen(false);
        setPendingTunNodeId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [adminModalOpen, setAdminModalOpen, setPendingTunNodeId]);

  const handleStayInProxy = async () => {
    const nodeToConnect = pendingTunNodeId;
    setAdminModalOpen(false);
    setPendingTunNodeId(null);
    const switched = await persistSettingsPatch({ systemMode: 'PROXY' }, { reconnect: false });
    if (switched) {
      pushToast('Switched to System Proxy Mode (127.0.0.1:10809)', 'neutral');
      if (nodeToConnect) {
        await connectToNode(nodeToConnect, 'PROXY');
      }
    }
  };

  const handleRestartAsAdmin = async () => {
    try {
      await invokeCmd('restart_as_admin');
    } catch (err) {
      pushToast(String(err), 'amber');
      setAdminModalOpen(false);
      setPendingTunNodeId(null);
    }
  };

  return (
    <AnimatePresence>
      {adminModalOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(12, 10, 11, 0.78)', backdropFilter: 'blur(5px)' }}
          onClick={() => {
            setAdminModalOpen(false);
            setPendingTunNodeId(null);
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 8 }}
            transition={SPRING}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[420px] rounded-[24px] p-5 shadow-2xl"
            style={{ backgroundColor: COLORS.surface, border: '1px solid #4A3334' }}
          >
            <div className="flex items-center gap-3 mb-3">
              <div
                className="w-10 h-10 rounded-[13px] flex items-center justify-center shrink-0"
                style={{ backgroundColor: COLORS.amberBg, color: COLORS.amber }}
              >
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-jakarta font-bold text-[15px]" style={{ color: COLORS.textPrimary }}>
                  Administrator Elevation Required
                </h3>
                <p className="text-[11.5px]" style={{ color: COLORS.textMuted }}>
                  Full Windows TUN Mode (Wintun virtual NIC)
                </p>
              </div>
            </div>

            <p className="text-[12.5px] leading-relaxed mb-4" style={{ color: '#D3C2C2' }}>
              Creating the <span className="font-mono text-[#E6C280]">Metrovpn-TUN</span> Wintun network adapter and configuring Windows IP routes requires Administrator privileges. You can restart Metrovpn elevated via UAC, or use <span className="font-semibold text-[#F4ECEC]">System Proxy Mode</span> without elevation.
            </p>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleStayInProxy}
                className="px-4 py-2 rounded-full text-[12.5px] font-semibold cursor-pointer hover:bg-[#2A2223]"
                style={{ color: COLORS.textMuted }}
              >
                Stay in Proxy Mode
              </button>
              <motion.button
                whileTap={{ scale: 0.96 }}
                onClick={handleRestartAsAdmin}
                className="px-4 py-2 rounded-full text-[12.5px] font-semibold cursor-pointer"
                style={{ backgroundColor: COLORS.crimson, color: COLORS.textPrimary, border: '1px solid #BC1F27' }}
              >
                Restart as Administrator
              </motion.button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ============================================================================
// NODE EDIT & SHARE QR MINI MODALS
// ============================================================================
function NodeUtilityModals() {
  const {
    shareNodeModal,
    setShareNodeModal,
    editNodeModal,
    setEditNodeModal,
    updateNodeDetails,
    pushToast,
  } = useMetro();

  const [editName, setEditName] = useState('');
  const [editIsp, setEditIsp] = useState('');
  const [editSni, setEditSni] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrError, setQrError] = useState('');
  const [copiedUri, setCopiedUri] = useState(false);

  useEffect(() => {
    if (!shareNodeModal && !editNodeModal) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (shareNodeModal) setShareNodeModal(null);
        if (editNodeModal) setEditNodeModal(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shareNodeModal, editNodeModal, setShareNodeModal, setEditNodeModal]);

  useEffect(() => {
    if (editNodeModal) {
      setEditName(editNodeModal.name);
      setEditIsp(editNodeModal.isp);
      setEditSni(editNodeModal.sni);
    }
  }, [editNodeModal]);

  useEffect(() => {
    if (!shareNodeModal) {
      setQrDataUrl('');
      setQrError('');
      setCopiedUri(false);
      return undefined;
    }
    const payload = String(shareNodeModal.uri || '').trim();
    if (!payload) {
      setQrDataUrl('');
      setQrError('This node does not have a shareable VLESS/VMess/Trojan URI.');
      return undefined;
    }
    let cancelled = false;
    setQrError('');
    setCopiedUri(false);
    QRCode.toDataURL(payload, {
      errorCorrectionLevel: payload.length > 700 ? 'L' : 'M',
      margin: 3,
      width: 512,
      color: {
        dark: '#111111',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) {
          setQrDataUrl(url);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setQrDataUrl('');
          setQrError(`Could not encode QR code (${String(err?.message || err)}). Use Copy URI instead.`);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [shareNodeModal]);

  const handleSaveQrPng = async () => {
    if (!qrDataUrl || !shareNodeModal) return;
    const safeName = (shareNodeModal.name || 'metrovpn-node')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'metrovpn-node';
    const defaultFilename = `${safeName}-qr.png`;
    if (IN_TAURI) {
      try {
        const destPath = await savePngDialog(defaultFilename);
        if (!destPath) return;
        await invokeCmd('save_base64_png', { path: destPath, dataUrl: qrDataUrl });
        pushToast(`Saved QR code PNG for ${shareNodeModal.name}`, 'success');
      } catch (err) {
        pushToast(`Failed to save QR PNG: ${err?.message || err}`, 'warning');
      }
      return;
    }
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = defaultFilename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    pushToast(`Saved QR code PNG for ${shareNodeModal.name}`, 'success');
  };

  const handleSaveEditNode = (e) => {
    e?.preventDefault?.();
    if (!editNodeModal) return;
    updateNodeDetails({
      id: editNodeModal.id,
      name: editName.trim() || editNodeModal.name,
      isp: editIsp.trim() || editNodeModal.isp,
      sni: editSni.trim(),
    });
    setEditNodeModal(null);
  };

  return (
    <>
      <AnimatePresence>
        {shareNodeModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-50 flex items-center justify-center p-4"
            style={{ backgroundColor: 'rgba(12, 10, 11, 0.78)', backdropFilter: 'blur(6px)' }}
            onClick={() => setShareNodeModal(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              transition={SPRING}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[350px] rounded-[24px] p-5 text-center shadow-2xl"
              style={{ backgroundColor: COLORS.surface, border: '1px solid #3D3132' }}
            >
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <QrCode className="w-4 h-4" style={{ color: COLORS.coral }} />
                  <span className="font-jakarta font-bold text-[14.5px]" style={{ color: COLORS.textPrimary }}>
                    Share Node QR
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShareNodeModal(null)}
                  className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer hover:bg-[#2A2223]"
                  style={{ color: COLORS.textMuted }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div
                className="w-[216px] h-[216px] mx-auto rounded-[18px] p-2.5 flex items-center justify-center shadow-inner"
                style={{ backgroundColor: '#FFFFFF' }}
              >
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={`QR code for ${shareNodeModal.name}`}
                    className="w-full h-full object-contain select-none"
                    style={{ imageRendering: 'pixelated' }}
                    draggable={false}
                  />
                ) : qrError ? (
                  <div className="px-3 text-[11px] leading-relaxed font-medium text-[#7A1C1C]">
                    {qrError}
                  </div>
                ) : (
                  <div className="text-[11.5px] font-medium text-[#555555]">
                    Generating QR code...
                  </div>
                )}
              </div>

              <div className="mt-3 font-jakarta font-bold text-[13.5px] leading-snug break-words" style={{ color: COLORS.textPrimary }}>
                {shareNodeModal.name}
              </div>
              <div className="text-[11px] font-mono mt-0.5 truncate" style={{ color: COLORS.textMuted }}>
                {shareNodeModal.isp} — {shareNodeModal.sni}
              </div>

              <div className="mt-3.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!qrDataUrl}
                  onClick={handleSaveQrPng}
                  className="h-[36px] rounded-full text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors hover:bg-[#2A2223]"
                  style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${COLORS.surfaceBorder}`, color: COLORS.textPrimary }}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Save PNG</span>
                </button>
                <button
                  type="button"
                  disabled={!shareNodeModal.uri}
                  onClick={async () => {
                    const ok = await copyClipboard(shareNodeModal.uri);
                    if (ok) {
                      setCopiedUri(true);
                      pushToast(`Copied share URI for ${shareNodeModal.name}`, 'success');
                      setTimeout(() => setCopiedUri(false), 1600);
                    }
                  }}
                  className="h-[36px] rounded-full text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors hover:bg-[#B50D17]"
                  style={{ backgroundColor: COLORS.crimson, color: COLORS.textPrimary, border: '1px solid #BC1F27' }}
                >
                  {copiedUri ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedUri ? 'Copied!' : 'Copy URI'}</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {editNodeModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-50 flex items-center justify-center p-4"
            style={{ backgroundColor: 'rgba(12, 10, 11, 0.75)', backdropFilter: 'blur(5px)' }}
            onClick={() => setEditNodeModal(null)}
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              transition={SPRING}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleSaveEditNode}
              className="w-full max-w-[400px] rounded-[24px] p-5 shadow-2xl"
              style={{ backgroundColor: COLORS.surface, border: '1px solid #3D3132' }}
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-jakarta font-bold text-[15px]" style={{ color: COLORS.textPrimary }}>
                  Edit Tunnel Node
                </h3>
                <button
                  type="button"
                  onClick={() => setEditNodeModal(null)}
                  className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer hover:bg-[#2A2223]"
                  style={{ color: COLORS.textMuted }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-col gap-3">
                <div>
                  <label className="text-[11.5px] font-medium block mb-1" style={{ color: COLORS.textMuted }}>
                    Node Display Title
                  </label>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full h-[38px] rounded-[12px] px-3 text-[13px] focus:outline-none"
                    style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${COLORS.surfaceBorder}`, color: COLORS.textPrimary }}
                  />
                </div>
                <div>
                  <label className="text-[11.5px] font-medium block mb-1" style={{ color: COLORS.textMuted }}>
                    ISP Tag
                  </label>
                  <input
                    type="text"
                    value={editIsp}
                    onChange={(e) => setEditIsp(e.target.value)}
                    className="w-full h-[38px] rounded-[12px] px-3 text-[13px] focus:outline-none"
                    style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${COLORS.surfaceBorder}`, color: COLORS.textPrimary }}
                  />
                </div>
                <div>
                  <label className="text-[11.5px] font-medium block mb-1" style={{ color: COLORS.textMuted }}>
                    SNI Hostname
                  </label>
                  <input
                    type="text"
                    value={editSni}
                    onChange={(e) => setEditSni(e.target.value)}
                    className="w-full h-[38px] rounded-[12px] px-3 font-mono text-[12.5px] focus:outline-none"
                    style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${COLORS.surfaceBorder}`, color: COLORS.textPrimary }}
                  />
                </div>
              </div>

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditNodeModal(null)}
                  className="px-4 py-2 rounded-full text-[12.5px] font-semibold cursor-pointer"
                  style={{ color: COLORS.textMuted }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full text-[12.5px] font-semibold cursor-pointer"
                  style={{ backgroundColor: COLORS.crimson, color: COLORS.textPrimary }}
                >
                  Save Changes
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

// ============================================================================
// INTERACTIVE STEP-BY-STEP USER GUIDE (Navigates Real App Tabs Live)
// ============================================================================
function OnboardingGuideModal() {
  const {
    onboardingOpen,
    completeOnboarding,
    systemMode,
    setSystemMode,
    setActiveRoute,
    setSettingsTab,
    setQrModalOpen,
  } = useMetro();
  const [step, setStep] = useState(0);

  // Navigate to the corresponding real app tab automatically on each step
  useEffect(() => {
    if (!onboardingOpen) return;
    if (step === 0) {
      setActiveRoute('home');
    } else if (step === 1) {
      setActiveRoute('servers');
    } else if (step === 2) {
      setActiveRoute('settings');
      setSettingsTab('tun');
    } else if (step === 3) {
      setActiveRoute('home');
    }
  }, [onboardingOpen, step, setActiveRoute, setSettingsTab]);

  useEffect(() => {
    if (onboardingOpen) setStep(0);
  }, [onboardingOpen]);

  const guideSteps = [
    {
      stepLabel: 'Step 1 of 4 • Home & Import',
      title: 'Add Your Server Link or Scan QR',
      body: 'Click "+ Add" in the top bar to paste a VLESS/VMess link, or tap the QR icon to capture a QR directly from your screen or webcam.',
      actionLabel: 'Paste Link Now',
      onAction: () => completeOnboarding('uri'),
      altLabel: 'Scan QR',
      onAlt: () => {
        completeOnboarding(null);
        setQrModalOpen(true);
      },
    },
    {
      stepLabel: 'Step 2 of 4 • Servers Tab',
      title: 'Test Latency & Pick Your Server',
      body: 'You are now viewing the Servers tab. Tap "Test Pings" or any server ping badge to check speed, filter by ISP (SLT, Dialog, Hutch, Airtel, Mobitel), and click a card to connect.',
      actionLabel: null,
    },
    {
      stepLabel: 'Step 3 of 4 • TUN Mode vs System Proxy',
      title: 'How Windows Routes Traffic',
      body: 'TUN Mode is enabled by default so every app, game & CLI tool on your PC goes through the VPN automatically. You can also switch to System Proxy anytime for browsers & chat apps only.',
      showModeToggle: true,
    },
    {
      stepLabel: 'Step 4 of 4 • Ready to Connect',
      title: 'Tap the Power Orb & Check Speed',
      body: 'Tap the crimson orb on Home to connect. Watch live Download/Upload speeds, run speed benchmarks in Speed, and close the window anytime to keep VPN running in System Tray.',
      actionLabel: null,
    },
  ];

  const cur = guideSteps[step];

  return (
    <AnimatePresence>
      {onboardingOpen && (
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 14 }}
          transition={{ duration: 0.16 }}
          className="absolute inset-x-3 bottom-3 z-50 rounded-[20px] p-4 shadow-2xl"
          style={{
            ...GLASS_MODAL,
            border: `1.5px solid ${COLORS.coral}`,
          }}
        >
          <div className="flex items-start justify-between gap-2 mb-1.5">
            <span
              className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider"
              style={{ backgroundColor: COLORS.amberBg, color: COLORS.amber }}
            >
              {cur.stepLabel}
            </span>
            <button
              type="button"
              onClick={() => completeOnboarding(null)}
              aria-label="Close guide"
              className="w-6 h-6 rounded-full flex items-center justify-center cursor-pointer hover:bg-[#2E2627]"
              style={{ color: COLORS.textMuted }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <h3 className="font-jakarta font-bold text-[14.5px] mb-1" style={{ color: COLORS.textPrimary }}>
            {cur.title}
          </h3>
          <p className="text-[11.5px] leading-relaxed mb-3" style={{ color: '#CFC2C2' }}>
            {cur.body}
          </p>

          {cur.showModeToggle && (
            <div className="grid grid-cols-2 gap-2 mb-3">
              <button
                type="button"
                onClick={() => setSystemMode('TUN')}
                className="py-1.5 px-2.5 rounded-[12px] text-[11px] font-semibold cursor-pointer text-left"
                style={{
                  backgroundColor: systemMode === 'TUN' ? COLORS.crimson : COLORS.obsidian,
                  color: COLORS.textPrimary,
                  border: `1px solid ${systemMode === 'TUN' ? '#BC1F27' : COLORS.surfaceBorder}`,
                }}
              >
                <div>TUN Mode</div>
                <div className="text-[9.5px] opacity-80">Default • Full PC &amp; Games</div>
              </button>
              <button
                type="button"
                onClick={() => setSystemMode('PROXY')}
                className="py-1.5 px-2.5 rounded-[12px] text-[11px] font-semibold cursor-pointer text-left"
                style={{
                  backgroundColor: systemMode === 'PROXY' ? COLORS.crimson : COLORS.obsidian,
                  color: COLORS.textPrimary,
                  border: `1px solid ${systemMode === 'PROXY' ? '#BC1F27' : COLORS.surfaceBorder}`,
                }}
              >
                <div>System Proxy</div>
                <div className="text-[9.5px] opacity-80">Browsers &amp; Chat Apps</div>
              </button>
            </div>
          )}

          {cur.actionLabel && (
            <div className="flex items-center gap-2 mb-3">
              <button
                type="button"
                onClick={cur.onAction}
                className="h-[28px] px-3 rounded-full text-[11px] font-semibold cursor-pointer"
                style={{ backgroundColor: COLORS.taupe, color: COLORS.textPrimary, border: '1px solid #634947' }}
              >
                {cur.actionLabel}
              </button>
              {cur.onAlt && (
                <button
                  type="button"
                  onClick={cur.onAlt}
                  className="h-[28px] px-3 rounded-full text-[11px] font-semibold cursor-pointer"
                  style={{ backgroundColor: COLORS.obsidian, color: COLORS.amber, border: `1px solid ${COLORS.surfaceBorder}` }}
                >
                  {cur.altLabel}
                </button>
              )}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t" style={{ borderColor: '#2D2425' }}>
            <div className="flex items-center gap-1">
              {guideSteps.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setStep(idx)}
                  aria-label={`Step ${idx + 1}`}
                  className="h-1.5 rounded-full cursor-pointer transition-all"
                  style={{
                    width: step === idx ? 18 : 6,
                    backgroundColor: step === idx ? COLORS.coral : '#3A2E2F',
                  }}
                />
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              {step > 0 ? (
                <button
                  type="button"
                  onClick={() => setStep((s) => Math.max(0, s - 1))}
                  className="px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer hover:bg-[#2A2324]"
                  style={{ color: COLORS.textMuted, border: `1px solid ${COLORS.surfaceBorder}` }}
                >
                  Back
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => completeOnboarding(null)}
                  className="px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer hover:bg-[#2A2324]"
                  style={{ color: COLORS.textMuted }}
                >
                  Skip
                </button>
              )}

              {step < guideSteps.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setStep((s) => s + 1)}
                  className="px-3.5 py-1 rounded-full text-[11.5px] font-semibold cursor-pointer"
                  style={{ backgroundColor: COLORS.crimson, color: COLORS.textPrimary }}
                >
                  Next Step
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => completeOnboarding(null)}
                  className="px-3.5 py-1 rounded-full text-[11.5px] font-semibold cursor-pointer"
                  style={{ backgroundColor: COLORS.crimson, color: COLORS.textPrimary }}
                >
                  Finish
                </button>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ============================================================================
// LIVE XRAY CORE LOGS SLIDE-OVER DRAWER
// ============================================================================
function XrayLogsDrawer() {
  const { logsDrawerOpen, setLogsDrawerOpen, logs, clearLogs, logsStreaming, setLogsStreaming, pushToast } = useMetro();
  const [filter, setFilter] = useState('');
  const listRef = useRef(null);

  const filteredLogs = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter((l) => l.msg.toLowerCase().includes(q) || l.tag.toLowerCase().includes(q));
  }, [logs, filter]);

  useEffect(() => {
    if (!logsDrawerOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setLogsDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [logsDrawerOpen, setLogsDrawerOpen]);

  useEffect(() => {
    if (listRef.current && logsStreaming) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [filteredLogs, logsStreaming]);

  const tagColor = (tag) => {
    switch (tag) {
      case 'VCN':
        return COLORS.coral;
      case 'TLS':
        return COLORS.mint;
      case 'DNS':
        return '#8BB8F1';
      case 'Warning':
        return COLORS.amber;
      default:
        return COLORS.textMuted;
    }
  };

  const handleExportLog = async () => {
    if (!logs.length) return;
    const content = logs.map((l) => `[${l.time}] [${l.tag}] ${l.msg}`).join('\n');
    const ok = await copyClipboard(content);
    if (ok) {
      pushToast('Copied Xray core log feed to clipboard', 'success');
    } else {
      pushToast('Unable to access clipboard', 'warning');
    }
  };

  return (
    <AnimatePresence>
      {logsDrawerOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 z-50 flex justify-end"
          style={{ backgroundColor: 'rgba(12, 10, 11, 0.65)', backdropFilter: 'blur(3px)' }}
          onClick={() => setLogsDrawerOpen(false)}
        >
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={SPRING}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] h-full flex flex-col p-5 shadow-2xl border-l"
            style={{ backgroundColor: COLORS.obsidian, borderColor: '#362C2D' }}
          >
            <div className="flex items-center justify-between mb-3.5">
              <div className="flex items-center gap-2.5">
                <Terminal className="w-4 h-4" style={{ color: COLORS.amber }} />
                <div>
                  <h3 className="font-jakarta font-bold text-[15px]" style={{ color: COLORS.textPrimary }}>
                    Live Xray Core Logs
                  </h3>
                  <p className="text-[11px]" style={{ color: COLORS.textMuted }}>
                    Xray-core v26.12.22 • Strict VCN Telemetry
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLogsDrawerOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer hover:bg-[#251F20]"
                style={{ color: COLORS.textMuted }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 mb-3">
              <div
                className="flex-1 h-[36px] rounded-full px-3 flex items-center gap-2"
                style={{ backgroundColor: COLORS.surface, border: `1px solid ${COLORS.surfaceBorder}` }}
              >
                <Search className="w-3.5 h-3.5" style={{ color: COLORS.textMuted }} />
                <input
                  type="text"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Filter [VCN], [TLS], [DNS]..."
                  className="w-full bg-transparent text-[12px] focus:outline-none"
                  style={{ color: COLORS.textPrimary }}
                />
              </div>

              <button
                type="button"
                onClick={() => setLogsStreaming((s) => !s)}
                className="h-[36px] px-2.5 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                style={{
                  backgroundColor: logsStreaming ? COLORS.surfaceActive : COLORS.surface,
                  border: `1px solid ${logsStreaming ? COLORS.surfaceActiveBorder : COLORS.surfaceBorder}`,
                  color: COLORS.textPrimary,
                }}
              >
                {logsStreaming ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                <span>{logsStreaming ? 'Live' : 'Paused'}</span>
              </button>

              <button
                type="button"
                disabled={!logs.length}
                onClick={handleExportLog}
                className="h-[36px] px-2.5 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40 shrink-0"
                style={{ backgroundColor: COLORS.taupe, color: COLORS.textPrimary }}
              >
                <Download className="w-3 h-3" />
                <span>Copy</span>
              </button>

              <button
                type="button"
                disabled={!logs.length}
                onClick={clearLogs}
                title="Clear Logs"
                className="h-[36px] px-2.5 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40 shrink-0 hover:bg-[#2F2022]"
                style={{ backgroundColor: COLORS.surface, border: `1px solid ${COLORS.surfaceBorder}`, color: COLORS.coral }}
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear</span>
              </button>
            </div>

            <div
              ref={listRef}
              className="flex-1 rounded-[18px] p-3.5 overflow-y-auto font-mono text-[11.5px] leading-relaxed flex flex-col gap-2 custom-scrollbar"
              style={{ backgroundColor: '#100D0E', border: `1px solid ${COLORS.surfaceBorder}` }}
            >
              {filteredLogs.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-center text-[11.5px]" style={{ color: COLORS.textMuted }}>
                  {logs.length === 0 ? 'No diagnostic log entries yet.' : 'No logs match your filter.'}
                </div>
              ) : (
                filteredLogs.map((entry) => (
                  <div key={entry.id} className="break-words">
                    <span className="tabular-nums mr-2" style={{ color: '#6E6061' }}>
                      {entry.time}
                    </span>
                    <span className="font-bold mr-2" style={{ color: tagColor(entry.tag) }}>
                      [{entry.tag}]
                    </span>
                    <span style={{ color: '#E3D7D7' }}>{entry.msg}</span>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ============================================================================
// WINDOWS SYSTEM TRAY QUICK FLYOUT (320x420px Borderless Popover / Window)
// ============================================================================
function TrayFlyoutCard({ standalone = false }) {
  const {
    setTrayFlyoutOpen,
    connectionStatus,
    connectionError,
    sessionSeconds,
    toggleConnection,
    nodes,
    activeNode,
    connectToNode,
    downHistory,
    upHistory,
    restoreFromTray,
    pushToast,
  } = useMetro();

  const [nodePickerOpen, setNodePickerOpen] = useState(false);

  const isConnected = connectionStatus === 'connected';
  const isConnecting = connectionStatus === 'connecting';
  const isError = connectionStatus === 'error' || (!isConnected && !isConnecting && Boolean(connectionError));

  const downNow = formatThroughput(downHistory[downHistory.length - 1] || 0);
  const upNow = formatThroughput(upHistory[upHistory.length - 1] || 0);

  return (
    <div
      className="w-[320px] h-[420px] rounded-[24px] p-4 flex flex-col justify-between select-none"
      style={{
        backgroundColor: '#181415',
        border: '1px solid #352B2C',
        boxShadow: standalone
          ? 'none'
          : '0 28px 64px -12px rgba(4, 2, 3, 0.92), 0 0 0 1px rgba(244, 236, 236, 0.04) inset',
      }}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div
            className="w-7 h-7 rounded-[9px] flex items-center justify-center overflow-hidden"
            style={{ backgroundColor: '#251B1C', border: '1px solid #3D2D2E' }}
          >
            <img src={metrovpnApkIcon} alt="Metrovpn" className="w-5 h-5 object-contain" />
          </div>
          <div>
            <img src={metrovpnWordmark} alt="Metrovpn" className="h-[16px] w-auto object-contain" />
            <div
              className="flex items-center gap-1.5 text-[10.5px] mt-0.5"
              style={{ color: isError ? COLORS.coral : COLORS.textMuted }}
              title={isError && connectionError ? connectionError : undefined}
            >
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{
                  backgroundColor: isConnected ? COLORS.mint : isConnecting ? COLORS.amber : isError ? COLORS.coral : '#7B6D6E',
                }}
              />
              <span>{isConnected ? 'Protected' : isConnecting ? 'Connecting...' : isError ? 'Connection Error' : 'Disconnected'}</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => (standalone ? windowHide() : setTrayFlyoutOpen(false))}
          title="Close Tray Flyout"
          className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer hover:bg-[#2A2223]"
          style={{ color: COLORS.textMuted }}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex flex-col items-center justify-center my-1">
        <ScallopedConnectButton size={104} status={connectionStatus} onClick={toggleConnection} />
        <div
          className="mt-2 font-mono tabular-nums text-[22px] font-bold tracking-tight"
          style={{ color: isConnected ? COLORS.textPrimary : '#6E6061' }}
        >
          {isConnected ? formatTimer(sessionSeconds) : '00:00:00'}
        </div>
      </div>

      <div className="flex flex-col gap-2 relative">
        <button
          type="button"
          onClick={() => setNodePickerOpen((o) => !o)}
          className="w-full rounded-[15px] px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition-colors"
          style={{ backgroundColor: COLORS.surfaceActive, border: `1px solid ${COLORS.surfaceActiveBorder}` }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <IspBadge node={activeNode} size={24} isActive={Boolean(activeNode)} />
            <span className="text-[12px] font-semibold truncate" style={{ color: COLORS.textPrimary }}>
              {activeNode?.name || 'No Server Imported'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="font-mono tabular-nums text-[11px] font-semibold" style={{ color: COLORS.amber }}>
              {activeNode?.ping != null ? `${activeNode.ping}ms` : '—'}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${nodePickerOpen ? 'rotate-180' : ''}`}
              style={{ color: COLORS.textMuted }}
            />
          </div>
        </button>

        <AnimatePresence>
          {nodePickerOpen && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={{ duration: 0.14 }}
              className="absolute bottom-[calc(100%+6px)] left-0 right-0 max-h-[168px] overflow-y-auto rounded-[16px] p-1.5 z-50 shadow-2xl custom-scrollbar"
              style={{ backgroundColor: '#231C1D', border: '1px solid #443637' }}
            >
              {nodes.length === 0 ? (
                <div className="px-2.5 py-3 text-center text-[11px]" style={{ color: COLORS.textMuted }}>
                  No servers yet. Click Open Full App to import a server.
                </div>
              ) : (
                nodes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      connectToNode(n.id);
                      setNodePickerOpen(false);
                    }}
                    className="w-full px-2.5 py-2 rounded-[10px] flex items-center justify-between text-left text-[11.5px] cursor-pointer hover:bg-[#312728]"
                    style={{
                      backgroundColor: n.id === activeNode?.id ? COLORS.surfaceActive : 'transparent',
                      color: COLORS.textPrimary,
                    }}
                  >
                    <span className="truncate font-medium pr-2">{n.name}</span>
                    <span className="font-mono tabular-nums text-[10.5px]" style={{ color: COLORS.amber }}>
                      {n.ping != null ? `${n.ping}ms` : '—'}
                    </span>
                  </button>
                ))
              )}
            </motion.div>
          )}
        </AnimatePresence>

        <div className="grid grid-cols-2 gap-2">
          <div
            className="rounded-[12px] px-2.5 py-2 flex items-center justify-between"
            style={{ backgroundColor: '#120F10', border: `1px solid ${COLORS.surfaceBorder}` }}
          >
            <ArrowDown className="w-3.5 h-3.5" style={{ color: COLORS.coral }} />
            <span className="font-mono tabular-nums text-[11.5px] font-semibold" style={{ color: COLORS.textPrimary }}>
              {downNow.value}{' '}
              <span className="text-[10px]" style={{ color: COLORS.textMuted }}>
                {downNow.unit}
              </span>
            </span>
          </div>
          <div
            className="rounded-[12px] px-2.5 py-2 flex items-center justify-between"
            style={{ backgroundColor: '#120F10', border: `1px solid ${COLORS.surfaceBorder}` }}
          >
            <ArrowUp className="w-3.5 h-3.5" style={{ color: COLORS.amber }} />
            <span className="font-mono tabular-nums text-[11.5px] font-semibold" style={{ color: COLORS.textPrimary }}>
              {upNow.value}{' '}
              <span className="text-[10px]" style={{ color: COLORS.textMuted }}>
                {upNow.unit}
              </span>
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-[1fr_auto] gap-2 pt-2 border-t" style={{ borderColor: '#2A2223' }}>
        <motion.button
          whileTap={{ scale: 0.96 }}
          onClick={async () => {
            await restoreFromTray();
            if (!standalone) setTrayFlyoutOpen(false);
          }}
          className="h-[34px] rounded-full text-[12px] font-semibold cursor-pointer"
          style={{ backgroundColor: COLORS.taupe, color: COLORS.textPrimary, border: '1px solid #634947' }}
        >
          Open Full App
        </motion.button>
        <motion.button
          whileTap={{ scale: 0.96 }}
          onClick={async () => {
            if (IN_TAURI) {
              await invokeCmd('quit_app');
            } else {
              setTrayFlyoutOpen(false);
              pushToast('Metrovpn background service stopped', 'neutral');
            }
          }}
          className="h-[34px] px-4 rounded-full text-[12px] font-semibold cursor-pointer hover:bg-[#3A1A1C]"
          style={{ backgroundColor: '#241D1E', border: `1px solid ${COLORS.surfaceBorder}`, color: COLORS.coral }}
        >
          Quit
        </motion.button>
      </div>
    </div>
  );
}

function WindowsTrayFlyout() {
  const { trayFlyoutOpen } = useMetro();
  return (
    <AnimatePresence>
      {trayFlyoutOpen && (
        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.95 }}
          transition={SPRING}
          className="fixed bottom-[54px] right-4 z-50"
        >
          <TrayFlyoutCard standalone={false} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ============================================================================
// AUTO UPDATE DIALOG MODAL (Download & Install with Live Progress Bar)
// ============================================================================
function AutoUpdateModal() {
  const {
    updateModalOpen,
    setUpdateModalOpen,
    updateInfo,
    downloadingUpdate,
    updateDownloadProgress,
    downloadAndInstallUpdate,
  } = useMetro();

  if (!updateInfo) return null;
  const pct = updateDownloadProgress?.percent || 0;
  const dlMb = ((updateDownloadProgress?.downloadedBytes || 0) / (1024 * 1024)).toFixed(1);
  const totMb =
    (updateDownloadProgress?.totalBytes || 0) > 0
      ? `/ ${((updateDownloadProgress?.totalBytes || 0) / (1024 * 1024)).toFixed(1)} MB`
      : 'MB';
  const hasError = !downloadingUpdate && updateDownloadProgress?.phase === 'error' && updateDownloadProgress?.error;
  const canDismiss = !downloadingUpdate && !updateInfo.mandatory;

  return (
    <AnimatePresence>
      {updateModalOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(10, 8, 9, 0.80)', backdropFilter: 'blur(6px)' }}
          onClick={() => canDismiss && setUpdateModalOpen(false)}
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0, y: 12 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0, y: 10 }}
            transition={{ duration: 0.15 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[390px] rounded-[22px] p-4 flex flex-col gap-3 shadow-2xl"
            style={{ backgroundColor: COLORS.surface, border: `1.5px solid ${COLORS.coral}` }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div
                  className="w-10 h-10 rounded-[14px] flex items-center justify-center shrink-0"
                  style={{ backgroundColor: '#2D1A1C', border: '1px solid #592C30' }}
                >
                  <Download className="w-5 h-5" style={{ color: COLORS.coral }} />
                </div>
                <div>
                  <span
                    className="px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase tracking-wider"
                    style={{ backgroundColor: COLORS.amberBg, color: COLORS.amber }}
                  >
                    {updateInfo.mandatory ? `Required Update • v${updateInfo.latestVersion}` : `Auto Update • v${updateInfo.latestVersion}`}
                  </span>
                  <h3 className="font-jakarta font-bold text-[15px] mt-0.5" style={{ color: COLORS.textPrimary }}>
                    {updateInfo.title || 'New Update Available'}
                  </h3>
                </div>
              </div>
              {canDismiss && (
                <button
                  type="button"
                  onClick={() => setUpdateModalOpen(false)}
                  className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer hover:bg-[#2A2223]"
                  style={{ color: COLORS.textMuted }}
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div
              className="rounded-[14px] p-3 text-[11.5px] leading-relaxed max-h-[140px] overflow-y-auto custom-scrollbar"
              style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${COLORS.surfaceBorder}`, color: '#D6C6C6' }}
            >
              {updateInfo.message || `Metrovpn v${updateInfo.latestVersion} is ready to download and install automatically.`}
            </div>

            {downloadingUpdate && (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                  <span className="truncate pr-2" style={{ color: COLORS.amber }}>
                    {updateDownloadProgress?.phase === 'launching'
                      ? 'Closing Metrovpn & launching updater...'
                      : `Downloading ${updateInfo.assetName || 'Update'}...`}
                  </span>
                  <span className="shrink-0" style={{ color: COLORS.textPrimary }}>
                    {pct}% ({dlMb} {totMb})
                  </span>
                </div>
                <div className="w-full h-2 rounded-full overflow-hidden" style={{ backgroundColor: '#2E2627' }}>
                  <div
                    className="h-full rounded-full transition-all duration-200"
                    style={{ width: `${pct}%`, backgroundColor: COLORS.coral }}
                  />
                </div>
              </div>
            )}

            {hasError && (
              <div
                className="rounded-[12px] p-2.5 text-[11px] leading-snug flex items-start gap-2"
                style={{ backgroundColor: 'rgba(155, 10, 18, 0.22)', border: '1px solid rgba(255, 115, 105, 0.45)', color: '#FFD2CE' }}
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: COLORS.coral }} />
                <div className="min-w-0 break-words">
                  <div className="font-semibold">Auto-update error</div>
                  <div className="opacity-90 mt-0.5">{updateDownloadProgress.error}</div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              {!downloadingUpdate ? (
                <button
                  type="button"
                  onClick={() => openExternalUrl(updateInfo.releaseUrl || 'https://github.com/Metro-dens/MetroVPN-for-Windows/releases')}
                  className="h-[34px] px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer hover:bg-[#272021]"
                  style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${COLORS.surfaceBorder}`, color: COLORS.coral }}
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>GitHub</span>
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                {canDismiss && (
                  <button
                    type="button"
                    onClick={() => setUpdateModalOpen(false)}
                    className="h-[34px] px-3.5 rounded-full text-[11.5px] font-semibold cursor-pointer hover:bg-[#272021]"
                    style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${COLORS.surfaceBorder}`, color: COLORS.textMuted }}
                  >
                    Later
                  </button>
                )}
                <button
                  type="button"
                  onClick={downloadAndInstallUpdate}
                  disabled={downloadingUpdate}
                  className="h-[34px] px-4 rounded-full text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-70"
                  style={{ backgroundColor: COLORS.crimson, color: COLORS.textPrimary, border: '1px solid #BC1F27' }}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {downloadingUpdate
                      ? updateDownloadProgress?.phase === 'launching'
                        ? 'Launching...'
                        : 'Downloading...'
                      : hasError
                        ? 'Retry Update'
                        : 'Download & Install Now'}
                  </span>
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ============================================================================
// OPEN SOURCE LICENSES & THIRD-PARTY NOTICES MODAL
// ============================================================================
function LicensesModal() {
  const { licensesModalOpen, setLicensesModalOpen } = useMetro();

  return (
    <AnimatePresence>
      {licensesModalOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(10, 8, 9, 0.82)', backdropFilter: 'blur(6px)' }}
          onClick={() => setLicensesModalOpen(false)}
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0, y: 10 }}
            transition={{ duration: 0.15 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[430px] max-h-[520px] rounded-[22px] p-4 flex flex-col gap-3 shadow-2xl"
            style={{ backgroundColor: COLORS.surface, border: `1px solid ${COLORS.surfaceBorder}` }}
          >
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5">
                <div
                  className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0"
                  style={{ backgroundColor: '#2D1A1C', border: '1px solid #592C30' }}
                >
                  <Scale className="w-4 h-4" style={{ color: COLORS.amber }} />
                </div>
                <div>
                  <h3 className="font-jakarta font-bold text-[14.5px]" style={{ color: COLORS.textPrimary }}>
                    Open Source Licenses
                  </h3>
                  <p className="text-[10.5px]" style={{ color: COLORS.textMuted }}>
                    Third-party attributions &amp; source code notices
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLicensesModalOpen(false)}
                className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer hover:bg-[#2A2223]"
                style={{ color: COLORS.textMuted }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col gap-2 pr-0.5">
              {OPEN_SOURCE_LICENSES.map((item) => (
                <div
                  key={item.name}
                  className="rounded-[14px] p-3 flex flex-col gap-1"
                  style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${COLORS.surfaceBorder}` }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-jakarta font-bold text-[12px] truncate" style={{ color: COLORS.textPrimary }}>
                      {item.name}
                    </span>
                    <span
                      className="px-2 py-0.5 rounded-full text-[9.5px] font-bold shrink-0"
                      style={{ backgroundColor: '#2D2122', color: COLORS.amber }}
                    >
                      {item.license}
                    </span>
                  </div>
                  <div className="text-[10.5px] font-mono" style={{ color: COLORS.mint }}>
                    {item.version} • {item.copyright}
                  </div>
                  <p className="text-[10.5px] leading-relaxed" style={{ color: COLORS.textMuted }}>
                    {item.note}
                  </p>
                  <button
                    type="button"
                    onClick={() => openExternalUrl(item.url)}
                    className="self-start mt-0.5 inline-flex items-center gap-1 text-[10.5px] font-semibold cursor-pointer hover:underline"
                    style={{ color: COLORS.coral }}
                  >
                    <span>Source &amp; License</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 shrink-0">
              <button
                type="button"
                onClick={() => openExternalUrl('https://github.com/Metro-dens/MetroVPN-for-Windows/blob/main/THIRD-PARTY-LICENSES.md')}
                className="h-[32px] px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#272021]"
                style={{ backgroundColor: COLORS.obsidian, border: `1px solid ${COLORS.surfaceBorder}`, color: COLORS.coral }}
              >
                <ExternalLink className="w-3 h-3" />
                <span>THIRD-PARTY-LICENSES.md</span>
              </button>
              <button
                type="button"
                onClick={() => setLicensesModalOpen(false)}
                className="h-[32px] px-4 rounded-full text-[11.5px] font-semibold cursor-pointer"
                style={{ backgroundColor: COLORS.crimson, color: COLORS.textPrimary }}
              >
                Close
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ============================================================================
// DESKTOP STAGE / MAIN APPLICATION SHELL
// ============================================================================
function DesktopStage() {
  const {
    activeRoute,
    windowMinimizedToTray,
    restoreFromTray,
    trayFlyoutOpen,
    setTrayFlyoutOpen,
    connectionStatus,
    sessionSeconds,
  } = useMetro();

  const renderScreen = () => {
    switch (activeRoute) {
      case 'home':
        return <HomeScreen />;
      case 'servers':
        return <ServersScreen />;
      case 'speed':
        return <SpeedScreen />;
      case 'settings':
        return <SettingsScreen />;
      default:
        return <HomeScreen />;
    }
  };

  const ambientBackground =
    connectionStatus === 'connected'
      ? 'radial-gradient(circle at 62% 28%, rgba(109, 213, 176, 0.16) 0%, transparent 52%), radial-gradient(circle at 18% 82%, rgba(155, 10, 18, 0.22) 0%, transparent 54%), radial-gradient(circle at 86% 86%, rgba(230, 194, 128, 0.09) 0%, transparent 45%), #0D090A'
      : 'radial-gradient(circle at 58% 24%, rgba(190, 22, 34, 0.22) 0%, transparent 54%), radial-gradient(circle at 16% 78%, rgba(120, 22, 28, 0.16) 0%, transparent 50%), radial-gradient(circle at 88% 85%, rgba(230, 194, 128, 0.08) 0%, transparent 42%), #0D090A';

  if (IN_TAURI) {
    return (
      <div
        className="w-screen h-screen relative flex flex-col overflow-hidden"
        style={{
          background: ambientBackground,
          border: `1px solid ${COLORS.surfaceBorder}`,
        }}
      >
        <Titlebar />
        <div className="flex-1 flex gap-2.5 p-2.5 min-h-0 overflow-hidden relative z-10">
          <NavigationRail />
          <main className="flex-1 min-w-0 h-full overflow-y-auto overflow-x-hidden pr-0.5 custom-scrollbar">
            <AnimatePresence mode="wait">{renderScreen()}</AnimatePresence>
          </main>
        </div>
        <AddConfigModal />
        <QrScannerModal />
        <WindowsAppsModal />
        <AdminElevationModal />
        <OnboardingGuideModal />
        <AutoUpdateModal />
        <LicensesModal />
        <NodeUtilityModals />
        <XrayLogsDrawer />
      </div>
    );
  }

  return (
    <div
      className="min-h-screen w-full flex flex-col items-center justify-center relative transition-all duration-300 p-3 sm:p-6 pb-14"
      style={{
        backgroundColor: COLORS.stage,
        backgroundImage:
          'radial-gradient(circle at 20% 18%, rgba(89, 44, 44, 0.18) 0%, transparent 46%), radial-gradient(circle at 82% 84%, rgba(58, 47, 27, 0.14) 0%, transparent 42%)',
      }}
    >
      <AnimatePresence mode="wait">
        {!windowMinimizedToTray ? (
          <motion.div
            key="main-desktop-window"
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 30 }}
            transition={{ duration: 0.16 }}
            className="relative flex flex-col overflow-hidden w-full max-w-[520px] h-[620px] max-h-[calc(100vh-70px)] rounded-[14px]"
            style={{
              background: ambientBackground,
              border: `1px solid ${COLORS.surfaceBorder}`,
              boxShadow: '0 36px 90px -18px rgba(4, 2, 3, 0.88), 0 0 0 1px rgba(255, 228, 226, 0.08) inset',
            }}
          >
            <Titlebar />
            <div className="flex-1 flex gap-2.5 p-2.5 min-h-0 overflow-hidden relative z-10">
              <NavigationRail />
              <main className="flex-1 min-w-0 h-full overflow-y-auto overflow-x-hidden pr-0.5 custom-scrollbar">
                <AnimatePresence mode="wait">{renderScreen()}</AnimatePresence>
              </main>
            </div>
            <AddConfigModal />
            <QrScannerModal />
            <WindowsAppsModal />
            <AdminElevationModal />
            <OnboardingGuideModal />
            <AutoUpdateModal />
            <LicensesModal />
            <NodeUtilityModals />
            <XrayLogsDrawer />
          </motion.div>
        ) : (
          <motion.div
            key="minimized-placeholder"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={SPRING}
            className="rounded-[24px] px-7 py-6 flex flex-col items-center text-center gap-3 max-w-[380px]"
            style={GLASS_CARD}
          >
            <div
              className="w-12 h-12 rounded-[16px] flex items-center justify-center"
              style={{ backgroundColor: 'rgba(42, 26, 28, 0.78)', border: '1px solid rgba(255, 160, 150, 0.25)' }}
            >
              <WolfEmblem className="w-7 h-7" />
            </div>
            <h2 className="font-jakarta font-bold text-[16px]" style={{ color: COLORS.textPrimary }}>
              Metrovpn is running in System Tray
            </h2>
            <motion.button
              whileTap={{ scale: 0.96 }}
              transition={SPRING}
              onClick={restoreFromTray}
              className="mt-1 h-[38px] px-5 rounded-full text-[13px] font-semibold cursor-pointer"
              style={{ backgroundColor: COLORS.crimson, color: COLORS.textPrimary }}
            >
              Restore Main Window
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>

      <WindowsTrayFlyout />

      <div className="fixed bottom-3 right-4 z-40 flex items-center gap-2">
        {windowMinimizedToTray && (
          <motion.button
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            whileTap={{ scale: 0.96 }}
            onClick={restoreFromTray}
            className="h-[34px] px-3.5 rounded-full flex items-center gap-2 text-[11.5px] font-semibold cursor-pointer shadow-lg"
            style={{ ...GLASS_CARD, color: COLORS.textPrimary }}
          >
            <Monitor className="w-3.5 h-3.5" style={{ color: COLORS.coral }} />
            <span>Open Window</span>
          </motion.button>
        )}

        <motion.button
          whileTap={{ scale: 0.96 }}
          transition={SPRING}
          onClick={() => setTrayFlyoutOpen((v) => !v)}
          className="h-[34px] px-3.5 rounded-full flex items-center gap-2.5 cursor-pointer shadow-xl select-none"
          style={
            trayFlyoutOpen
              ? { ...GLASS_ACTIVE, color: COLORS.textPrimary }
              : { ...GLASS_CARD, color: COLORS.textPrimary }
          }
        >
          <div className="relative flex items-center justify-center">
            <WolfEmblem className="w-4 h-4" />
            <span
              className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-[#1B1718]"
              style={{
                backgroundColor:
                  connectionStatus === 'connected' ? COLORS.mint : connectionStatus === 'connecting' ? COLORS.amber : '#7B6D6E',
              }}
            />
          </div>
          <span className="font-jakarta font-semibold text-[11.5px]">Metrovpn Tray</span>
          <span className="font-mono tabular-nums text-[11px]" style={{ color: COLORS.textMuted }}>
            {connectionStatus === 'connected' ? formatTimer(sessionSeconds) : 'Offline'}
          </span>
        </motion.button>
      </div>
    </div>
  );
}

// ============================================================================
// DEFAULT EXPORT APP WITH ERROR BOUNDARY
// ============================================================================
class MetroErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div
          className="w-screen h-screen flex flex-col items-center justify-center p-6 text-center"
          style={{ backgroundColor: '#141112', color: '#F4ECEC' }}
        >
          <div
            className="max-w-[480px] rounded-[22px] p-6"
            style={{ backgroundColor: '#1E191A', border: '1px solid #4A2B2D' }}
          >
            <h2 className="text-[18px] font-bold mb-2">Metrovpn encountered a UI error</h2>
            <p className="text-[12.5px] font-mono break-all mb-4" style={{ color: '#FFB4AB' }}>
              {String(this.state.error?.message || this.state.error)}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2 rounded-full text-[12.5px] font-semibold cursor-pointer"
              style={{ backgroundColor: '#9B0A12', color: '#F4ECEC' }}
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const isTray = isTrayWindowMode();
  const isSnip = isSnipWindowMode();

  return (
    <>
      <style>{`
        body {
          margin: 0;
          background-color: ${isTray ? 'transparent' : '#0A0708'};
          font-family: 'Segoe UI Variable Text', 'Segoe UI Variable', 'Segoe UI', -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
          color: #F4ECEC;
          -webkit-font-smoothing: antialiased;
          -moz-osx-font-smoothing: grayscale;
        }

        .font-jakarta {
          font-family: 'Segoe UI Variable Display', 'Segoe UI Variable', 'Segoe UI', system-ui, sans-serif;
        }

        .font-mono {
          font-family: 'Cascadia Mono', 'Cascadia Code', 'Consolas', ui-monospace, SFMono-Regular, monospace;
        }

        .tabular-nums {
          font-variant-numeric: tabular-nums;
        }

        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
          height: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(255, 224, 222, 0.14);
          border-radius: 999px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: rgba(255, 84, 73, 0.42);
        }
      `}</style>

      <MetroErrorBoundary>
        {isSnip ? (
          <SnipOverlayView />
        ) : (
          <MetroProvider isTray={isTray}>
            {isTray ? (
              <div className="w-[320px] h-[420px] overflow-hidden bg-transparent">
                <TrayFlyoutCard standalone={true} />
              </div>
            ) : (
              <DesktopStage />
            )}
          </MetroProvider>
        )}
      </MetroErrorBoundary>
    </>
  );
}
