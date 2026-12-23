// TwinDesk plugins. GPL-3.0, see LICENSE. By icariantk.
// Neko's window on Windows: a small click-through window that draws the cat, above every window or (level
// desktop) on the desktop: over the wallpaper and its icons, under every window.
// Talks to the plugin through stdin / stdout, one JSON object per line.
//   in:  cfg {sheet, scale, speed, level: top|desktop} | show {x, y} | hide | chase | stay | goto {x, y, side, id} | quit
//   out: ready {screens} | cfgd {size} | cur {x, y, vis} | screens {screens} | arrived {id} | error {msg}
// Written for the C# 5 compiler that PowerShell 5.1's Add-Type uses.
//
// Timing: a thread with a high-resolution waitable timer (Windows 10 1803 and later; timeBeginPeriod before that)
// asks the window's thread for a tick 60 times a second. The cat moves by the time gone by (its speed is per
// second, whatever the rate), and its pictures change 10 times a second as in the original Neko. The Windows
// Forms timer isn't used: it ticks in 15.6 ms steps and only when nothing else is waiting.
// Drawing: each picture and its place go to the screen in one call (UpdateLayeredWindow, per-pixel alpha).
// On the desktop: kept just above the window that holds the desktop's icons (SHELLDLL_DefView's, Progman or a
// WorkerW), checked 4 times a second: every other window opened or moved there covers it.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace TwinDeskNeko
{
    public class CatForm : Form
    {
        [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
        [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
        [DllImport("user32.dll")] static extern bool GetCursorInfo(ref CURSORINFO ci);
        [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
        [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
        [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
        [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
        [DllImport("user32.dll", SetLastError = true)]
        static extern bool UpdateLayeredWindow(IntPtr h, IntPtr dst, ref POINT ptDst, ref SIZE sz, IntPtr src, ref POINT ptSrc, int key, ref BLENDFUNCTION blend, int flags);
        [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc fn, IntPtr l);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowExW(IntPtr parent, IntPtr after, string cls, string title);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowW(string cls, string title);
        [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
        [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
        [DllImport("user32.dll")] static extern int GetWindowLongW(IntPtr h, int index);
        [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
        [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
        [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr obj);
        [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr obj);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateWaitableTimerExW(IntPtr attrs, string name, uint flags, uint access);
        [DllImport("kernel32.dll")] static extern bool SetWaitableTimer(IntPtr h, ref long due, int period, IntPtr fn, IntPtr arg, bool resume);
        [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
        [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
        [DllImport("winmm.dll")] static extern uint timeBeginPeriod(uint ms);
        [DllImport("winmm.dll")] static extern uint timeEndPeriod(uint ms);

        delegate bool EnumProc(IntPtr h, IntPtr l);

        [StructLayout(LayoutKind.Sequential)] struct POINT { public int X; public int Y; }
        [StructLayout(LayoutKind.Sequential)] struct SIZE { public int CX; public int CY; }
        [StructLayout(LayoutKind.Sequential)] struct CURSORINFO { public int cbSize; public int flags; public IntPtr hCursor; public POINT pt; }
        [StructLayout(LayoutKind.Sequential, Pack = 1)] struct BLENDFUNCTION { public byte BlendOp; public byte BlendFlags; public byte SourceConstantAlpha; public byte AlphaFormat; }

        const double TickMs = 1000.0 / 60.0; // how often the cat moves
        const double StepMs = 100.0;         // how often its picture changes (the original Neko's pace)
        const double CurMs = 30.0;           // how often the pointer is told to the plugin, at most
        const double LowMs = 250.0;          // on the desktop: how often its place under the windows is checked
        const uint SWP_KEEP = 0x0001 | 0x0002 | 0x0010; // no size, no move, no activate
        static readonly IntPtr HWND_TOP = IntPtr.Zero;
        static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
        static readonly IntPtr HWND_NOTOPMOST = new IntPtr(-2);

        static readonly object outLock = new object();
        static readonly Queue<Dictionary<string, string>> inbox = new Queue<Dictionary<string, string>>();
        static readonly Random rnd = new Random();
        static readonly CultureInfo IC = CultureInfo.InvariantCulture;

        static readonly Dictionary<string, int[]> Sets = new Dictionary<string, int[]>() {
            { "idle", new int[] { 3, 3 } },
            { "alert", new int[] { 7, 3 } },
            { "scratchSelf", new int[] { 5, 0, 6, 0, 7, 0 } },
            { "scratchWallN", new int[] { 0, 0, 0, 1 } },
            { "scratchWallS", new int[] { 7, 1, 6, 2 } },
            { "scratchWallE", new int[] { 2, 2, 2, 3 } },
            { "scratchWallW", new int[] { 4, 0, 4, 1 } },
            { "tired", new int[] { 3, 2 } },
            { "sleeping", new int[] { 2, 0, 2, 1 } },
            { "N", new int[] { 1, 2, 1, 3 } },
            { "NE", new int[] { 0, 2, 0, 3 } },
            { "E", new int[] { 3, 0, 3, 1 } },
            { "SE", new int[] { 5, 1, 5, 2 } },
            { "S", new int[] { 6, 3, 7, 2 } },
            { "SW", new int[] { 5, 3, 6, 1 } },
            { "W", new int[] { 4, 2, 4, 3 } },
            { "NW", new int[] { 1, 0, 1, 1 } },
        };

        readonly Dictionary<string, IntPtr[]> frames = new Dictionary<string, IntPtr[]>();
        Bitmap sheet; int tileW = 32, tileH = 32;
        IntPtr cur = IntPtr.Zero, memDC = IntPtr.Zero, drawnBmp = IntPtr.Zero;
        int drawnX = int.MinValue, drawnY = int.MinValue;
        int size = 32; double scale = 1.5, speed = 10;
        double x = 200, y = 200; bool shown, walking;
        string walkDir = "";
        string mode = "stay";
        string level = "top";
        IntPtr deskHost = IntPtr.Zero;
        double gx, gy; string gside = "right", gid = "";
        int arriveFrames, frameCount, idleTime, idleFrame;
        string idleAnim;
        int curX, curY; bool haveCur;
        int sentX = int.MinValue, sentY = int.MinValue; double sentAt = -1000;
        string screensSig = "";
        readonly Stopwatch clock = Stopwatch.StartNew();
        double lastMs, stepAcc, slowAt, lowAt;
        volatile bool running;
        int posted;
        MethodInvoker tickInvoker;

        public static void Run()
        {
            try { if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) SetProcessDPIAware(); }
            catch (Exception) { try { SetProcessDPIAware(); } catch (Exception) { } }
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += (s, e) => Send("{\"ev\":\"error\",\"msg\":" + Q(e.Exception.Message) + "}");
            Thread reader = new Thread(ReadLoop);
            reader.IsBackground = true;
            reader.Start();
            Thread ui = new Thread(() => { Application.Run(new CatForm()); });
            ui.SetApartmentState(ApartmentState.STA);
            ui.Start();
            ui.Join();
        }

        static void ReadLoop()
        {
            try
            {
                string line;
                while ((line = Console.In.ReadLine()) != null)
                {
                    Dictionary<string, string> d = Parse(line);
                    if (d.Count > 0) lock (inbox) inbox.Enqueue(d);
                }
            }
            catch (Exception) { }
            Dictionary<string, string> q = new Dictionary<string, string>();
            q["cmd"] = "quit";
            lock (inbox) inbox.Enqueue(q);
        }

        static void Send(string line)
        {
            lock (outLock)
            {
                try { Console.Out.WriteLine(line); Console.Out.Flush(); } catch (Exception) { }
            }
        }

        static string Q(string s)
        {
            StringBuilder b = new StringBuilder("\"");
            foreach (char c in s ?? "")
            {
                if (c == '"' || c == '\\') b.Append('\\').Append(c);
                else if (c < 32 || c > 126) b.Append("\\u").Append(((int)c).ToString("x4"));
                else b.Append(c);
            }
            return b.Append('"').ToString();
        }

        static Dictionary<string, string> Parse(string s)
        {
            Dictionary<string, string> d = new Dictionary<string, string>();
            int i = 0;
            while (i < s.Length)
            {
                int q = s.IndexOf('"', i);
                if (q < 0) break;
                string key = ReadStr(s, ref q);
                int colon = s.IndexOf(':', q);
                if (colon < 0) break;
                i = colon + 1;
                while (i < s.Length && char.IsWhiteSpace(s[i])) i++;
                if (i < s.Length && s[i] == '"') d[key] = ReadStr(s, ref i);
                else
                {
                    int st = i;
                    while (i < s.Length && s[i] != ',' && s[i] != '}') i++;
                    d[key] = s.Substring(st, i - st).Trim();
                }
                i++;
            }
            return d;
        }

        static string ReadStr(string s, ref int i)
        {
            StringBuilder b = new StringBuilder();
            i++;
            while (i < s.Length)
            {
                char c = s[i++];
                if (c == '"') break;
                if (c == '\\' && i < s.Length)
                {
                    char e = s[i++];
                    if (e == 'n') b.Append('\n');
                    else if (e == 't') b.Append('\t');
                    else if (e == 'u' && i + 4 <= s.Length) { b.Append((char)Convert.ToInt32(s.Substring(i, 4), 16)); i += 4; }
                    else b.Append(e);
                }
                else b.Append(c);
            }
            return b.ToString();
        }

        static string Get(Dictionary<string, string> m, string k)
        {
            string v;
            return m.TryGetValue(k, out v) ? v : "";
        }

        static double Num(Dictionary<string, string> m, string k, double def)
        {
            double v;
            return double.TryParse(Get(m, k), NumberStyles.Float, IC, out v) ? v : def;
        }

        public CatForm()
        {
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            AutoScaleMode = AutoScaleMode.None;
            Text = "Neko";
            Location = new Point(-32000, -32000);
            ClientSize = new Size(32, 32);
            tickInvoker = new MethodInvoker(OnTick);
        }

        protected override bool ShowWithoutActivation { get { return true; } }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= 0x80000 | 0x20 | 0x80 | 0x8000000; // layered, transparent to clicks, tool window, no activate
                return cp;
            }
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == 0x02E0) { m.Result = IntPtr.Zero; return; } // WM_DPICHANGED: keep its size
            if (m.Msg == 0x0021) { m.Result = (IntPtr)3; return; }   // WM_MOUSEACTIVATE: never take the focus
            base.WndProc(ref m);
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            memDC = CreateCompatibleDC(IntPtr.Zero);
            ApplyLevel();
            screensSig = ScreensJson();
            Send("{\"ev\":\"ready\",\"screens\":" + screensSig + "}");
            lastMs = clock.Elapsed.TotalMilliseconds;
            slowAt = lastMs;
            lowAt = lastMs;
            running = true;
            Thread t = new Thread(TimerLoop);
            t.IsBackground = true;
            t.Priority = ThreadPriority.AboveNormal;
            t.Start();
        }

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            running = false;
            FreeFrames();
            if (memDC != IntPtr.Zero) { DeleteDC(memDC); memDC = IntPtr.Zero; }
            base.OnFormClosed(e);
        }

        protected override void OnPaintBackground(PaintEventArgs e) { }
        protected override void OnPaint(PaintEventArgs e) { }

        // ---- above every window, or on the desktop ----
        void ApplyLevel()
        {
            if (!IsHandleCreated) return;
            if (level == "desktop")
            {
                SetWindowPos(this.Handle, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_KEEP);
                KeepLow();
            }
            else SetWindowPos(this.Handle, HWND_TOPMOST, 0, 0, 0, 0, SWP_KEEP);
        }

        // The window that holds the desktop's icons: Progman, or a WorkerW, with a SHELLDLL_DefView in it.
        IntPtr DesktopHost()
        {
            if (deskHost != IntPtr.Zero && IsWindow(deskHost) && FindWindowExW(deskHost, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero) return deskHost;
            IntPtr found = IntPtr.Zero;
            EnumWindows((h, l) =>
            {
                if (FindWindowExW(h, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero) { found = h; return false; }
                return true;
            }, IntPtr.Zero);
            if (found == IntPtr.Zero) found = FindWindowW("Progman", null);
            deskHost = found;
            return found;
        }

        // Just above the desktop's icons: under every other window.
        void KeepLow()
        {
            IntPtr host = DesktopHost();
            if (host == IntPtr.Zero) return;
            IntPtr above = GetWindow(host, 3); // GW_HWNDPREV: the window right above the desktop
            if (above == this.Handle) return;
            // Put after a topmost window, the cat would be topmost too: then the top of the ordinary windows,
            // which there are none of (the desktop is the only one).
            if (above == IntPtr.Zero || (GetWindowLongW(above, -20) & 0x8) != 0) above = HWND_TOP;
            SetWindowPos(this.Handle, above, 0, 0, 0, 0, SWP_KEEP);
        }

        // The clock: wakes up on time and asks the window's thread for a tick (one at a time: a late one isn't doubled).
        void TimerLoop()
        {
            IntPtr ht = IntPtr.Zero;
            try { ht = CreateWaitableTimerExW(IntPtr.Zero, null, 0x2, 0x1F0003); } catch (Exception) { ht = IntPtr.Zero; } // high resolution
            bool period = false;
            if (ht == IntPtr.Zero) { try { period = timeBeginPeriod(1) == 0; } catch (Exception) { } }
            Stopwatch sw = Stopwatch.StartNew();
            double next = 0;
            while (running)
            {
                next += TickMs;
                double wait = next - sw.Elapsed.TotalMilliseconds;
                if (wait < -100) { next = sw.Elapsed.TotalMilliseconds; wait = 0; } // far behind: start again from now
                if (wait > 0)
                {
                    bool waited = false;
                    if (ht != IntPtr.Zero)
                    {
                        long due = -(long)(wait * 10000.0);
                        if (SetWaitableTimer(ht, ref due, 0, IntPtr.Zero, IntPtr.Zero, false)) { WaitForSingleObject(ht, 1000); waited = true; }
                    }
                    if (!waited) Thread.Sleep(Math.Max(1, (int)Math.Round(wait)));
                }
                if (!running) break;
                if (Interlocked.CompareExchange(ref posted, 1, 0) == 0)
                {
                    try { BeginInvoke(tickInvoker); }
                    catch (Exception) { break; } // the window is gone
                }
            }
            if (ht != IntPtr.Zero) CloseHandle(ht);
            if (period) { try { timeEndPeriod(1); } catch (Exception) { } }
        }

        static string ScreensJson()
        {
            StringBuilder b = new StringBuilder("[");
            Screen[] all = Screen.AllScreens;
            for (int i = 0; i < all.Length; i++)
            {
                Rectangle r = all[i].Bounds;
                if (i > 0) b.Append(',');
                b.Append("{\"x\":").Append(r.X).Append(",\"y\":").Append(r.Y).Append(",\"w\":").Append(r.Width).Append(",\"h\":").Append(r.Height).Append('}');
            }
            return b.Append(']').ToString();
        }

        void OnTick()
        {
            Interlocked.Exchange(ref posted, 0);
            if (IsDisposed || !running) return;
            double now = clock.Elapsed.TotalMilliseconds;
            double dt = Math.Min(100.0, Math.Max(0.0, now - lastMs));
            lastMs = now;

            ReadPointer(now);
            while (true)
            {
                Dictionary<string, string> m = null;
                lock (inbox) { if (inbox.Count > 0) m = inbox.Dequeue(); }
                if (m == null) break;
                try { OnCommand(m); }
                catch (Exception ex) { Send("{\"ev\":\"error\",\"msg\":" + Q(ex.Message) + "}"); }
                if (IsDisposed || !running) return;
            }

            stepAcc += dt;
            int steps = 0;
            while (stepAcc >= StepMs && steps < 3) { stepAcc -= StepMs; Step(); steps++; }
            if (stepAcc >= StepMs) stepAcc = 0;
            Walk(dt);
            Draw();

            if (level == "desktop" && shown && now - lowAt >= LowMs)
            {
                lowAt = now;
                KeepLow();
            }
            if (now - slowAt >= 2000)
            {
                slowAt = now;
                if (shown && level != "desktop") SetWindowPos(this.Handle, HWND_TOPMOST, 0, 0, 0, 0, SWP_KEEP);
                string sig = ScreensJson();
                if (sig != screensSig) { screensSig = sig; Send("{\"ev\":\"screens\",\"screens\":" + sig + "}"); }
            }
        }

        void ReadPointer(double now)
        {
            CURSORINFO ci = new CURSORINFO();
            ci.cbSize = Marshal.SizeOf(typeof(CURSORINFO));
            if (!GetCursorInfo(ref ci)) return;
            curX = ci.pt.X; curY = ci.pt.Y; haveCur = true;
            if ((curX != sentX || curY != sentY) && now - sentAt >= CurMs)
            {
                sentX = curX; sentY = curY; sentAt = now;
                Send("{\"ev\":\"cur\",\"x\":" + curX + ",\"y\":" + curY + ",\"vis\":" + ((ci.flags & 1) != 0 ? "true" : "false") + "}");
            }
        }

        void OnCommand(Dictionary<string, string> m)
        {
            string c = Get(m, "cmd");
            if (c == "cfg")
            {
                scale = Math.Max(0.5, Math.Min(4, Num(m, "scale", 1.5)));
                speed = Math.Max(2, Math.Min(40, Num(m, "speed", 10)));
                string lv = Get(m, "level") == "desktop" ? "desktop" : "top";
                if (lv != level) { level = lv; ApplyLevel(); }
                LoadSheet(Get(m, "sheet"));
                Rebuild();
                Send("{\"ev\":\"cfgd\",\"size\":" + size + "}");
            }
            else if (c == "show")
            {
                x = Num(m, "x", x); y = Num(m, "y", y);
                shown = true; walking = false; idleTime = 8; idleAnim = null; idleFrame = 0;
                SetSprite("alert", 0);
            }
            else if (c == "hide") { shown = false; walking = false; mode = "stay"; }
            else if (c == "chase") { mode = "chase"; }
            else if (c == "stay") { mode = "stay"; walking = false; }
            else if (c == "goto")
            {
                gx = Num(m, "x", x); gy = Num(m, "y", y); gside = Get(m, "side"); gid = Get(m, "id");
                mode = "goto"; arriveFrames = 0;
            }
            else if (c == "quit") { running = false; Close(); }
        }

        void LoadSheet(string path)
        {
            Bitmap src;
            using (Bitmap f = new Bitmap(path))
            {
                src = new Bitmap(f.Width, f.Height, PixelFormat.Format32bppArgb);
                using (Graphics g = Graphics.FromImage(src))
                {
                    g.Clear(Color.Transparent);
                    g.DrawImage(f, new Rectangle(0, 0, f.Width, f.Height));
                }
            }
            for (int py = 0; py < src.Height; py++)
            {
                for (int px = 0; px < src.Width; px++)
                {
                    Color c = src.GetPixel(px, py);
                    if (c.A < 128) src.SetPixel(px, py, Color.Transparent);
                    else if (c.A < 255) src.SetPixel(px, py, Color.FromArgb(255, c.R, c.G, c.B));
                }
            }
            if (src.Width < 8 || src.Height < 4) throw new Exception("The sprite sheet is too small: it needs 8 x 4 frames");
            if (sheet != null) sheet.Dispose();
            sheet = src;
            tileW = sheet.Width / 8;
            tileH = sheet.Height / 4;
        }

        void FreeFrames()
        {
            foreach (IntPtr[] arr in frames.Values) foreach (IntPtr h in arr) if (h != IntPtr.Zero) DeleteObject(h);
            frames.Clear();
            cur = IntPtr.Zero;
            drawnBmp = IntPtr.Zero;
        }

        void Rebuild()
        {
            double dpi = 96;
            try { uint d = GetDpiForWindow(this.Handle); if (d > 0) dpi = d; } catch (Exception) { }
            size = Math.Max(16, (int)Math.Round(32 * scale * dpi / 96.0));
            FreeFrames();
            foreach (KeyValuePair<string, int[]> kv in Sets)
            {
                int n = kv.Value.Length / 2;
                IntPtr[] arr = new IntPtr[n];
                for (int i = 0; i < n; i++) arr[i] = Tile(kv.Value[2 * i], kv.Value[2 * i + 1]);
                frames[kv.Key] = arr;
            }
            SetSprite("idle", 0);
            Draw();
        }

        // One picture of the cat at its size, as a GDI bitmap with its alpha (what UpdateLayeredWindow draws).
        IntPtr Tile(int col, int row)
        {
            using (Bitmap b = new Bitmap(size, size, PixelFormat.Format32bppArgb))
            {
                using (Graphics g = Graphics.FromImage(b))
                using (ImageAttributes ia = new ImageAttributes())
                {
                    ia.SetWrapMode(WrapMode.TileFlipXY);
                    g.Clear(Color.Transparent);
                    g.CompositingMode = CompositingMode.SourceCopy;
                    g.InterpolationMode = InterpolationMode.NearestNeighbor;
                    g.PixelOffsetMode = PixelOffsetMode.Half;
                    g.DrawImage(sheet, new Rectangle(0, 0, size, size), col * tileW, row * tileH, tileW, tileH, GraphicsUnit.Pixel, ia);
                }
                return b.GetHbitmap(Color.FromArgb(0));
            }
        }

        void SetSprite(string name, int f)
        {
            IntPtr[] arr;
            if (!frames.TryGetValue(name, out arr) || arr.Length == 0) return;
            cur = arr[((f % arr.Length) + arr.Length) % arr.Length];
        }

        // The picture and its place, in one go; nothing when neither changed.
        void Draw()
        {
            if (cur == IntPtr.Zero || memDC == IntPtr.Zero || !IsHandleCreated) return;
            int px = shown ? (int)Math.Round(x - size / 2.0) : -32000;
            int py = shown ? (int)Math.Round(y - size / 2.0) : -32000;
            if (cur == drawnBmp && px == drawnX && py == drawnY) return;
            IntPtr scr = GetDC(IntPtr.Zero);
            IntPtr old = SelectObject(memDC, cur);
            POINT dst; dst.X = px; dst.Y = py;
            SIZE sz; sz.CX = size; sz.CY = size;
            POINT src; src.X = 0; src.Y = 0;
            BLENDFUNCTION bf; bf.BlendOp = 0; bf.BlendFlags = 0; bf.SourceConstantAlpha = 255; bf.AlphaFormat = 1;
            UpdateLayeredWindow(this.Handle, scr, ref dst, ref sz, memDC, ref src, 0, ref bf, 2);
            SelectObject(memDC, old);
            ReleaseDC(IntPtr.Zero, scr);
            drawnBmp = cur; drawnX = px; drawnY = py;
        }

        static string WallFor(string side)
        {
            if (side == "left") return "scratchWallW";
            if (side == "top") return "scratchWallN";
            if (side == "bottom") return "scratchWallS";
            return "scratchWallE";
        }

        static string DirOf(double dx, double dy, double dist)
        {
            string dir = "";
            if (dy / dist > 0.5) dir += "N";
            if (dy / dist < -0.5) dir += "S";
            if (dx / dist > 0.5) dir += "W";
            if (dx / dist < -0.5) dir += "E";
            return dir.Length == 0 ? "E" : dir;
        }

        bool Target(out double tx, out double ty, out double near)
        {
            tx = 0; ty = 0; near = 0;
            if (mode == "chase") { if (!haveCur) return false; tx = curX; ty = curY; near = size * 1.5; return true; }
            if (mode == "goto") { tx = gx; ty = gy; return true; }
            return false;
        }

        void Arrive()
        {
            mode = "arrive"; arriveFrames = 0; idleAnim = null; idleFrame = 0; walking = false;
            SetSprite(WallFor(gside), 0);
        }

        // 10 times a second: what the cat does, and its picture.
        void Step()
        {
            frameCount++;
            if (!shown) return;
            if (mode == "arrive")
            {
                SetSprite(WallFor(gside), arriveFrames);
                arriveFrames++;
                if (arriveFrames == 8) Send("{\"ev\":\"arrived\",\"id\":" + Q(gid) + "}");
                if (arriveFrames >= 8) mode = "stay";
                return;
            }
            double tx, ty, near;
            if (!Target(out tx, out ty, out near)) { walking = false; Idle(); return; }
            double dx = x - tx, dy = y - ty, dist = Math.Sqrt(dx * dx + dy * dy);
            if (mode == "goto" && dist <= 1) { x = tx; y = ty; Arrive(); return; }
            if (mode == "chase" && dist < near) { walking = false; Idle(); return; }
            idleAnim = null; idleFrame = 0;
            if (idleTime > 1)
            {
                walking = false;
                SetSprite("alert", 0);
                idleTime = Math.Min(idleTime, 7);
                idleTime--;
                return;
            }
            walking = true;
            walkDir = DirOf(dx, dy, dist);
            SetSprite(walkDir, frameCount);
        }

        // Every tick: the cat walks as far as the time gone by takes it.
        void Walk(double dt)
        {
            if (!shown || !walking || dt <= 0) return;
            double tx, ty, near;
            if (!Target(out tx, out ty, out near)) { walking = false; return; }
            double dx = x - tx, dy = y - ty, dist = Math.Sqrt(dx * dx + dy * dy);
            double step = speed * size / 32.0 * 10.0 * dt / 1000.0; // speed: points per picture, 10 pictures a second
            if (mode == "goto" && dist <= Math.Max(step, 1)) { x = tx; y = ty; Arrive(); return; }
            if (mode == "chase" && dist < near) { walking = false; return; }
            if (dist < 0.001) return;
            string d = DirOf(dx, dy, dist);
            if (d != walkDir) { walkDir = d; SetSprite(d, frameCount); }
            step = Math.Min(step, dist);
            x -= dx / dist * step;
            y -= dy / dist * step;
            KeepOnScreen();
        }

        void KeepOnScreen()
        {
            Point p = new Point((int)x, (int)y);
            foreach (Screen s in Screen.AllScreens) if (s.Bounds.Contains(p)) return;
            Rectangle b = Screen.FromPoint(p).Bounds;
            x = Math.Max(b.Left + 1, Math.Min(b.Right - 2, x));
            y = Math.Max(b.Top + 1, Math.Min(b.Bottom - 2, y));
        }

        void Idle()
        {
            idleTime++;
            if (idleTime > 10 && idleAnim == null && rnd.Next(200) == 0)
            {
                List<string> opts = new List<string> { "sleeping", "scratchSelf" };
                Rectangle b = Screen.FromPoint(new Point((int)x, (int)y)).Bounds;
                double near = size;
                if (x - b.Left < near) opts.Add("scratchWallW");
                if (b.Right - x < near) opts.Add("scratchWallE");
                if (y - b.Top < near) opts.Add("scratchWallN");
                if (b.Bottom - y < near) opts.Add("scratchWallS");
                idleAnim = opts[rnd.Next(opts.Count)];
            }
            if (idleAnim == "sleeping")
            {
                if (idleFrame < 8) SetSprite("tired", 0);
                else SetSprite("sleeping", idleFrame / 4);
                if (idleFrame > 192) { idleAnim = null; idleFrame = 0; return; }
            }
            else if (idleAnim != null)
            {
                SetSprite(idleAnim, idleFrame);
                if (idleFrame > 9) { idleAnim = null; idleFrame = 0; return; }
            }
            else { SetSprite("idle", 0); return; }
            idleFrame++;
        }
    }
}
