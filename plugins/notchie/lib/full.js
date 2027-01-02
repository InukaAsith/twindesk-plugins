// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Windows fullscreen detector: distinguishes genuine fullscreen apps/games/videos from normal maximized
// windows (with auto-hide taskbar), desktop surfaces, and shell/overlay windows.
'use strict';

const childProcess = require('child_process');

const handleOf = (w) => {
  if (!w || (typeof w.isDestroyed === 'function' && w.isDestroyed()) || typeof w.getNativeWindowHandle !== 'function') return '0';
  try {
    const b = w.getNativeWindowHandle();
    return (b.length === 8 ? b.readBigInt64LE() : b.readInt32LE()).toString();
  } catch (_) {
    return '0';
  }
};

const screenPointOf = (at) => {
  if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.y) || !Number.isFinite(at.width) || !Number.isFinite(at.height)) return null;
  const dip = { x: Math.round(at.x + at.width / 2), y: Math.round(at.y + at.height / 2) };
  try {
    const { screen } = require('electron');
    if (screen && typeof screen.dipToScreenPoint === 'function') {
      const p = screen.dipToScreenPoint(dip);
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return { x: Math.round(p.x), y: Math.round(p.y) };
    }
  } catch (_) { /* test or non-Electron context */ }
  return dip;
};

const SCRIPT = (parentPid) => `$ErrorActionPreference='Stop'
$src = @'
using System;
using System.Text;
using System.Threading;
using System.Diagnostics;
using System.Runtime.InteropServices;

public static class NotchieFull {
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
  [DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int state);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(POINT pt, uint f);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool GetMonitorInfoW(IntPtr m, ref MONITORINFO mi);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextLengthW(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern uint GetWindowLongW(IntPtr h, int idx);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int val, int sz);

  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }

  public static bool IsFullscreen(long selfVal, int hasPt, int ptX, int ptY) {
    IntPtr selfHwnd = (IntPtr)selfVal;
    int quns = 0;
    int hr = SHQueryUserNotificationState(out quns);
    IntPtr fg = GetForegroundWindow();
    IntPtr root = fg != IntPtr.Zero ? GetAncestor(fg, 2) : IntPtr.Zero;
    if (root == IntPtr.Zero) root = fg;

    IntPtr selfMon = IntPtr.Zero;
    if (selfHwnd != IntPtr.Zero && IsWindow(selfHwnd)) selfMon = MonitorFromWindow(selfHwnd, 2);
    else if (hasPt != 0) {
      POINT p = new POINT(); p.X = ptX; p.Y = ptY;
      selfMon = MonitorFromPoint(p, 2);
    }

    if (hr == 0 && (quns == 2 || quns == 3 || quns == 4)) {
      if (selfMon == IntPtr.Zero || root == IntPtr.Zero) return true;
      return MonitorFromWindow(root, 2) == selfMon;
    }

    if (root == IntPtr.Zero || root == selfHwnd || !IsWindowVisible(root)) return false;

    int cloaked = 0;
    if (DwmGetWindowAttribute(root, 14, out cloaked, 4) == 0 && cloaked != 0) return false;

    IntPtr fgMon = MonitorFromWindow(root, 2);
    if (fgMon == IntPtr.Zero) return false;
    if (selfMon != IntPtr.Zero && fgMon != selfMon) return false;

    StringBuilder cls = new StringBuilder(128);
    GetClassNameW(root, cls, cls.Capacity);
    string c = cls.ToString();
    if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd" ||
        c == "NotifyIconOverflowWindow" || c == "TopLevelWindowForOverflowXamlIsland" ||
        c == "Windows.UI.Core.CoreWindow" || c == "Shell_InputSwitchTopLevelWindow" ||
        c == "Xaml_WindowedPopupClass" || c == "MultitaskingViewFrame") {
      return false;
    }
    if (c == "ApplicationFrameWindow" && GetWindowTextLengthW(root) == 0) return false;

    uint ex = GetWindowLongW(root, -20);
    if ((ex & 0x00000080u) != 0 || (ex & 0x08000000u) != 0 || (ex & 0x00000020u) != 0) return false;

    MONITORINFO mi = new MONITORINFO();
    mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
    if (!GetMonitorInfoW(fgMon, ref mi)) return false;
    RECT mr = mi.rcMonitor;

    RECT wr;
    if (!GetWindowRect(root, out wr)) return false;
    if (wr.L > mr.L || wr.T > mr.T || wr.R < mr.R || wr.B < mr.B) return false;

    uint st = GetWindowLongW(root, -16);
    bool hasCaption = (st & 0x00C00000u) == 0x00C00000u;
    bool overhangs = (wr.L < mr.L && wr.T < mr.T && wr.R > mr.R && wr.B > mr.B);
    if (IsZoomed(root) && (hasCaption || overhangs)) return false;

    RECT cr;
    if (hasCaption && GetClientRect(root, out cr)) {
      if ((cr.R - cr.L) < (mr.R - mr.L) || (cr.B - cr.T) < (mr.B - mr.T)) return false;
    }

    return true;
  }

  private static volatile bool _alive = true;

  public static void RunLoop(int ppid) {
    try { SetProcessDpiAwarenessContext((IntPtr)(-4)); } catch {}
    _alive = true;
    long selfHwnd = 0;
    int hasPt = 0, ptX = 0, ptY = 0;
    Thread reader = new Thread(() => {
      try {
        string line;
        while ((line = Console.ReadLine()) != null) {
          string t = line.Trim();
          if (t.StartsWith("pt:")) {
            string[] parts = t.Substring(3).Split(',');
            int x, y;
            if (parts.Length == 2 && int.TryParse(parts[0], out x) && int.TryParse(parts[1], out y)) {
              Volatile.Write(ref ptX, x);
              Volatile.Write(ref ptY, y);
              Volatile.Write(ref hasPt, 1);
            }
          } else {
            long v;
            if (long.TryParse(t, out v)) Interlocked.Exchange(ref selfHwnd, v);
          }
        }
      } catch {}
      _alive = false;
    });
    reader.IsBackground = true;
    reader.Start();

    int last = -1;
    int ticks = 0;
    while (_alive) {
      if ((++ticks % 10) == 0) {
        try { Process.GetProcessById(ppid); } catch { break; }
      }
      int cur = IsFullscreen(Interlocked.Read(ref selfHwnd), Volatile.Read(ref hasPt), Volatile.Read(ref ptX), Volatile.Read(ref ptY)) ? 1 : 0;
      if (cur != last) {
        last = cur;
        Console.WriteLine(cur);
        Console.Out.Flush();
      }
      Thread.Sleep(400);
    }
  }
}
'@
Add-Type -TypeDefinition $src -Language CSharp
[NotchieFull]::RunLoop(${parentPid})`;

/** Watches Windows fullscreen state without treating normal maximized windows or desktop overlays as fullscreen. */
class FullWatch {
  constructor(opts = () => {}) {
    const o = typeof opts === 'function' ? { log: opts } : (opts || {});
    this.log = o.log || (() => {});
    this.spawnFn = o.spawn || childProcess.spawn;
    this.hwnd = '0';
    this.pt = null;
    this.proc = null;
    this.cb = null;
    this.on = null;
  }

  _send(line) {
    if (this.proc && !this.proc.killed && this.proc.stdin && this.proc.stdin.writable) {
      try { this.proc.stdin.write(`${line}\n`); } catch (_) { /* restarting */ }
    }
  }

  setWindow(w) {
    this.hwnd = handleOf(w);
    this._send(this.hwnd);
  }

  setDisplay(at) {
    const p = screenPointOf(at);
    if (!p) return;
    this.pt = p;
    this._send(`pt:${p.x},${p.y}`);
  }

  watch(cb) {
    this.stop();
    this.cb = cb;
    this.on = null;
    let buf = '';
    const child = this.proc = this.spawnFn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT(process.pid)],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
    );
    child.stdout.on('data', (chunk) => {
      if (this.proc !== child) return;
      buf += chunk.toString('utf8');
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line === '0' || line === '1') {
          const next = line === '1';
          if (next !== this.on) {
            this.on = next;
            if (this.cb) this.cb(next);
          }
        }
      }
    });
    child.stderr.on('data', (d) => {
      const msg = String(d).trim();
      if (msg && this.proc === child) this.log(`fullscreen: ${msg}`);
    });
    child.on('error', (e) => {
      if (this.proc === child) this.log(`fullscreen: ${e.message}`);
    });
    child.on('exit', () => {
      if (this.proc === child) this.proc = null;
    });
    if (this.hwnd !== '0') this._send(this.hwnd);
    if (this.pt) this._send(`pt:${this.pt.x},${this.pt.y}`);
    return () => { if (this.proc === child || this.cb === cb) this.stop(); };
  }

  stop() {
    this.cb = null;
    this.on = null;
    const p = this.proc;
    this.proc = null;
    if (!p) return;
    try { if (p.stdin) p.stdin.end(); } catch (_) { /* ignore */ }
    try { p.kill(); } catch (_) { /* ignore */ }
  }
}

module.exports = { FullWatch, SCRIPT };
