# TwinDesk plugins. GPL-3.0, see LICENSE. By icariantk.
# Neko's window on Linux: a small click-through window that draws the cat (GTK 3 through X11, or Xwayland on a
# Wayland desktop), above every window or (level desktop) on the desktop: kept below every window. Run with
# python3. Talks to the plugin through stdin / stdout, one JSON object per line:
#   in:  cfg {sheet, scale, speed, level: top|desktop} | show {x, y} | hide | chase | stay | goto {x, y, side, id} | quit
#   out: ready {screens} | cfgd {size} | cur {x, y, vis} | screens {screens} | arrived {id} | error {msg}
#        | note {msg} (what it can't do well here: it still runs)
# Where the pointer is: on KDE Plasma (Wayland) a small KWin script sends it over D-Bus (loaded while this runs,
# unloaded when it stops); on X11 it's read directly. A Wayland desktop other than KDE can't tell other programs
# where the pointer is: the cat then sees it only over X11 windows.
# Timing: a tick 60 times a second moves the cat by the time gone by (its speed is per second, whatever the
# rate); its pictures change 10 times a second, as in the original Neko.
# Moving the window: straight on its X window (Gdk.Window.move): Gtk.Window.move waits for the X server to
# confirm each move before it sends the next. Above every window it says it's a drag icon (DND): a picture that
# follows the pointer, which desktops draw where it is. As a notification, KDE's Sliding notifications effect
# slid it to each new place, so it trailed behind the cat and drifted after it when it stopped.
# On the desktop it's a window the desktop manages, asked to stay below the others (keep below): every window
# covers it. Changing level makes the window again (a drag icon can't be kept below).
import json
import math
import os
import random
import signal
import sys
import tempfile
import warnings

os.environ.setdefault('GDK_BACKEND', 'x11')


def send(o):
    try:
        sys.stdout.write(json.dumps(o) + '\n')
        sys.stdout.flush()
    except Exception:
        pass


try:
    import gi
    # PyGObject's deprecation warnings aren't errors: kept out of what the plugin reads when the window stops.
    try:
        warnings.simplefilter('ignore', gi.PyGIDeprecationWarning)
    except Exception:
        pass
    gi.require_version('Gtk', '3.0')
    gi.require_version('Gdk', '3.0')
    gi.require_version('GdkPixbuf', '2.0')
    from gi.repository import Gtk, Gdk, GdkPixbuf, GLib, Gio
    import cairo
except Exception as e:  # say what's missing, in words
    send({'ev': 'error', 'msg': 'Python 3 with GTK 3 (PyGObject) and pycairo is needed: ' + str(e)})
    sys.stderr.write('Python 3 with GTK 3 (PyGObject) and pycairo is needed: ' + str(e) + '\n')
    sys.exit(1)

try:
    gi.require_version('GLibUnix', '2.0')
    from gi.repository import GLibUnix
except Exception:
    GLibUnix = None

TICK_MS = 16      # how often the cat moves
STEP_MS = 100.0   # how often its picture changes
CUR_MS = 30.0     # how often the pointer is told to the plugin, at most
LAG_PX = 16       # a window further than this from where the cat is: said, once in a while
LOW_MS = 1000.0   # on the desktop: how often it asks again to be kept below

SETS = {
    'idle': [3, 3],
    'alert': [7, 3],
    'scratchSelf': [5, 0, 6, 0, 7, 0],
    'scratchWallN': [0, 0, 0, 1],
    'scratchWallS': [7, 1, 6, 2],
    'scratchWallE': [2, 2, 2, 3],
    'scratchWallW': [4, 0, 4, 1],
    'tired': [3, 2],
    'sleeping': [2, 0, 2, 1],
    'N': [1, 2, 1, 3],
    'NE': [0, 2, 0, 3],
    'E': [3, 0, 3, 1],
    'SE': [5, 1, 5, 2],
    'S': [6, 3, 7, 2],
    'SW': [5, 3, 6, 1],
    'W': [4, 2, 4, 3],
    'NW': [1, 0, 1, 1],
}

WALL = {'left': 'scratchWallW', 'top': 'scratchWallN', 'bottom': 'scratchWallS'}

KWIN_XML = ("<node><interface name='org.twindesk.Neko'>"
            "<method name='Pos'><arg type='s' name='p' direction='in'/></method>"
            "</interface></node>")


def now_ms():
    return GLib.get_monotonic_time() / 1000.0


def on_signal(signum, fn):
    """fn on a Unix signal, in GTK's loop: GLibUnix.signal_add in newer PyGObject, GLib.unix_signal_add before."""
    for add in (getattr(GLibUnix, 'signal_add', None) if GLibUnix else None, getattr(GLib, 'unix_signal_add', None)):
        if add is None:
            continue
        try:
            add(GLib.PRIORITY_DEFAULT, signum, fn)
            return
        except Exception:
            continue
    signal.signal(signum, lambda *_: GLib.idle_add(fn))


def dir_of(dx, dy, dist):
    d = ''
    if dy / dist > 0.5:
        d += 'N'
    if dy / dist < -0.5:
        d += 'S'
    if dx / dist > 0.5:
        d += 'W'
    if dx / dist < -0.5:
        d += 'E'
    return d or 'E'


class Pointer:
    """Where the pointer is, in desktop points."""

    def __init__(self):
        self.x = None
        self.y = None
        self.kwin = False
        self.note = ''
        self.bus = None
        self.plugin = 'twindesk-neko-%d' % os.getpid()
        self.script = None
        self.reg = 0
        self.own = 0
        desktop = os.environ.get('XDG_CURRENT_DESKTOP', '')
        wayland = os.environ.get('XDG_SESSION_TYPE', '') == 'wayland' or bool(os.environ.get('WAYLAND_DISPLAY'))
        if wayland and 'KDE' in desktop.upper():
            try:
                self.start_kwin()
                self.kwin = True
            except Exception as e:
                self.stop_kwin()
                self.note = 'KWin didn’t take the script that tells the cat where the pointer is (' + str(e) + '): it sees the pointer only over X11 windows.'
        elif wayland:
            self.note = 'this Wayland desktop doesn’t tell other programs where the pointer is: the cat sees it only over X11 windows.'

    def start_kwin(self):
        self.bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        name = 'org.twindesk.Neko.p%d' % os.getpid()
        node = Gio.DBusNodeInfo.new_for_xml(KWIN_XML)
        self.reg = self.bus.register_object('/Neko', node.interfaces[0], self.on_call, None, None)
        self.own = Gio.bus_own_name_on_connection(self.bus, name, Gio.BusNameOwnerFlags.NONE, None, None)
        js = ('function send() { var p = workspace.cursorPos; '
              'callDBus("%s", "/Neko", "org.twindesk.Neko", "Pos", "" + Math.round(p.x) + "," + Math.round(p.y)); }\n'
              'workspace.cursorPosChanged.connect(send);\nsend();\n') % name
        folder = os.environ.get('XDG_RUNTIME_DIR') or tempfile.gettempdir()
        fd, self.script = tempfile.mkstemp(prefix='twindesk-neko-', suffix='.js', dir=folder)
        with os.fdopen(fd, 'w') as f:
            f.write(js)
        self.kw('/Scripting', 'org.kde.kwin.Scripting', 'unloadScript', GLib.Variant('(s)', (self.plugin,)), None)
        sid = self.kw('/Scripting', 'org.kde.kwin.Scripting', 'loadScript',
                      GLib.Variant('(ss)', (self.script, self.plugin)), GLib.VariantType('(i)')).unpack()[0]
        if sid < 0:
            raise Exception('loadScript said ' + str(sid))
        try:
            self.kw('/Scripting/Script%d' % sid, 'org.kde.kwin.Script', 'run', None, None)
        except Exception:
            self.kw('/%d' % sid, 'org.kde.kwin.Script', 'run', None, None)  # Plasma 5

    def kw(self, path, iface, method, args, rtype):
        return self.bus.call_sync('org.kde.KWin', path, iface, method, args, rtype, Gio.DBusCallFlags.NONE, 3000, None)

    def on_call(self, conn, sender, path, iface, method, params, inv):
        try:
            sx, sy = params.unpack()[0].split(',')
            self.x, self.y = int(float(sx)), int(float(sy))
        except Exception:
            pass
        inv.return_value(None)

    def position(self):
        if self.kwin and self.x is not None:
            return self.x, self.y
        try:
            dev = Gdk.Display.get_default().get_default_seat().get_pointer()
            _, x, y = dev.get_position()
            return x, y
        except Exception:
            return None

    def stop_kwin(self):
        if self.bus is not None:
            try:
                self.kw('/Scripting', 'org.kde.kwin.Scripting', 'unloadScript', GLib.Variant('(s)', (self.plugin,)), None)
            except Exception:
                pass
            if self.reg:
                try:
                    self.bus.unregister_object(self.reg)
                except Exception:
                    pass
            if self.own:
                try:
                    Gio.bus_unown_name(self.own)
                except Exception:
                    pass
        if self.script:
            try:
                os.unlink(self.script)
            except Exception:
                pass
            self.script = None
        self.reg = 0
        self.own = 0


class Cat:
    def __init__(self):
        self.pointer = Pointer()
        self.sheet = None
        self.tile_w = 32
        self.tile_h = 32
        self.frames = {}
        self.cur = None
        self.size = 48
        self.scale = 1.5
        self.speed = 10.0
        self.level = 'top'
        self.x = 200.0
        self.y = 200.0
        self.shown = False
        self.walking = False
        self.walk_dir = ''
        self.mode = 'stay'
        self.gx = 0.0
        self.gy = 0.0
        self.gside = 'right'
        self.gid = ''
        self.arrive_frames = 0
        self.frame_count = 0
        self.idle_time = 0
        self.idle_frame = 0
        self.idle_anim = None
        self.ptr = None
        self.sent = None
        self.sent_at = -1000.0
        self.placed = None
        self.lag_said = -60000.0
        self.low_at = 0.0
        self.buf = b''
        self.done = False

        self.win = self.make_window(self.level)

        GLib.io_add_watch(sys.stdin.fileno(), GLib.PRIORITY_DEFAULT, GLib.IO_IN | GLib.IO_HUP | GLib.IO_ERR, self.on_stdin)
        on_signal(signal.SIGTERM, self.quit)
        on_signal(signal.SIGINT, self.quit)
        self.scr = self.screens()
        self.screens_sig = json.dumps(self.scr)
        self.last_t = now_ms()
        self.slow_at = self.last_t
        self.step_acc = 0.0
        GLib.timeout_add(TICK_MS, self.on_tick)
        send({'ev': 'ready', 'screens': self.scr})
        if self.pointer.note:
            send({'ev': 'note', 'msg': self.pointer.note})

    # ---- the window ----
    def make_window(self, level):
        if level == 'desktop':
            # A window the desktop manages, kept below every other one; out of the taskbar, the pager and the
            # focus, on every virtual desktop.
            win = Gtk.Window(type=Gtk.WindowType.TOPLEVEL)
            win.set_type_hint(Gdk.WindowTypeHint.UTILITY)
            win.set_keep_below(True)
            win.set_focus_on_map(False)
            win.set_resizable(False)
            win.stick()
        else:
            win = Gtk.Window(type=Gtk.WindowType.POPUP)
            win.set_keep_above(True)
            # A drag icon: drawn where it is, never slid or faded by the desktop's effects (a notification was).
            win.set_type_hint(Gdk.WindowTypeHint.DND)
        win.set_title('Neko')
        win.set_app_paintable(True)
        win.set_decorated(False)
        win.set_skip_taskbar_hint(True)
        win.set_skip_pager_hint(True)
        win.set_accept_focus(False)
        visual = win.get_screen().get_rgba_visual()
        if visual is not None:
            win.set_visual(visual)
        win.set_default_size(self.size, self.size)
        win.resize(self.size, self.size)
        win.connect('draw', self.on_draw)
        win.connect('realize', self.click_through)
        win.connect('map', self.click_through)
        return win

    def set_level(self, level):
        """Above every window, or on the desktop: a new window for it, where the old one was."""
        if level == self.level:
            return
        self.level = level
        old = self.win
        self.win = self.make_window(level)
        self.placed = None
        try:
            old.destroy()
        except Exception:
            pass

    def keep_low(self, t):
        """On the desktop: asks again, once a second, to stay below (a window manager may forget it)."""
        if self.level != 'desktop' or not self.win.get_visible() or t - self.low_at < LOW_MS:
            return
        self.low_at = t
        gw = self.win.get_window()
        if gw is not None:
            gw.set_keep_below(True)
            gw.lower()

    def click_through(self, *_):
        try:
            self.win.input_shape_combine_region(cairo.Region())
        except Exception:
            pass

    def on_draw(self, widget, cr):
        cr.set_operator(cairo.OPERATOR_SOURCE)
        cr.set_source_rgba(0, 0, 0, 0)
        cr.paint()
        if self.cur is not None:
            cr.set_operator(cairo.OPERATOR_OVER)
            Gdk.cairo_set_source_pixbuf(cr, self.cur, 0, 0)
            cr.paint()
        return True

    def screens(self):
        out = []
        d = Gdk.Display.get_default()
        for i in range(d.get_n_monitors()):
            g = d.get_monitor(i).get_geometry()
            out.append({'x': g.x, 'y': g.y, 'w': g.width, 'h': g.height})
        return out

    def place(self):
        if not self.shown:
            self.placed = None
            if self.win.get_visible():
                self.win.hide()
            return
        at = (int(round(self.x - self.size / 2.0)), int(round(self.y - self.size / 2.0)))
        if not self.win.get_visible():
            self.placed = at
            self.win.move(at[0], at[1])
            self.win.show_all()
            self.click_through()
            if self.level == 'desktop':
                gw = self.win.get_window()
                if gw is not None:
                    gw.move(at[0], at[1])  # where the cat is, not where the desktop would put a new window
            return
        if at != self.placed:
            self.placed = at
            gw = self.win.get_window()
            if gw is not None:
                gw.move(at[0], at[1])  # straight to the X server: no waiting for the last move to be confirmed
            else:
                self.win.move(at[0], at[1])

    def check_lag(self, t):
        """Whether the window is where the cat is (the X server's word for it); said once a minute at most."""
        if not self.placed or not self.win.get_visible() or t - self.lag_said < 60000:
            return
        gw = self.win.get_window()
        if gw is None:
            return
        try:
            _, ox, oy = gw.get_origin()
        except Exception:
            return
        off = max(abs(ox - self.placed[0]), abs(oy - self.placed[1]))
        if off > LAG_PX:
            self.lag_said = t
            send({'ev': 'error', 'msg': 'the cat’s window is %d points away from where the cat is (%d,%d instead of %d,%d)'
                  % (off, ox, oy, self.placed[0], self.placed[1])})

    def set_sprite(self, name, f):
        arr = self.frames.get(name)
        if not arr:
            return
        b = arr[f % len(arr)]
        if b is not self.cur:
            self.cur = b
            self.win.queue_draw()

    # ---- commands ----
    def on_stdin(self, fd, cond):
        try:
            data = os.read(fd, 65536)
        except Exception:
            data = b''
        if not data:
            self.quit()
            return False
        self.buf += data
        while b'\n' in self.buf:
            line, self.buf = self.buf.split(b'\n', 1)
            line = line.strip()
            if not line:
                continue
            try:
                m = json.loads(line.decode('utf-8'))
            except Exception:
                continue
            try:
                self.command(m)
            except Exception as e:
                send({'ev': 'error', 'msg': str(e)})
            if self.done:
                return False
        return True

    def command(self, m):
        c = m.get('cmd')
        if c == 'cfg':
            self.scale = max(0.5, min(4.0, float(m.get('scale') or 1.5)))
            self.speed = max(2.0, min(40.0, float(m.get('speed') or 10)))
            self.set_level('desktop' if m.get('level') == 'desktop' else 'top')
            self.load_sheet(str(m.get('sheet') or ''))
            self.rebuild()
            send({'ev': 'cfgd', 'size': self.size})
        elif c == 'show':
            self.x = float(m.get('x', self.x))
            self.y = float(m.get('y', self.y))
            self.shown = True
            self.walking = False
            self.idle_time = 8
            self.idle_anim = None
            self.idle_frame = 0
            self.set_sprite('alert', 0)
            self.place()
        elif c == 'hide':
            self.shown = False
            self.walking = False
            self.mode = 'stay'
            self.place()
        elif c == 'chase':
            self.mode = 'chase'
        elif c == 'stay':
            self.mode = 'stay'
            self.walking = False
        elif c == 'goto':
            self.gx = float(m.get('x', self.x))
            self.gy = float(m.get('y', self.y))
            self.gside = str(m.get('side') or 'right')
            self.gid = str(m.get('id', ''))
            self.mode = 'goto'
            self.arrive_frames = 0
        elif c == 'quit':
            self.quit()

    def load_sheet(self, path):
        pb = GdkPixbuf.Pixbuf.new_from_file(path)
        if pb.get_width() < 8 or pb.get_height() < 4:
            raise Exception('The sprite sheet is too small: it needs 8 x 4 frames')
        if not pb.get_has_alpha():
            pb = pb.add_alpha(True, 255, 0, 255)  # magenta is see-through, as in oneko.gif
        self.sheet = pb
        self.tile_w = pb.get_width() // 8
        self.tile_h = pb.get_height() // 4

    def rebuild(self):
        mon = Gdk.Display.get_default().get_monitor(0)
        factor = mon.get_scale_factor() if mon is not None else 1
        self.size = max(16, int(round(32 * self.scale * factor)) // factor)
        self.frames = {}
        for name, v in SETS.items():
            arr = []
            for i in range(0, len(v), 2):
                sub = self.sheet.new_subpixbuf(v[i] * self.tile_w, v[i + 1] * self.tile_h, self.tile_w, self.tile_h)
                arr.append(sub.scale_simple(self.size, self.size, GdkPixbuf.InterpType.NEAREST))
            self.frames[name] = arr
        self.cur = None
        # GTK's own idea of where the window is goes with the resize: kept to where the cat is.
        at = (int(round(self.x - self.size / 2.0)), int(round(self.y - self.size / 2.0)))
        self.win.move(at[0], at[1])
        self.win.resize(self.size, self.size)
        self.win.set_size_request(self.size, self.size)
        self.set_sprite('idle', 0)
        self.placed = None
        self.place()

    # ---- each tick ----
    def on_tick(self):
        if self.done:
            return False
        t = now_ms()
        dt = min(100.0, max(0.0, t - self.last_t))
        self.last_t = t
        p = self.pointer.position()
        if p is not None:
            self.ptr = p
            if p != self.sent and t - self.sent_at >= CUR_MS:
                self.sent = p
                self.sent_at = t
                send({'ev': 'cur', 'x': int(p[0]), 'y': int(p[1]), 'vis': True})
        try:
            self.step_acc += dt
            n = 0
            while self.step_acc >= STEP_MS and n < 3:
                self.step_acc -= STEP_MS
                self.step()
                n += 1
            if self.step_acc >= STEP_MS:
                self.step_acc = 0.0
            self.walk(dt)
            if self.shown:
                self.place()
            self.keep_low(t)
        except Exception as e:
            send({'ev': 'error', 'msg': str(e)})
        if t - self.slow_at >= 2000:
            self.slow_at = t
            self.check_lag(t)
            self.scr = self.screens()
            sig = json.dumps(self.scr)
            if sig != self.screens_sig:
                self.screens_sig = sig
                send({'ev': 'screens', 'screens': self.scr})
        return True

    def target(self):
        if self.mode == 'chase':
            if self.ptr is None:
                return None
            return float(self.ptr[0]), float(self.ptr[1]), self.size * 1.5
        if self.mode == 'goto':
            return self.gx, self.gy, 0.0
        return None

    def arrive(self):
        self.mode = 'arrive'
        self.arrive_frames = 0
        self.idle_anim = None
        self.idle_frame = 0
        self.walking = False
        self.set_sprite(WALL.get(self.gside, 'scratchWallE'), 0)

    def step(self):
        """10 times a second: what the cat does, and its picture."""
        self.frame_count += 1
        if not self.shown or not self.frames:
            return
        if self.mode == 'arrive':
            self.set_sprite(WALL.get(self.gside, 'scratchWallE'), self.arrive_frames)
            self.arrive_frames += 1
            if self.arrive_frames == 8:
                send({'ev': 'arrived', 'id': self.gid})
            if self.arrive_frames >= 8:
                self.mode = 'stay'
            return
        tg = self.target()
        if tg is None:
            self.walking = False
            self.idle()
            return
        tx, ty, near = tg
        dx, dy = self.x - tx, self.y - ty
        dist = math.sqrt(dx * dx + dy * dy)
        if self.mode == 'goto' and dist <= 1:
            self.x, self.y = tx, ty
            self.arrive()
            return
        if self.mode == 'chase' and dist < near:
            self.walking = False
            self.idle()
            return
        self.idle_anim = None
        self.idle_frame = 0
        if self.idle_time > 1:
            self.walking = False
            self.set_sprite('alert', 0)
            self.idle_time = min(self.idle_time, 7) - 1
            return
        self.walking = True
        self.walk_dir = dir_of(dx, dy, dist)
        self.set_sprite(self.walk_dir, self.frame_count)

    def walk(self, dt):
        """Every tick: the cat walks as far as the time gone by takes it."""
        if not self.shown or not self.walking or dt <= 0:
            return
        tg = self.target()
        if tg is None:
            self.walking = False
            return
        tx, ty, near = tg
        dx, dy = self.x - tx, self.y - ty
        dist = math.sqrt(dx * dx + dy * dy)
        step = self.speed * self.size / 32.0 * 10.0 * dt / 1000.0  # speed: points per picture, 10 pictures a second
        if self.mode == 'goto' and dist <= max(step, 1):
            self.x, self.y = tx, ty
            self.arrive()
            return
        if self.mode == 'chase' and dist < near:
            self.walking = False
            return
        if dist < 0.001:
            return
        d = dir_of(dx, dy, dist)
        if d != self.walk_dir:
            self.walk_dir = d
            self.set_sprite(d, self.frame_count)
        step = min(step, dist)
        self.x -= dx / dist * step
        self.y -= dy / dist * step
        self.keep_on_screen()

    def screen_at(self):
        best, bd = None, None
        for r in self.scr:
            cx = min(max(self.x, r['x']), r['x'] + r['w'] - 1)
            cy = min(max(self.y, r['y']), r['y'] + r['h'] - 1)
            dd = (cx - self.x) ** 2 + (cy - self.y) ** 2
            if bd is None or dd < bd:
                best, bd = r, dd
        return best

    def keep_on_screen(self):
        r = self.screen_at()
        if r is None:
            return
        self.x = max(r['x'] + 1, min(r['x'] + r['w'] - 2, self.x))
        self.y = max(r['y'] + 1, min(r['y'] + r['h'] - 2, self.y))

    def idle(self):
        self.idle_time += 1
        if self.idle_time > 10 and self.idle_anim is None and random.randrange(200) == 0:
            opts = ['sleeping', 'scratchSelf']
            r = self.screen_at()
            if r is not None:
                near = self.size
                if self.x - r['x'] < near:
                    opts.append('scratchWallW')
                if r['x'] + r['w'] - self.x < near:
                    opts.append('scratchWallE')
                if self.y - r['y'] < near:
                    opts.append('scratchWallN')
                if r['y'] + r['h'] - self.y < near:
                    opts.append('scratchWallS')
            self.idle_anim = random.choice(opts)
        if self.idle_anim == 'sleeping':
            if self.idle_frame < 8:
                self.set_sprite('tired', 0)
            else:
                self.set_sprite('sleeping', self.idle_frame // 4)
            if self.idle_frame > 192:
                self.idle_anim = None
                self.idle_frame = 0
                return
        elif self.idle_anim is not None:
            self.set_sprite(self.idle_anim, self.idle_frame)
            if self.idle_frame > 9:
                self.idle_anim = None
                self.idle_frame = 0
                return
        else:
            self.set_sprite('idle', 0)
            return
        self.idle_frame += 1

    def quit(self, *_):
        if self.done:
            return False
        self.done = True
        self.pointer.stop_kwin()
        try:
            self.win.destroy()
        except Exception:
            pass
        Gtk.main_quit()
        return False


def main():
    if not Gtk.init_check(sys.argv)[0]:
        msg = 'GTK couldn’t open the display (DISPLAY=' + os.environ.get('DISPLAY', '') + ')'
        send({'ev': 'error', 'msg': msg})
        sys.stderr.write(msg + '\n')
        sys.exit(1)
    cat = Cat()
    try:
        Gtk.main()
    finally:
        cat.pointer.stop_kwin()


if __name__ == '__main__':
    main()
