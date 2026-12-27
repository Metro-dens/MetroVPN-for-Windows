import { invoke as tauriInvoke, isTauri } from '@tauri-apps/api/core';
import { listen as tauriListen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { readText, writeText } from '@tauri-apps/plugin-clipboard-manager';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { open as openShellUrl } from '@tauri-apps/plugin-shell';

export const IN_TAURI = isTauri();

export async function invokeCmd(cmd, args = {}) {
  if (!IN_TAURI) {
    throw new Error(`Not running inside Tauri (${cmd})`);
  }
  return tauriInvoke(cmd, args);
}

export async function listenEvent(eventName, handler) {
  if (!IN_TAURI) {
    return () => {};
  }
  return tauriListen(eventName, (event) => handler(event.payload));
}

export async function copyClipboard(text) {
  if (IN_TAURI) {
    try {
      await writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export async function readClipboard() {
  if (IN_TAURI) {
    try {
      const txt = await readText();
      return txt ?? '';
    } catch {
      // Fallback below
    }
  }
  try {
    if (navigator.clipboard && navigator.clipboard.readText) {
      return await navigator.clipboard.readText();
    }
  } catch {
    // ignore
  }
  return '';
}

export async function pickExeFile() {
  if (!IN_TAURI) return null;
  const selected = await openDialog({
    multiple: false,
    title: 'Select Windows Executable (.exe) to Bypass',
    filters: [{ name: 'Windows Applications', extensions: ['exe'] }],
  });
  return typeof selected === 'string' ? selected : null;
}

export async function savePngDialog(defaultName = 'metrovpn-qr.png') {
  if (!IN_TAURI) return null;
  const selected = await saveDialog({
    title: 'Save QR Code PNG',
    defaultPath: defaultName,
    filters: [{ name: 'PNG Image', extensions: ['png'] }],
  });
  return typeof selected === 'string' && selected.trim() ? selected : null;
}

export async function openExternalUrl(url) {
  if (IN_TAURI) {
    try {
      await openShellUrl(url);
      return true;
    } catch {
      // fallback
    }
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  }
  return false;
}

export async function windowMinimize() {
  if (!IN_TAURI) return;
  await getCurrentWindow().minimize();
}

export async function windowHide() {
  if (!IN_TAURI) return;
  await getCurrentWindow().hide();
}

export async function showMainWindowFromTray() {
  if (!IN_TAURI) return;
  const mainWin = await WebviewWindow.getByLabel('main');
  if (mainWin) {
    try {
      await mainWin.show();
    } catch {
      // ignore show failure
    }
    try {
      await mainWin.unminimize();
    } catch {
      // ignore unminimize failure so focus & tray hide still complete
    }
    try {
      await mainWin.setFocus();
    } catch {
      // ignore focus failure
    }
  }
  const cur = getCurrentWindow();
  if (cur.label === 'tray') {
    try {
      await cur.hide();
    } catch {
      // ignore hide failure
    }
  }
}

export function isTrayWindowMode() {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('window') === 'tray';
}

export function isSnipWindowMode() {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('window') === 'snip';
}
