#!/usr/bin/env python3
# Bob's hands on Linux (GNOME on Wayland, Ubuntu 26.04): the same one-JSON-line-each-way protocol as hands.swift and
# hands-win.cs, in Python with the GNOME libraries every Ubuntu desktop ships (PyGObject, AT-SPI, GStreamer).
#
# Wayland doesn't let an app move the pointer, press keys or read the screen on its own, so everything goes through
# the desktop's portals, which ask you first:
#   - RemoteDesktop + ScreenCast portal: the mouse and keyboard, and the screen (one PipeWire stream). GNOME asks once
#     ("Allow remote interaction"), and the answer is remembered (restore token in ~/.bob/portal-token).
#   - GlobalShortcuts portal: hold Ctrl+Super+Space to dictate, Ctrl+Shift+Space to talk, Ctrl+Super+Escape to stop
#     him. GNOME asks once, and you can change the keys in Settings > Keyboard.
#   - AT-SPI (the accessibility bus): the buttons and fields of the window in front, pressed by name.
# His blue glow and bubble are drawn by the Electron app (no window may float over others on Wayland otherwise):
# the server keeps those ops away from here.
import base64, json, os, re, shutil, signal, subprocess, sys, tempfile, threading, time

import gi
gi.require_version('Gio', '2.0')
gi.require_version('GLib', '2.0')
from gi.repository import Gio, GLib

try:
    gi.require_version('Atspi', '2.0')
    from gi.repository import Atspi
except (ValueError, ImportError):
    Atspi = None
try:
    gi.require_version('Gst', '1.0')
    from gi.repository import Gst
    Gst.init(None)
except (ValueError, ImportError):
    Gst = None
try:
    gi.require_version('GdkPixbuf', '2.0')
    from gi.repository import GdkPixbuf
except (ValueError, ImportError):
    GdkPixbuf = None

APP_ID = 'io.github.notchling.Bob'
HOME = os.environ.get('BOB_HOME') or os.path.join(os.path.expanduser('~'), '.bob')
TOKEN_FILE = os.path.join(HOME, 'portal-token')
DESKTOP = 'org.freedesktop.portal.Desktop'
PORTAL = '/org/freedesktop/portal/desktop'


class Fail(Exception):
    pass


out_lock = threading.Lock()


def emit(obj):
    with out_lock:
        sys.stdout.write(json.dumps(obj) + '\n')
        sys.stdout.flush()


bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
SENDER = bus.get_unique_name()[1:].replace('.', '_')
_tokens = [0]


def token():
    _tokens[0] += 1
    return 'bob%d_%d' % (os.getpid(), _tokens[0])


def v(fmt, value):
    return GLib.Variant(fmt, value)


def register_app():
    """Tell the portals who we are (xdg-desktop-portal >= 1.19), so GNOME names Bob in its dialogs and keeps his
    shortcuts. Needs a .desktop file with that id: written here if missing."""
    apps = os.path.join(os.path.expanduser('~'), '.local', 'share', 'applications')
    desk = os.path.join(apps, APP_ID + '.desktop')
    if not os.path.exists(desk):
        try:
            os.makedirs(apps, exist_ok=True)
            exe = os.environ.get('BOB_APP_EXEC') or 'bob-the-notchling'
            with open(desk, 'w') as f:
                f.write('[Desktop Entry]\nType=Application\nName=Bob the Notchling\nComment=A furry companion that watches Claude Code and uses your computer\n'
                        'Exec=%s\nIcon=bob-the-notchling\nTerminal=false\nNoDisplay=true\nCategories=Utility;\n' % exe)
        except OSError:
            pass
    try:
        bus.call_sync(DESKTOP, PORTAL, 'org.freedesktop.host.portal.Registry', 'Register',
                      v('(sa{sv})', (APP_ID, {})), None, Gio.DBusCallFlags.NONE, 3000, None)
    except GLib.Error:
        pass   # an older portal: it works out the app another way


def request(iface, method, build, timeout=180):
    """A portal call that answers through a Request object's Response signal. build(handle_token) -> GLib.Variant.
    Returns the results dict; raises Fail when you said no."""
    tok = token()
    path = '/org/freedesktop/portal/desktop/request/%s/%s' % (SENDER, tok)
    done = threading.Event()
    box = {}

    def on_response(_c, _s, _p, _i, _sig, params, _u):
        box['code'], box['results'] = params.unpack()
        done.set()

    sub = bus.signal_subscribe(DESKTOP, 'org.freedesktop.portal.Request', 'Response', path, None, Gio.DBusSignalFlags.NONE, on_response, None)
    try:
        bus.call_sync(DESKTOP, PORTAL, iface, method, build(tok), None, Gio.DBusCallFlags.NONE, -1, None)
        if not done.wait(timeout):
            raise Fail('the desktop did not answer (is xdg-desktop-portal running?)')
    finally:
        bus.signal_unsubscribe(sub)
    if box['code'] == 1:
        raise Fail('you said no to letting Bob use the screen and keyboard')
    if box['code'] != 0:
        raise Fail('the desktop refused (%s.%s)' % (iface.split('.')[-1], method))
    return box['results']


# ---- the remote-desktop session: pointer, keyboard and one screen stream ----

class Session:
    def __init__(self):
        self.handle = None
        self.stream = 0
        self.size = (1920, 1080)
        self.pw_fd = -1
        self.pipeline = None
        self.sink = None
        self.lock = threading.Lock()

    def ready(self):
        with self.lock:
            if self.handle:
                return self
            rd = 'org.freedesktop.portal.RemoteDesktop'
            sc = 'org.freedesktop.portal.ScreenCast'
            r = request(rd, 'CreateSession', lambda t: v('(a{sv})', ({'handle_token': v('s', t), 'session_handle_token': v('s', token())},)))
            handle = r['session_handle']
            opts = {'types': v('u', 3), 'persist_mode': v('u', 2)}   # keyboard + pointer; remembered until revoked
            try:
                with open(TOKEN_FILE) as f:
                    opts['restore_token'] = v('s', f.read().strip())
            except OSError:
                pass
            request(rd, 'SelectDevices', lambda t: v('(oa{sv})', (handle, dict(opts, handle_token=v('s', t)))))
            request(sc, 'SelectSources', lambda t: v('(oa{sv})', (handle, {'handle_token': v('s', t), 'types': v('u', 1), 'multiple': v('b', False), 'cursor_mode': v('u', 2)})))
            started = request(rd, 'Start', lambda t: v('(osa{sv})', (handle, '', {'handle_token': v('s', t)})))
            if started.get('restore_token'):
                os.makedirs(HOME, exist_ok=True)
                fd = os.open(TOKEN_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                with os.fdopen(fd, 'w') as f:
                    f.write(started['restore_token'])
            streams = started.get('streams') or []
            if streams:
                self.stream, props = streams[0]
                if 'size' in props:
                    self.size = tuple(props['size'])
            try:
                res, fds = bus.call_with_unix_fd_list_sync(DESKTOP, PORTAL, sc, 'OpenPipeWireRemote', v('(oa{sv})', (handle, {})),
                                                           GLib.VariantType('(h)'), Gio.DBusCallFlags.NONE, -1, None, None)
                self.pw_fd = fds.get(res.unpack()[0])
            except GLib.Error:
                self.pw_fd = -1
            self.handle = handle
            return self

    def call(self, method, fmt, *args):
        self.ready()
        bus.call_sync(DESKTOP, PORTAL, 'org.freedesktop.portal.RemoteDesktop', method, v(fmt, (self.handle, {}) + args), None, Gio.DBusCallFlags.NONE, 5000, None)

    def move(self, x, y):
        self.call('NotifyPointerMotionAbsolute', '(oa{sv}udd)', self.stream, float(x), float(y))

    def button(self, code, down):
        self.call('NotifyPointerButton', '(oa{sv}iu)', code, 1 if down else 0)

    def wheel(self, axis, steps):
        self.call('NotifyPointerAxisDiscrete', '(oa{sv}ui)', axis, steps)

    def key(self, sym, down):
        self.call('NotifyKeyboardKeysym', '(oa{sv}iu)', sym, 1 if down else 0)

    # A running PipeWire stream; a screenshot is its latest frame (no dialog per picture).
    def frame(self):
        """The screen as a GdkPixbuf (full resolution)."""
        self.ready()
        if Gst and GdkPixbuf and self.pw_fd >= 0:
            if not self.pipeline:
                desc = ('pipewiresrc fd=%d path=%d do-timestamp=true keepalive-time=500 ! videoconvert ! video/x-raw,format=RGB ! '
                        'appsink name=sink sync=false max-buffers=1 drop=true enable-last-sample=true') % (os.dup(self.pw_fd), self.stream)
                self.pipeline = Gst.parse_launch(desc)
                self.sink = self.pipeline.get_by_name('sink')
                self.pipeline.set_state(Gst.State.PLAYING)
            sample = None
            for _ in range(40):
                sample = self.sink.get_property('last-sample')
                if sample:
                    break
                time.sleep(0.05)
            if sample:
                caps = sample.get_caps().get_structure(0)
                w, h = caps.get_value('width'), caps.get_value('height')
                buf = sample.get_buffer()
                ok, info = buf.map(Gst.MapFlags.READ)
                if ok:
                    data = bytes(info.data)
                    buf.unmap(info)
                    stride = len(data) // h
                    return GdkPixbuf.Pixbuf.new_from_bytes(GLib.Bytes.new(data), GdkPixbuf.Colorspace.RGB, False, 8, w, h, stride)
        return portal_screenshot()


def portal_screenshot():
    """The Screenshot portal: a picture without the stream (GNOME may ask the first time)."""
    if not GdkPixbuf:
        raise Fail('GdkPixbuf is missing (sudo apt install gir1.2-gdkpixbuf-2.0)')
    r = request('org.freedesktop.portal.Screenshot', 'Screenshot', lambda t: v('(sa{sv})', ('', {'handle_token': v('s', t), 'interactive': v('b', False)})))
    path = GLib.filename_from_uri(r['uri'])[0]
    try:
        return GdkPixbuf.Pixbuf.new_from_file(path)
    finally:
        try:
            os.remove(path)   # GNOME saves it to ~/Pictures: never keep a copy
        except OSError:
            pass


S = Session()


# ---- keys: xdotool-style names ("ctrl+shift+t", "Return", "cmd+v") -> X keysyms ----

KEYS = {
    'return': 0xff0d, 'enter': 0xff0d, 'tab': 0xff09, 'escape': 0xff1b, 'esc': 0xff1b, 'backspace': 0xff08, 'delete': 0xffff, 'del': 0xffff,
    'home': 0xff50, 'end': 0xff57, 'left': 0xff51, 'up': 0xff52, 'right': 0xff53, 'down': 0xff54, 'page_up': 0xff55, 'pageup': 0xff55,
    'prior': 0xff55, 'page_down': 0xff56, 'pagedown': 0xff56, 'next': 0xff56, 'insert': 0xff63, 'space': 0x20, 'menu': 0xff67,
    'print': 0xff61, 'caps_lock': 0xffe5,
    'xf86audioplay': 0x1008ff14, 'xf86audionext': 0x1008ff17, 'xf86audioprev': 0x1008ff16, 'xf86audiostop': 0x1008ff15,
    'xf86audioraisevolume': 0x1008ff13, 'volumeup': 0x1008ff13, 'xf86audiolowervolume': 0x1008ff11, 'volumedown': 0x1008ff11,
    'xf86audiomute': 0x1008ff12, 'volumemute': 0x1008ff12,
    'minus': 0x2d, 'plus': 0x2b, 'equal': 0x3d, 'comma': 0x2c, 'period': 0x2e, 'slash': 0x2f, 'semicolon': 0x3b,
}
MODS = {'ctrl': 0xffe3, 'control': 0xffe3, 'cmd': 0xffe3, 'command': 0xffe3, 'shift': 0xffe1, 'alt': 0xffe9, 'option': 0xffe9,
        'super': 0xffeb, 'win': 0xffeb, 'meta': 0xffeb}
for n in range(1, 13):
    KEYS['f%d' % n] = 0xffbe + n - 1


def char_sym(ch):
    cp = ord(ch)
    if ch == '\n':
        return 0xff0d
    if ch == '\t':
        return 0xff09
    return cp if 0x20 <= cp <= 0x7e or 0xa0 <= cp <= 0xff else 0x01000000 + cp


def parse(combo):
    # Not trimmed, and no control characters: the risk check reads the combo as written, so " Return" and "\n" must not
    # become Return here.
    if re.search(r'[\x00-\x1f\x7f]', combo):
        raise Fail("I don't know that key")
    parts = [p for p in re.split(r'\+', combo) if p] or ['']
    mods = [MODS[p.lower()] for p in parts[:-1] if p.lower() in MODS]
    last = parts[-1]
    if last.lower() in MODS:
        return mods + [MODS[last.lower()]], None
    if last.lower() in KEYS:
        return mods, KEYS[last.lower()]
    if len(last) == 1:
        return mods, char_sym(last.lower() if mods else last)
    raise Fail('unknown key %r' % last)


def press(combo, repeat=1):
    for _ in range(max(1, min(int(repeat or 1), 50))):
        mods, k = parse(combo)
        for m in mods:
            S.key(m, True)
        if k:
            S.key(k, True)
            S.key(k, False)
        for m in reversed(mods):
            S.key(m, False)
        time.sleep(0.01)


def type_text(text):
    if len(text) > 40 and paste_via_clipboard(text):
        return
    for ch in text:
        sym = char_sym(ch)
        S.key(sym, True)
        S.key(sym, False)
        time.sleep(0.004)


def set_clipboard(text):
    if not shutil.which('wl-copy'):
        return False
    subprocess.run(['wl-copy'], input=text.encode(), timeout=5)
    return True


def paste_via_clipboard(text):
    saved = None
    if shutil.which('wl-paste'):
        try:
            saved = subprocess.run(['wl-paste', '--no-newline'], capture_output=True, timeout=2).stdout
        except Exception:
            saved = None
    if not set_clipboard(text):
        return False
    press('ctrl+v')
    time.sleep(0.5)
    if saved is not None:
        subprocess.run(['wl-copy'], input=saved, timeout=5)
    return True


BTN = {'left': 0x110, 'right': 0x111, 'middle': 0x112}


def click(at, button='left', count=1, mods=''):
    if at:
        S.move(*at)
    held = parse(mods)[0] if mods else []
    for m in held:
        S.key(m, True)
    for _ in range(max(1, int(count or 1))):
        S.button(BTN.get(button, 0x110), True)
        S.button(BTN.get(button, 0x110), False)
        time.sleep(0.04)
    for m in reversed(held):
        S.key(m, False)


# ---- the window in front, through AT-SPI ----

ROLES = {'push button', 'toggle button', 'check box', 'radio button', 'link', 'menu item', 'check menu item', 'radio menu item',
         'entry', 'password text', 'text', 'combo box', 'page tab', 'list item', 'tree item', 'spin button', 'slider', 'menu',
         'search box', 'heading', 'image', 'table cell'}
last_elements = []
# The names the server's risk check knows them by (hands.swift's).
AX = {'push button': 'AXButton', 'button': 'AXButton', 'toggle button': 'AXButton', 'check box': 'AXCheckBox', 'radio button': 'AXRadioButton',
      'link': 'AXLink', 'menu item': 'AXMenuItem', 'check menu item': 'AXMenuItem', 'radio menu item': 'AXMenuItem', 'menu': 'AXMenuBarItem',
      'entry': 'AXTextField', 'password text': 'AXTextField', 'search box': 'AXTextField', 'text': 'AXTextArea', 'terminal': 'AXTextArea',
      'combo box': 'AXComboBox', 'page tab': 'AXTab', 'list item': 'AXRow', 'tree item': 'AXRow', 'table cell': 'AXRow',
      'spin button': 'AXIncrementor', 'slider': 'AXSlider', 'heading': 'AXHeading', 'image': 'AXImage', 'label': 'AXStaticText'}
SECRET = ('password', 'keyring', 'seahorse', 'bitwarden', 'lastpass', 'dashlane', 'keeper', 'enpass', 'keepass')


def ax_role(role, states):
    out = {'role': AX.get(role, 'AX' + role.title().replace(' ', ''))}
    if role == 'text' and states.contains(Atspi.StateType.SINGLE_LINE):
        out['role'] = 'AXTextField'
    if role == 'password text':
        out['subrole'] = 'AXSecureTextField'
    elif role == 'search box':
        out['subrole'] = 'AXSearchField'
    return out


def app_id(app):
    try:
        with open('/proc/%d/comm' % app.get_process_id()) as f:
            return f.read().strip()
    except Exception:
        return ''


def focused(win):
    """What has the keyboard in this window: looked for a moment only, a big page can have thousands of nodes."""
    stop, stack = time.time() + 1.5, [win]
    while stack and time.time() < stop:
        node = stack.pop()
        try:
            states = node.get_state_set()
            if states.contains(Atspi.StateType.FOCUSED):
                return node
            if node is win or states.contains(Atspi.StateType.SHOWING):
                stack.extend(filter(None, (node.get_child_at_index(k) for k in reversed(range(min(node.get_child_count(), 500))))))
        except GLib.Error:
            continue
    return None


def under(win, at):
    """The control at a point, as deep as the app says."""
    node = win
    for _ in range(40):
        comp = node.get_component_iface()
        deeper = comp and comp.get_accessible_at_point(int(at[0]), int(at[1]), Atspi.CoordType.SCREEN)
        if not deeper or deeper == node:
            break
        node = deeper
    return None if node is win else node


def inspect(at):
    """What a click at `at` would hit, or (without it) what has the keyboard, and whose window that is: for the risk check.
    ponytail: Wayland tells no one what lies under a point, so a click is judged by the window in front."""
    app, win = front()
    if not app:
        return {}
    name, ident = app.get_name() or 'app', app_id(app)
    out = {'app': name, 'appId': ident}
    try:
        node = under(win, at) if at else focused(win)
        for _ in range(3):   # a label inside a button: the button
            if not node:
                break
            role = node.get_role_name()
            title = (node.get_name() or '').strip()
            if role == 'terminal':
                out['appId'] = ident + ' (terminal)'
            if 'role' not in out or role in ROLES:
                out.pop('subrole', None)
                out.pop('label', None)
                out.update(ax_role(role, node.get_state_set()))
                if title:
                    out['name'] = title
                    if not any(s in ('%s %s' % (name, ident)).lower() for s in SECRET):
                        out['label'] = title
                if role in ROLES or role == 'terminal':
                    break
            node = node.get_parent()
    except Exception:
        pass   # the app's name still goes back
    return out


def front():
    if not Atspi:
        return None, None
    desk = Atspi.get_desktop(0)
    for i in range(desk.get_child_count()):
        app = desk.get_child_at_index(i)
        if not app:
            continue
        try:
            for j in range(app.get_child_count()):
                w = app.get_child_at_index(j)
                if w and w.get_state_set().contains(Atspi.StateType.ACTIVE):
                    return app, w
        except GLib.Error:
            continue
    return None, None


def read_elements(limit=150):
    global last_elements
    app, win = front()
    found, seen = [], [0]
    if app and any(s in ('%s %s' % (app.get_name(), app_id(app))).lower() for s in SECRET):   # password managers: never read
        last_elements = []
        return {'elements': [], 'windows': [{'app': app.get_name(), 'title': '', 'front': True}]}

    def walk(node, depth):
        if len(found) >= limit or seen[0] > 4000 or depth > 40 or node is None:
            return
        seen[0] += 1
        try:
            states = node.get_state_set()
            if not states.contains(Atspi.StateType.SHOWING):
                return
            role = node.get_role_name()
            name = (node.get_name() or '').strip()
            if role in ROLES and (name or role in ('entry', 'text', 'password text', 'search box', 'combo box')):
                ext = node.get_extents(Atspi.CoordType.SCREEN)
                value = ''
                if role in ('entry', 'text', 'search box', 'combo box', 'spin button'):
                    try:
                        t = node.get_text_iface()
                        value = t.get_text(0, min(t.get_character_count(), 200)) if t else ''
                    except GLib.Error:
                        value = ''
                if (ext.width > 0 and ext.height > 0) or name:
                    found.append((node, {'id': len(found) + 1, 'win': 0, **ax_role(role, states), 'name': name[:120], 'value': value,
                                         'x': ext.x, 'y': ext.y, 'w': ext.width, 'h': ext.height}))
            for k in range(node.get_child_count()):
                walk(node.get_child_at_index(k), depth + 1)
        except GLib.Error:
            return

    if win:
        walk(win, 0)
    last_elements = [n for n, _ in found]
    title = (win.get_name() if win else '') or ''
    return {'elements': [e for _, e in found], 'windows': [{'app': app.get_name() if app else 'none', 'title': title, 'front': True}]}


def element(cmd):
    i = int(cmd.get('element', 0)) - 1
    if i < 0 or i >= len(last_elements):
        raise Fail('no element #%s: look again' % cmd.get('element'))
    return last_elements[i]


def press_element(node):
    # Like Windows' COMException from Chromium: an app may refuse its own action (or the node went away). Then a real
    # click on its centre, unless it is gone, which the model hears as "look again", not an error code.
    try:
        act = node.get_action_iface()
        if act and act.get_n_actions() > 0:
            act.do_action(0)
            return
    except Exception:
        pass
    try:
        ext = node.get_extents(Atspi.CoordType.SCREEN)
    except Exception:
        raise Fail('that element is gone: the screen changed (it may have worked). Look again')
    if ext.width < 1 or ext.height < 1:
        raise Fail('that element is gone: the screen changed (it may have worked). Look again')
    click((ext.x + ext.width / 2, ext.y + ext.height / 2))


def target():
    app, win = front()
    if not app:
        return {'app': 'none', 'pid': 0}
    return {'app': app.get_name() or 'app', 'appId': app_id(app), 'pid': app.get_process_id(), 'title': (win.get_name() or '') if win else '', 'elevated': False}


def quit_app(name):
    want = re.sub(r'\s+', '', name.lower())
    if Atspi:
        desk = Atspi.get_desktop(0)
        for i in range(desk.get_child_count()):
            app = desk.get_child_at_index(i)
            if app and re.sub(r'\s+', '', (app.get_name() or '').lower()).startswith(want):
                try:
                    os.kill(app.get_process_id(), signal.SIGTERM)
                    return 'quit %s' % app.get_name()
                except OSError:
                    pass
    r = subprocess.run(['pkill', '-TERM', '-i', '-u', str(os.getuid()), '-x', name.strip()[:15]])
    return ('quit %s' % name) if r.returncode == 0 else ("%s isn't open" % name)


# ---- pictures ----

def shot(region=None, max_edge=1024, quality=70, fmt='jpeg'):
    pb = S.frame()
    lw, lh = S.size
    if region and len(region) == 4:   # region in the same (logical) pixels as the pointer
        fx, fy = pb.get_width() / float(lw), pb.get_height() / float(lh)
        x, y = max(0, int(region[0] * fx)), max(0, int(region[1] * fy))
        w, h = min(pb.get_width() - x, max(1, int(region[2] * fx))), min(pb.get_height() - y, max(1, int(region[3] * fy)))
        pb = pb.new_subpixbuf(x, y, w, h)
        s = float(max_edge) / max(w, h)
    else:
        s = min(1.0, float(max_edge) / max(pb.get_width(), pb.get_height()))
    if s != 1.0:
        pb = pb.scale_simple(max(1, int(pb.get_width() * s)), max(1, int(pb.get_height() * s)), GdkPixbuf.InterpType.BILINEAR)
    ok, data = pb.save_to_bufferv(fmt, ['quality'] if fmt == 'jpeg' else [], [str(int(quality))] if fmt == 'jpeg' else [])
    return base64.b64encode(data).decode()


def ocr():
    """The screen's text, with Tesseract (sudo apt install tesseract-ocr), and the screenshot itself for QR codes."""
    png = shot(max_edge=100000, fmt='png')
    if not shutil.which('tesseract'):
        raise Fail('reading text needs Tesseract: sudo apt install tesseract-ocr')
    with tempfile.NamedTemporaryFile(suffix='.png', delete=False) as f:
        f.write(base64.b64decode(png))
        path = f.name
    try:
        tsv = subprocess.run(['tesseract', path, '-', 'tsv'], capture_output=True, text=True, timeout=60).stdout
    finally:
        os.remove(path)
    rows, lines = {}, []
    for line in tsv.splitlines()[1:]:
        c = line.split('\t')
        if len(c) < 12 or not c[11].strip() or c[10] == '-1':
            continue
        key = (c[2], c[3], c[4])
        x, y, w, h = int(c[6]), int(c[7]), int(c[8]), int(c[9])
        r = rows.setdefault(key, {'words': [], 'x0': x, 'y0': y, 'x1': x + w, 'y1': y + h})
        r['words'].append(c[11])
        r['x0'], r['y0'], r['x1'], r['y1'] = min(r['x0'], x), min(r['y0'], y), max(r['x1'], x + w), max(r['y1'], y + h)
    for r in rows.values():
        lines.append({'text': ' '.join(r['words']), 'x': r['x0'], 'y': r['y0'], 'w': r['x1'] - r['x0'], 'h': r['y1'] - r['y0']})
    return {'text': '\n'.join(l['text'] for l in lines), 'lines': lines, 'png': png}


# ---- the machine: idle time, battery, music (MPRIS), staying awake ----

def idle_ms():
    try:
        r = bus.call_sync('org.gnome.Mutter.IdleMonitor', '/org/gnome/Mutter/IdleMonitor/Core', 'org.gnome.Mutter.IdleMonitor', 'GetIdletime',
                          None, GLib.VariantType('(t)'), Gio.DBusCallFlags.NONE, 1000, None)
        return int(r.unpack()[0])
    except GLib.Error:
        return 0


def battery():
    base = '/sys/class/power_supply'
    try:
        for d in sorted(os.listdir(base)):
            if d.startswith('BAT'):
                cap = int(open(os.path.join(base, d, 'capacity')).read().strip())
                status = open(os.path.join(base, d, 'status')).read().strip()
                return cap, status == 'Discharging'
    except (OSError, ValueError):
        pass
    return 100, False


def players():
    names = bus.call_sync('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'ListNames', None, None,
                          Gio.DBusCallFlags.NONE, 1000, None).unpack()[0]
    return [n for n in names if n.startswith('org.mpris.MediaPlayer2.')]


def prop(name, iface, key):
    return bus.call_sync(name, '/org/mpris/MediaPlayer2', 'org.freedesktop.DBus.Properties', 'Get', v('(ss)', (iface, key)), None,
                         Gio.DBusCallFlags.NONE, 1000, None).unpack()[0]


def music():
    best = None
    for n in players():
        try:
            status = prop(n, 'org.mpris.MediaPlayer2.Player', 'PlaybackStatus')
            meta = prop(n, 'org.mpris.MediaPlayer2.Player', 'Metadata')
        except GLib.Error:
            continue
        title = meta.get('xesam:title') or ''
        if not title:
            continue
        artist = ', '.join(meta.get('xesam:artist') or [])
        track = {'app': n.split('.')[3].split('.')[0].capitalize(), 'name': title, 'artist': artist, 'playing': status == 'Playing', 'player': n}
        if track['playing']:
            return track
        best = best or track
    return best


def media(cmd):
    t = music()
    names = [t['player']] if t else players()
    method = {'play': 'Play', 'pause': 'Pause', 'playpause': 'PlayPause', 'next': 'Next', 'previous': 'Previous'}.get(cmd, 'PlayPause')
    for n in names[:1]:
        bus.call_sync(n, '/org/mpris/MediaPlayer2', 'org.mpris.MediaPlayer2.Player', method, None, None, Gio.DBusCallFlags.NONE, 2000, None)
    time.sleep(0.3)
    t = music()
    if t:
        t.pop('player', None)
    return t


awake_cookie = [0]


def awake(on):
    sm = ('org.gnome.SessionManager', '/org/gnome/SessionManager', 'org.gnome.SessionManager')
    if on and not awake_cookie[0]:
        r = bus.call_sync(*sm, 'Inhibit', v('(susu)', ('Bob the Notchling', 0, 'AI coding is running', 4 | 8)), GLib.VariantType('(u)'),
                          Gio.DBusCallFlags.NONE, 2000, None)
        awake_cookie[0] = r.unpack()[0]
    elif not on and awake_cookie[0]:
        bus.call_sync(*sm, 'Uninhibit', v('(u)', (awake_cookie[0],)), None, Gio.DBusCallFlags.NONE, 2000, None)
        awake_cookie[0] = 0


# ---- global shortcuts: dictation (held), talk, stop ----

def shortcuts():
    gs = 'org.freedesktop.portal.GlobalShortcuts'
    try:
        r = request(gs, 'CreateSession', lambda t: v('(a{sv})', ({'handle_token': v('s', t), 'session_handle_token': v('s', token())},)))
        handle = r['session_handle']
        wanted = [
            ('dictate', {'description': v('s', 'Hold to dictate where your cursor is'), 'preferred_trigger': v('s', 'CTRL+LOGO+space')}),
            ('talk', {'description': v('s', 'Talk to Bob (hands-free on/off)'), 'preferred_trigger': v('s', 'CTRL+SHIFT+space')}),
            ('stop', {'description': v('s', "Stop Bob's hands"), 'preferred_trigger': v('s', 'CTRL+LOGO+Escape')}),
        ]
        request(gs, 'BindShortcuts', lambda t: v('(oa(sa{sv})sa{sv})', (handle, wanted, '', {'handle_token': v('s', t)})), timeout=600)
    except (Fail, GLib.Error) as e:
        sys.stderr.write('[bob] global shortcuts unavailable: %s\n' % e)
        return

    def on_signal(_c, _s, _p, _i, sig, params, _u):
        sid = params.unpack()[1]
        if sid == 'dictate':
            emit({'event': 'fn', 'down': sig == 'Activated'})
        elif sid == 'talk' and sig == 'Activated':
            emit({'event': 'talk'})
        elif sid == 'stop' and sig == 'Activated':
            emit({'event': 'stop'})

    for sig in ('Activated', 'Deactivated'):
        bus.signal_subscribe(DESKTOP, gs, sig, PORTAL, None, Gio.DBusSignalFlags.NONE, on_signal, None)


# ---- the protocol ----

OK = {}


def pt(cmd, key='at'):
    p = cmd.get(key)
    return (float(p[0]), float(p[1])) if isinstance(p, list) and len(p) == 2 else None


def handle(cmd):
    op = cmd.get('op')
    at = pt(cmd)
    if op in ('info', 'permissions'):
        S.ready()
        a11y = Atspi is not None
        return {'width': S.size[0], 'height': S.size[1], 'accessibility': a11y, 'screen': True, 'elevated': False}
    if op in ('show', 'say', 'point', 'glow', 'awake_ui'):
        return OK   # drawn by the app (see the top)
    if op == 'target':
        return target()
    if op == 'inspect':
        return inspect(at)
    if op == 'elements':
        r = read_elements(int(cmd.get('limit', 150)))
        if len(r['elements']) < 5:   # Chromium builds its tree once a reader asks: the first look wakes it
            time.sleep(0.3)
            r = read_elements(int(cmd.get('limit', 150)))
        return r
    if op == 'press':
        press_element(element(cmd))
        return OK
    if op == 'focus':
        node = element(cmd)
        comp = node.get_component_iface()
        if not (comp and comp.grab_focus()):
            press_element(node)
        return OK
    if op == 'cursor':
        return {'x': 0, 'y': 0}   # Wayland doesn't tell apps where the pointer is
    if op == 'move':
        S.move(*at)
        return OK
    if op == 'click':
        click(at, cmd.get('button', 'left'), cmd.get('count', 1), cmd.get('mods') or '')
        return OK
    if op in ('down', 'up'):
        if at:
            S.move(*at)
        S.button(0x110, op == 'down')
        return OK
    if op == 'drag':
        frm = pt(cmd, 'from')
        if not frm:
            raise Fail('drag needs from')
        S.move(*frm)
        S.button(0x110, True)
        for i in range(1, 13):
            t = i / 12.0
            S.move(frm[0] + (at[0] - frm[0]) * t, frm[1] + (at[1] - frm[1]) * t)
            time.sleep(0.016)
        S.button(0x110, False)
        return OK
    if op == 'scroll':
        if at:
            S.move(*at)
        d = cmd.get('direction', 'down')
        n = max(1, int(cmd.get('amount', 3) or 3))
        S.wheel(1 if d in ('left', 'right') else 0, n if d in ('down', 'right') else -n)
        return OK
    if op == 'type':
        type_text(cmd.get('text', ''))
        return OK
    if op == 'key':
        press(cmd.get('text', ''), cmd.get('repeat', 1))
        return OK
    if op == 'hold':
        mods, k = parse(cmd.get('text', ''))
        keys = mods + ([k] if k else [])
        secs = min(float(cmd.get('seconds') or 1), 300)
        for s in keys:
            S.key(s, True)
        threading.Timer(secs, lambda: [S.key(s, False) for s in reversed(keys)]).start()
        return OK
    if op == 'paste':
        text = cmd.get('text', '')
        if not paste_via_clipboard(text):
            type_text(text)
        return OK
    if op == 'clip':   # what a paste would put in, '' for a picture or nothing
        if not shutil.which('wl-paste'):
            raise Fail('reading the clipboard needs wl-clipboard: sudo apt install wl-clipboard')
        r = subprocess.run(['wl-paste', '--no-newline', '--type', 'text'], capture_output=True, timeout=5)
        return {'text': r.stdout.decode('utf-8', 'replace') if r.returncode == 0 else ''}
    if op == 'copy':
        if not set_clipboard(cmd.get('text', '')):
            raise Fail('copying needs wl-clipboard: sudo apt install wl-clipboard')
        return OK
    if op == 'shot':
        return {'data': shot(cmd.get('region'), int(cmd.get('max', 1024)), int(cmd.get('quality', 70)))}
    if op == 'read':
        return ocr()
    if op == 'open':
        subprocess.Popen(['gio', 'open', cmd.get('target', '')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        return OK
    if op == 'quit':
        return {'did': quit_app(cmd.get('app', ''))}
    if op == 'sys':
        cap, discharging = battery()
        return {'idleMs': idle_ms(), 'battery': cap, 'discharging': discharging}
    if op == 'music':
        t = music()
        if t:
            t.pop('player', None)
        return {'track': t}
    if op == 'media':
        return {'track': media(cmd.get('cmd', 'playpause'))}
    if op == 'awake':
        awake(bool(cmd.get('on')))
        return OK
    if op == 'lock':
        subprocess.run(['loginctl', 'lock-session'], timeout=5)
        return OK
    if op == 'display_off':
        bus.call_sync('org.gnome.ScreenSaver', '/org/gnome/ScreenSaver', 'org.gnome.ScreenSaver', 'SetActive', v('(b)', (True,)), None,
                      Gio.DBusCallFlags.NONE, 2000, None)
        return OK
    if op == 'whoami':
        return {'sid': str(os.getuid()), 'elevated': False}
    raise Fail("I can't do %r on Linux" % op)


def serve():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            cmd = json.loads(line)
        except ValueError:
            continue
        if cmd.get('op') in SLOW:
            threading.Thread(target=run_one, args=(cmd,), daemon=True).start()
        else:
            run_one(cmd)
    os._exit(0)


SLOW = {'hold', 'read'}


def run_one(cmd):
    try:
        res = dict(handle(cmd))
    except Fail as e:
        res = {'error': str(e)}
    except GLib.Error as e:
        res = {'error': e.message}
    except Exception as e:  # noqa: BLE001 - every failure must answer, or the server waits 15 s
        res = {'error': '%s: %s' % (type(e).__name__, e)}
    res['id'] = cmd.get('id')
    emit(res)


def selftest():
    assert parse('ctrl+shift+t') == ([0xffe3, 0xffe1], ord('t'))
    assert parse('cmd+v') == ([0xffe3], ord('v'))
    assert parse('Return') == ([], 0xff0d)
    assert parse('F5') == ([], 0xffc2)
    for bad in (' Return', '\n', '\r', 'ctrl+\n'):   # only spellings the risk check knows too
        try:
            parse(bad)
        except Fail:
            continue
        raise AssertionError(bad)
    assert char_sym('é') == 0xe9 and char_sym('€') == 0x01000000 + 0x20ac and char_sym('A') == 0x41
    print('ok')


if __name__ == '__main__':
    if '--selftest' in sys.argv:
        selftest()
        sys.exit(0)
    register_app()
    threading.Thread(target=serve, daemon=True).start()
    threading.Thread(target=shortcuts, daemon=True).start()
    GLib.MainLoop().run()   # portal answers and shortcut presses arrive on this loop
