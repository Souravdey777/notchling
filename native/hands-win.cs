// Bob's hands on Windows: the same one-JSON-line-each-way protocol as native/hands.swift, so server/hands.ts
// drives both. Mouse and keyboard through SendInput, the front window's controls through UI Automation,
// screenshots through GDI. Built on first use with the C# compiler that ships with Windows (.NET Framework 4),
// so there is nothing to install. C# 5 only: that compiler is old.
//
// Started with --pipe NAME --token T --sid S (Bob's "run as administrator"), it talks over a named pipe that only
// that user can open, after the one-time token, instead of stdin/stdout: an elevated process can't be given pipes.
//
// Coordinates are physical pixels of the virtual screen, origin top-left of the primary display (the process is
// per-monitor DPI aware, so UI Automation, SetCursorPos and the screenshot all agree).
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.IO.Pipes;
using System.Security.Principal;
using Microsoft.Win32.SafeHandles;
using System.Linq;
using System.Runtime.InteropServices;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Forms;

class Fail : Exception { public Fail(string m) : base(m) {} }

static class Native {
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int index);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool LockWorkStation();
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int v, int size);
  [DllImport("user32.dll")] public static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr mod, uint thread);
  [DllImport("user32.dll")] public static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
  [DllImport("kernel32.dll")] public static extern IntPtr GetModuleHandle(string name);
  [DllImport("user32.dll")] public static extern short VkKeyScan(char c);

  [DllImport("user32.dll")] public static extern bool SetWindowDisplayAffinity(IntPtr h, uint affinity);
  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO info);
  [DllImport("kernel32.dll")] public static extern bool GetSystemPowerStatus(out SYSTEM_POWER_STATUS s);
  [DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);
  [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
  [DllImport("advapi32.dll")] public static extern bool OpenProcessToken(IntPtr p, uint access, out IntPtr token);
  [DllImport("advapi32.dll")] public static extern bool GetTokenInformation(IntPtr token, int cls, out int info, int len, out int ret);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool ConvertStringSecurityDescriptorToSecurityDescriptor(string sddl, uint revision, out IntPtr sd, out uint size);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern SafePipeHandle CreateNamedPipe(string name, uint openMode, uint pipeMode, uint maxInstances, uint outBuf, uint inBuf, uint timeout, ref SECURITY_ATTRIBUTES sa);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool ConnectNamedPipe(SafePipeHandle h, IntPtr overlapped);

  public delegate IntPtr HookProc(int code, IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct LASTINPUTINFO { public uint cbSize, dwTime; }
  [StructLayout(LayoutKind.Sequential)] public struct SYSTEM_POWER_STATUS { public byte ACLineStatus, BatteryFlag, BatteryLifePercent, SystemStatusFlag; public int BatteryLifeTime, BatteryFullLifeTime; }
  [StructLayout(LayoutKind.Sequential)] public struct SECURITY_ATTRIBUTES { public int nLength; public IntPtr lpSecurityDescriptor; public bool bInheritHandle; }

  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct SIZE { public int W, H; }
  [StructLayout(LayoutKind.Sequential, Pack = 1)] public struct BLEND { public byte Op, Flags, Alpha, Format; }
  [DllImport("user32.dll")] public static extern IntPtr GetDC(IntPtr h);
  [DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr h, IntPtr dc);
  [DllImport("gdi32.dll")] public static extern IntPtr CreateCompatibleDC(IntPtr dc);
  [DllImport("gdi32.dll")] public static extern bool DeleteDC(IntPtr dc);
  [DllImport("gdi32.dll")] public static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
  [DllImport("gdi32.dll")] public static extern bool DeleteObject(IntPtr o);
  [DllImport("user32.dll")] public static extern bool UpdateLayeredWindow(IntPtr h, IntPtr dst, ref POINT pos, ref SIZE size, IntPtr src, ref POINT at, int key, ref BLEND blend, int flags);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] public struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public INPUTUNION u; }
  [StructLayout(LayoutKind.Sequential)] public struct KBDLLHOOKSTRUCT { public uint vkCode, scanCode, flags, time; public IntPtr extra; }
}

static class Hands {
  static readonly object outLock = new object();
  static readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
  static Stream stdout;

  static void Send(Dictionary<string, object> obj) {
    var bytes = Encoding.UTF8.GetBytes(json.Serialize(obj) + "\n");
    lock (outLock) { stdout.Write(bytes, 0, bytes.Length); stdout.Flush(); }
  }

  // ---- input ----

  const uint INPUT_MOUSE = 0, INPUT_KEYBOARD = 1;
  const uint KEYUP = 0x2, UNICODE = 0x4, EXTENDED = 0x1;
  const uint M_LEFTDOWN = 0x2, M_LEFTUP = 0x4, M_RIGHTDOWN = 0x8, M_RIGHTUP = 0x10, M_MIDDLEDOWN = 0x20, M_MIDDLEUP = 0x40, M_WHEEL = 0x800, M_HWHEEL = 0x1000;

  static void Input(params Native.INPUT[] inputs) {
    if (inputs.Length == 0) return;
    if (Native.SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(Native.INPUT))) == 0)
      throw new Fail("Windows blocked the input (an app running as administrator ignores it)");
  }
  static Native.INPUT Mouse(uint flags, int data) {
    var i = new Native.INPUT { type = INPUT_MOUSE };
    i.u.mi = new Native.MOUSEINPUT { dwFlags = flags, mouseData = (uint)data };
    return i;
  }
  static Native.INPUT Key(ushort vk, bool down, uint extra) {
    var i = new Native.INPUT { type = INPUT_KEYBOARD };
    uint flags = (down ? 0 : KEYUP) | extra;
    if (IsExtended(vk)) flags |= EXTENDED;
    i.u.ki = new Native.KEYBDINPUT { wVk = vk, dwFlags = flags };
    return i;
  }
  static Native.INPUT Unicode(char c, bool down) {
    var i = new Native.INPUT { type = INPUT_KEYBOARD };
    i.u.ki = new Native.KEYBDINPUT { wScan = c, dwFlags = UNICODE | (down ? 0 : KEYUP) };
    return i;
  }
  static bool IsExtended(ushort vk) {
    return (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E || vk == 0x5B || vk == 0x5C || vk == 0xA3 || vk == 0xA5 || vk == 0x6F || vk == 0x90;
  }

  public static Point Pointer() { Native.POINT p; Native.GetCursorPos(out p); return new Point(p.X, p.Y); }
  static void MoveTo(Point p) { Native.SetCursorPos(p.X, p.Y); Thread.Sleep(15); }

  static void Click(Point at, string button, int count, ushort[] mods) {
    Glide(at);
    MoveTo(at);
    uint down = button == "right" ? M_RIGHTDOWN : button == "middle" ? M_MIDDLEDOWN : M_LEFTDOWN;
    uint up = button == "right" ? M_RIGHTUP : button == "middle" ? M_MIDDLEUP : M_LEFTUP;
    foreach (var m in mods) Input(Key(m, true, 0));
    try {
      for (int i = 0; i < Math.Max(1, count); i++) { Input(Mouse(down, 0), Mouse(up, 0)); Thread.Sleep(40); }
    } finally { foreach (var m in mods.Reverse()) Input(Key(m, false, 0)); }
  }

  static void Scroll(Point at, string dir, int amount, ushort[] mods) {
    Glide(at);
    MoveTo(at);
    foreach (var m in mods) Input(Key(m, true, 0));
    try {
      for (int i = 0; i < Math.Max(1, Math.Min(amount, 30)); i++) {
        if (dir == "up") Input(Mouse(M_WHEEL, 120));
        else if (dir == "down") Input(Mouse(M_WHEEL, -120));
        else if (dir == "left") Input(Mouse(M_HWHEEL, -120));
        else Input(Mouse(M_HWHEEL, 120));
        Thread.Sleep(10);
      }
    } finally { foreach (var m in mods.Reverse()) Input(Key(m, false, 0)); }
  }

  // One character at a time, with a breath between, like hands.swift's small chunks (a Windows key event carries one
  // character, a Mac one up to 16): Windows 11's Notepad and other WinUI text boxes drop and repeat characters that
  // arrive in a burst ("the kettle" came out as "the sssssss"). The clipboard is never touched.
  static void TypeText(string text) {
    foreach (var raw in text.Replace("\r\n", "\n")) {
      if (raw == '\n') Input(Key(0x0D, true, 0), Key(0x0D, false, 0));
      else if (raw == '\t') Input(Key(0x09, true, 0), Key(0x09, false, 0));
      else Input(Unicode(raw, true), Unicode(raw, false));
      Thread.Sleep(raw == '\n' ? 30 : 12);
    }
  }

  // xdotool-style names, as Claude's computer-use tools send them ("ctrl+shift+Tab", "Return", "super+r").
  static readonly Dictionary<string, ushort> MODS = new Dictionary<string, ushort>(StringComparer.OrdinalIgnoreCase) {
    { "ctrl", 0x11 }, { "control", 0x11 }, { "shift", 0x10 }, { "alt", 0x12 }, { "option", 0x12 },
    { "super", 0x5B }, { "win", 0x5B }, { "windows", 0x5B }, { "meta", 0x5B },
    // A model that thinks it's on a Mac says cmd: on Windows that's Ctrl (cmd+t, cmd+c).
    { "cmd", 0x11 }, { "command", 0x11 },
  };
  static readonly Dictionary<string, ushort> KEYS = new Dictionary<string, ushort>(StringComparer.OrdinalIgnoreCase) {
    { "return", 0x0D }, { "enter", 0x0D }, { "kp_enter", 0x0D }, { "tab", 0x09 }, { "escape", 0x1B }, { "esc", 0x1B },
    { "space", 0x20 }, { "backspace", 0x08 }, { "delete", 0x2E }, { "forwarddelete", 0x2E }, { "insert", 0x2D },
    { "home", 0x24 }, { "end", 0x23 }, { "page_up", 0x21 }, { "pageup", 0x21 }, { "prior", 0x21 },
    { "page_down", 0x22 }, { "pagedown", 0x22 }, { "next", 0x22 },
    { "left", 0x25 }, { "up", 0x26 }, { "right", 0x27 }, { "down", 0x28 },
    { "minus", 0xBD }, { "equal", 0xBB }, { "plus", 0xBB }, { "comma", 0xBC }, { "period", 0xBE }, { "slash", 0xBF },
    { "semicolon", 0xBA }, { "apostrophe", 0xDE }, { "bracketleft", 0xDB }, { "bracketright", 0xDD }, { "backslash", 0xDC },
    { "grave", 0xC0 }, { "menu", 0x5D }, { "print", 0x2C }, { "caps_lock", 0x14 },
    { "volumeup", 0xAF }, { "xf86audioraisevolume", 0xAF }, { "volumedown", 0xAE }, { "xf86audiolowervolume", 0xAE },
    { "volumemute", 0xAD }, { "xf86audiomute", 0xAD }, { "xf86audioplay", 0xB3 }, { "xf86audionext", 0xB0 }, { "xf86audioprev", 0xB1 },
  };

  static void Parse(string combo, out ushort[] mods, out ushort key) {
    var m = new List<ushort>();
    key = 0;
    foreach (var raw in combo.Split('+')) {
      var p = raw;   // not trimmed: the risk check reads it exactly as written, so " Return" must not become Return here
      if (p.Length == 0) continue;
      if (p.Any(char.IsControl)) throw new Fail("I don't know that key");   // "\r" is Return too
      ushort v;
      if (MODS.TryGetValue(p, out v)) { if (!m.Contains(v)) m.Add(v); continue; }
      if (key != 0) throw new Fail("one key at a time: " + combo);
      if (KEYS.TryGetValue(p, out v)) key = v;
      else if (p.Length >= 2 && (p[0] == 'F' || p[0] == 'f') && p.Substring(1).All(char.IsDigit)) {
        int n = int.Parse(p.Substring(1));
        if (n < 1 || n > 24) throw new Fail("no key " + p);
        key = (ushort)(0x6F + n);
      } else if (p.Length == 1) {
        char c = p[0];
        if (char.IsLetterOrDigit(c) && c < 128) key = (ushort)char.ToUpperInvariant(c);
        else { short s = Native.VkKeyScan(c); if (s == -1) throw new Fail("no key " + p); key = (ushort)(s & 0xFF); }
      } else throw new Fail("I don't know the key " + p);
    }
    mods = m.ToArray();
  }

  static void Press(string combo, int repeats) {
    ushort[] mods; ushort key;
    Parse(combo, out mods, out key);
    for (int r = 0; r < Math.Max(1, Math.Min(repeats, 50)); r++) {
      var list = new List<Native.INPUT>();
      foreach (var m in mods) list.Add(Key(m, true, 0));
      if (key != 0) { list.Add(Key(key, true, 0)); list.Add(Key(key, false, 0)); }
      foreach (var m in mods.Reverse()) list.Add(Key(m, false, 0));
      Input(list.ToArray());
      Thread.Sleep(20);
    }
  }

  // ---- windows ----

  const int GWL_EXSTYLE = -20;
  const int WS_EX_TOOLWINDOW = 0x80, WS_EX_NOACTIVATE = 0x08000000;
  static IntPtr targetWindow = IntPtr.Zero;
  static readonly int me = Process.GetCurrentProcess().Id;

  static bool Ordinary(IntPtr h) {
    if (!Native.IsWindowVisible(h)) return false;
    int ex = Native.GetWindowLong(h, GWL_EXSTYLE);
    if ((ex & WS_EX_TOOLWINDOW) != 0 || (ex & WS_EX_NOACTIVATE) != 0) return false;   // Bob's island is a tool window
    int cloaked;
    if (Native.DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return false;   // other desktops, suspended UWP
    Native.RECT r;
    if (!Native.GetWindowRect(h, out r) || r.Right - r.Left < 50 || r.Bottom - r.Top < 50) return false;
    if (Title(h).Length == 0) return false;
    uint pid; Native.GetWindowThreadProcessId(h, out pid);
    return pid != me;
  }
  static string Title(IntPtr h) { var s = new StringBuilder(512); Native.GetWindowText(h, s, 512); return s.ToString(); }

  static string AppName(IntPtr h) {
    uint pid; Native.GetWindowThreadProcessId(h, out pid);
    try {
      var p = Process.GetProcessById((int)pid);
      try {
        var d = p.MainModule.FileVersionInfo.FileDescription;
        if (!string.IsNullOrEmpty(d) && d.Length < 60) return d.Trim();
      } catch { }
      return p.ProcessName;
    } catch { return "?"; }
  }

  // Which app it is, whatever language its name is in ("Code.exe"). A console window belongs to the program running in
  // it (python.exe), so the window's class says that it is a terminal: the risk check looks for that word.
  static string AppId(IntPtr h) {
    uint pid; Native.GetWindowThreadProcessId(h, out pid);
    string id = "";
    try { id = Process.GetProcessById((int)pid).ProcessName + ".exe"; } catch { }
    var c = new StringBuilder(256); Native.GetClassName(h, c, 256);
    var cls = c.ToString();
    return cls == "ConsoleWindowClass" || cls == "CASCADIA_HOSTING_WINDOW_CLASS" || cls == "mintty" ? id + " (terminal)" : id;
  }

  static List<IntPtr> OrdinaryWindows() {
    var list = new List<IntPtr>();
    for (var h = Native.GetTopWindow(IntPtr.Zero); h != IntPtr.Zero; h = Native.GetWindow(h, 2 /* GW_HWNDNEXT */))
      if (Ordinary(h)) list.Add(h);
    return list;
  }

  // Bringing a window forward from the background: Windows allows it right after an input event of ours.
  static void Activate(IntPtr h) {
    if (Native.IsIconic(h)) Native.ShowWindow(h, 9 /* SW_RESTORE */);
    if (Native.GetForegroundWindow() == h) return;
    Input(Mouse(0x0001 /* MOVE, by nothing */, 0));   // any input of ours counts; Alt would open menu bars
    Native.SetForegroundWindow(h);
  }

  static Dictionary<string, object> Target() {
    var fg = Native.GetAncestor(Native.GetForegroundWindow(), 2 /* GA_ROOT */);
    var h = Ordinary(fg) ? fg : OrdinaryWindows().FirstOrDefault();
    if (h == IntPtr.Zero) return new Dictionary<string, object> { { "app", "none" }, { "pid", 0 } };
    targetWindow = h;
    Activate(h);
    uint pid; Native.GetWindowThreadProcessId(h, out pid);
    return new Dictionary<string, object> { { "app", AppName(h) }, { "appId", AppId(h) }, { "pid", (int)pid }, { "title", Title(h) }, { "elevated", Elevated(pid) && !selfElevated } };
  }

  // An app running as administrator ignores our input (Windows' UIPI) unless we're elevated too. When its token
  // can't even be read from here, it's elevated (or a system process): either way, out of reach.
  static readonly bool selfElevated = new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator);
  static bool Elevated(uint pid) {
    var p = Native.OpenProcess(0x1000 /* QUERY_LIMITED_INFORMATION */, false, pid);
    if (p == IntPtr.Zero) return true;
    try {
      IntPtr tok;
      if (!Native.OpenProcessToken(p, 0x8 /* TOKEN_QUERY */, out tok)) return true;
      try { int e, n; return Native.GetTokenInformation(tok, 20 /* TokenElevation */, out e, 4, out n) && e != 0; }
      finally { Native.CloseHandle(tok); }
    } finally { Native.CloseHandle(p); }
  }

  static Dictionary<string, object> Activate(string name) {
    string want = name.Trim().ToLowerInvariant().Replace(" ", "");
    foreach (var h in OrdinaryWindows()) {
      string a = AppName(h).ToLowerInvariant().Replace(" ", "");
      if (a == want || a.StartsWith(want) || Title(h).ToLowerInvariant().Replace(" ", "").Contains(want)) { Activate(h); return OK; }
    }
    throw new Fail(name + " isn't open");
  }

  static readonly string[] SECRET = { "password", "credential", "bitwarden", "lastpass", "dashlane", "keeper", "enpass", "keepass", "1password" };
  static bool SecretApp(string app) { return SECRET.Any(s => app.ToLowerInvariant().Contains(s)); }

  // ---- the accessibility list (UI Automation) ----

  static List<AutomationElement> elements = new List<AutomationElement>();
  static List<System.Windows.Rect> rects = new List<System.Windows.Rect>();   // where each was when read: clicks need no second call into the app

  static readonly Dictionary<int, string> ROLES = new Dictionary<int, string>();
  static void Role(ControlType t, string ax) { ROLES[t.Id] = ax; }
  static Hands() {
    Role(ControlType.Button, "AXButton"); Role(ControlType.SplitButton, "AXButton"); Role(ControlType.Hyperlink, "AXLink");
    Role(ControlType.Edit, "AXTextField"); Role(ControlType.Document, "AXTextArea"); Role(ControlType.CheckBox, "AXCheckBox");
    Role(ControlType.RadioButton, "AXRadioButton"); Role(ControlType.ComboBox, "AXComboBox"); Role(ControlType.MenuItem, "AXMenuItem");
    Role(ControlType.TabItem, "AXTab"); Role(ControlType.ListItem, "AXRow"); Role(ControlType.TreeItem, "AXRow");
    Role(ControlType.DataItem, "AXRow"); Role(ControlType.Slider, "AXSlider"); Role(ControlType.Spinner, "AXIncrementor");
    Role(ControlType.MenuBar, "AXMenuBar"); Role(ControlType.Text, "AXStaticText");
  }

  static Dictionary<string, object> Describe(AutomationElement e, AutomationElement.AutomationElementInformation c) {
    var o = new Dictionary<string, object>();
    string role;
    if (!ROLES.TryGetValue(c.ControlType.Id, out role)) role = "AX" + c.ControlType.ProgrammaticName.Replace("ControlType.", "");
    o["role"] = role;
    if (c.IsPassword) o["subrole"] = "AXSecureTextField";
    else if (role == "AXTextField" && (c.Name ?? "").ToLowerInvariant().Contains("search")) o["subrole"] = "AXSearchField";
    if (!string.IsNullOrEmpty(c.Name)) o["name"] = c.Name.Length > 200 ? c.Name.Substring(0, 200) : c.Name;
    return o;
  }

  static string ValueOf(AutomationElement e, bool password) {
    if (password) return null;
    try {
      object p;
      if (e.TryGetCachedPattern(ValuePattern.Pattern, out p)) {
        var v = ((ValuePattern)p).Cached.Value;
        if (!string.IsNullOrEmpty(v)) return v.Length > 200 ? v.Substring(0, 200) : v;
      }
    } catch { }
    return null;
  }

  static Dictionary<string, object> ReadElements(int limit) {
    elements = new List<AutomationElement>();
    rects = new List<System.Windows.Rect>();
    var outList = new List<object>();
    var windows = new List<object>();
    var h = targetWindow != IntPtr.Zero ? targetWindow : Native.GetForegroundWindow();
    if (h == IntPtr.Zero) return Result(outList, windows);   // no desktop (locked screen): screenshot only
    var app = AppName(h);
    windows.Add(new Dictionary<string, object> { { "app", app }, { "title", Title(h) }, { "front", true } });
    if (SecretApp(app)) return Result(outList, windows);   // password managers: never read

    var cache = new CacheRequest();
    cache.Add(AutomationElement.NameProperty);
    cache.Add(AutomationElement.ControlTypeProperty);
    cache.Add(AutomationElement.BoundingRectangleProperty);
    cache.Add(AutomationElement.IsOffscreenProperty);
    cache.Add(AutomationElement.IsPasswordProperty);
    cache.Add(AutomationElement.IsEnabledProperty);
    cache.Add(ValuePattern.Pattern);
    cache.Add(ValuePattern.ValueProperty);
    cache.TreeScope = TreeScope.Element;

    AutomationElementCollection all;
    var done = new ManualResetEvent(false);
    AutomationElementCollection found = null;
    Exception err = null;
    // A hung app can stall UI Automation for a long time: give it 4 s, then go on with the screenshot alone.
    var t = new Thread(() => {
      try {
        using (cache.Activate()) {
          var root = AutomationElement.FromHandle(h);
          found = root.FindAll(TreeScope.Descendants, Condition.TrueCondition);
        }
      } catch (Exception e) { err = e; }
      done.Set();
    });
    t.IsBackground = true;
    t.Start();
    if (!done.WaitOne(4000) || err != null || found == null) return Result(outList, windows);
    all = found;

    int labels = 0, labelCap = limit / 3;
    string lastName = null;
    foreach (AutomationElement e in all) {
      if (outList.Count >= limit) break;
      AutomationElement.AutomationElementInformation c;
      try { c = e.Cached; } catch { continue; }
      if (c.IsOffscreen) continue;
      var r = c.BoundingRectangle;
      if (r.IsEmpty || r.Width < 2 || r.Height < 2 || double.IsInfinity(r.X)) continue;
      bool text = c.ControlType == ControlType.Text;
      bool actionable = !text && ROLES.ContainsKey(c.ControlType.Id) && c.ControlType != ControlType.MenuBar;
      if (text && (string.IsNullOrEmpty(c.Name) || c.Name == lastName || labels >= labelCap)) continue;
      if (!text && !actionable) continue;
      if (!text && string.IsNullOrEmpty(c.Name) && c.ControlType != ControlType.Edit && c.ControlType != ControlType.Document && c.ControlType != ControlType.ComboBox) continue;
      if (text) labels++;
      elements.Add(e);
      rects.Add(r);
      var item = Describe(e, c);
      item["id"] = elements.Count;
      item["win"] = 0;
      item["x"] = r.X; item["y"] = r.Y; item["w"] = r.Width; item["h"] = r.Height;
      var v = ValueOf(e, c.IsPassword);
      if (v != null && v != c.Name) item["value"] = v;
      outList.Add(item);
      lastName = c.Name;
    }
    return Result(outList, windows);
  }
  static Dictionary<string, object> Result(List<object> els, List<object> wins) {
    return new Dictionary<string, object> { { "elements", els }, { "windows", wins } };
  }

  // What a click at `at` would hit, or (without it) what has the keyboard, and whose window that is: for the risk check.
  static Dictionary<string, object> Inspect(Point? at) {
    AutomationElement e = null;
    try { e = at.HasValue ? AutomationElement.FromPoint(new System.Windows.Point(at.Value.X, at.Value.Y)) : AutomationElement.FocusedElement; } catch { }
    var o = new Dictionary<string, object>();
    // Named even when the app shares nothing about its controls (some terminals).
    var h = at.HasValue ? Native.WindowFromPoint(new Native.POINT { X = at.Value.X, Y = at.Value.Y }) : Native.GetForegroundWindow();
    h = h == IntPtr.Zero ? h : Native.GetAncestor(h, 2 /* GA_ROOT */);
    bool secret = true;
    if (h != IntPtr.Zero) {
      string app = AppName(h), id = AppId(h);
      o["app"] = app; o["appId"] = id;
      secret = SecretApp(app + " " + id);
    }
    var walker = TreeWalker.ControlViewWalker;
    for (int i = 0; i < 3 && e != null; i++) {
      try {
        var c = e.Current;
        string role;
        if (!ROLES.TryGetValue(c.ControlType.Id, out role)) role = "AX" + c.ControlType.ProgrammaticName.Replace("ControlType.", "");
        bool actionable = ROLES.ContainsKey(c.ControlType.Id) && c.ControlType != ControlType.Text;
        if (!o.ContainsKey("role") || actionable) {
          o["role"] = role;
          o.Remove("subrole"); o.Remove("label");   // a text inside an unnamed button still names it
          if (c.IsPassword) o["subrole"] = "AXSecureTextField";
          else if (role == "AXTextField" && (c.Name ?? "").ToLowerInvariant().Contains("search")) o["subrole"] = "AXSearchField";
          if (!string.IsNullOrEmpty(c.Name)) {
            o["name"] = c.Name;
            if (!secret) o["label"] = c.Name;   // safe to remember: a control's title, and nothing in a password manager is
          }
          if (actionable) break;
        }
        e = walker.GetParent(e);
      } catch { break; }
    }
    return o;
  }

  static int ElementId(Dictionary<string, object> cmd) {
    int id = cmd.ContainsKey("element") ? Convert.ToInt32(cmd["element"]) : 0;
    if (id < 1 || id > elements.Count) throw new Fail("no element #" + id + " on screen now");
    return id;
  }

  // Every call into another app's controls goes through here. Chromium apps (Brave, Chrome, Edge, YouTube in any of
  // them, Spotify, Discord) answer many of them with a COMException (E_FAIL, "not supported", a stale node), and a
  // Win32 app showing a dialog can stall one for 20 s. So: its own thread, a deadline, and the caller falls back to
  // a real click. True: it returned (an exception it threw comes out here); false: still running at the deadline.
  static bool Uia(Action a, int ms) {
    Exception err = null;
    var done = new ManualResetEvent(false);
    var t = new Thread(() => { try { a(); } catch (Exception e) { err = e; } done.Set(); });
    t.IsBackground = true;
    t.Start();
    if (!done.WaitOne(ms)) return false;
    if (err != null) throw err;
    return true;
  }

  // The element went away since it was read (the page changed or the app redrew): clicking where it was would hit
  // whatever is there now.
  static bool Gone(AutomationElement e) {
    bool gone = true;
    try { if (!Uia(() => { var r = e.Current.BoundingRectangle; gone = r.IsEmpty || double.IsInfinity(r.X); }, 1500)) return false; }
    catch { return true; }
    return gone;
  }

  // Where it is now (it may have scrolled), else where it was when read.
  static Point Centre(int id) {
    var e = elements[id - 1];
    var r = rects[id - 1];
    try {
      System.Windows.Rect now = System.Windows.Rect.Empty;
      if (Uia(() => { now = e.Current.BoundingRectangle; }, 1500) && !now.IsEmpty && !double.IsInfinity(now.X) && now.Width >= 1) r = now;
    } catch { }
    return new Point((int)(r.X + r.Width / 2), (int)(r.Y + r.Height / 2));
  }

  static void PressElement(int id) {
    var e = elements[id - 1];
    bool returned;
    Exception failed = null;
    try {
      returned = Uia(() => {
        object p;
        if (e.TryGetCurrentPattern(InvokePattern.Pattern, out p)) { ((InvokePattern)p).Invoke(); return; }
        if (e.TryGetCurrentPattern(TogglePattern.Pattern, out p)) { ((TogglePattern)p).Toggle(); return; }
        if (e.TryGetCurrentPattern(SelectionItemPattern.Pattern, out p)) { ((SelectionItemPattern)p).Select(); return; }
        if (e.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out p)) {
          var ec = (ExpandCollapsePattern)p;
          if (ec.Current.ExpandCollapseState == ExpandCollapseState.Expanded) ec.Collapse(); else ec.Expand();
          return;
        }
        throw new NotSupportedException();   // nothing to invoke
      }, 3000);
    } catch (Exception x) { failed = x; returned = true; }
    if (!returned || failed == null) return;   // done, or still busy doing it (a dialog opened, a page loading): it went through
    if (!(failed is NotSupportedException)) Console.Error.WriteLine("[hands] press #" + id + " refused, clicking instead: " + failed.GetType().Name + " " + failed.Message);
    if (Gone(e)) throw new Fail("element #" + id + " is gone: the screen changed (it may have worked). Look again");
    Click(Centre(id), "left", 1, new ushort[0]);   // what you'd do: a real click on its centre
  }

  static void FocusElement(int id) {
    var e = elements[id - 1];
    bool ok = false;
    try { ok = Uia(() => e.SetFocus(), 2000); } catch (Exception x) { Console.Error.WriteLine("[hands] focus #" + id + " refused, clicking instead: " + x.Message); }
    if (!ok) Click(Centre(id), "left", 1, new ushort[0]);
  }

  // What the model reads when something still fails: plain words, not a COM error code.
  static string Explain(Exception e) {
    if (e is Fail) return e.Message;
    Console.Error.WriteLine("[hands] " + e);
    if (e is ElementNotAvailableException) return "that part of the screen is gone (it changed). Look again";
    if (e is COMException) return "the app didn't let me do that through its controls (0x" + ((COMException)e).ErrorCode.ToString("X8") + "). Click it instead";
    if (e is TimeoutException) return "the app didn't answer in time. Look again";
    return e.GetType().Name + ": " + e.Message;
  }

  // ---- screenshots ----

  static string Shot(int[] region, int max, long quality) {
    var screen = Screen.PrimaryScreen.Bounds;
    var area = region != null && region.Length == 4 ? new Rectangle(region[0], region[1], Math.Max(1, region[2]), Math.Max(1, region[3])) : screen;
    using (var full = new Bitmap(area.Width, area.Height, PixelFormat.Format24bppRgb)) {
      using (var g = Graphics.FromImage(full)) g.CopyFromScreen(area.X, area.Y, 0, 0, area.Size, CopyPixelOperation.SourceCopy);
      double s = Math.Min(1.0, (double)max / Math.Max(area.Width, area.Height));
      if (region != null) s = (double)max / Math.Max(area.Width, area.Height);   // a zoom fills the picture
      int w = Math.Max(1, (int)Math.Round(area.Width * s)), h = Math.Max(1, (int)Math.Round(area.Height * s));
      using (var small = new Bitmap(w, h, PixelFormat.Format24bppRgb)) {
        using (var g = Graphics.FromImage(small)) {
          g.InterpolationMode = InterpolationMode.HighQualityBicubic;
          g.DrawImage(full, 0, 0, w, h);
        }
        var codec = ImageCodecInfo.GetImageEncoders().First(c => c.FormatID == ImageFormat.Jpeg.Guid);
        var ps = new EncoderParameters(1);
        ps.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, quality);
        using (var ms = new MemoryStream()) { small.Save(ms, codec, ps); return Convert.ToBase64String(ms.ToArray()); }
      }
    }
  }

  // ---- reading the screen: Windows' own OCR (Windows.Media.Ocr), on this PC, nothing to install ----
  // Reached through reflection: the csc that ships with Windows can't reference the split WinRT metadata,
  // but the runtime projects these types fine (PowerShell does the same).

  static Type WinRT(string name, string asm) { return Type.GetType(name + ", " + asm + ", ContentType=WindowsRuntime", true); }
  static MethodInfo asTask;
  static object Await(object op, Type result) {
    if (asTask == null) asTask = Assembly.Load("System.Runtime.WindowsRuntime, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089")
      .GetType("System.WindowsRuntimeSystemExtensions").GetMethods()
      .First(m => m.Name == "AsTask" && m.GetParameters().Length == 1 && m.GetParameters()[0].ParameterType.Name == "IAsyncOperation`1");
    var task = (Task)asTask.MakeGenericMethod(result).Invoke(null, new[] { op });
    if (!task.Wait(15000)) throw new Fail("reading the screen took too long");
    return task.GetType().GetProperty("Result").GetValue(task, null);
  }
  static object Prop(object o, string name) { return o.GetType().GetProperty(name).GetValue(o, null); }

  /** The text in a picture file: every line with its box (screen pixels when it is a screenshot). */
  static Dictionary<string, object> Ocr(string file) {
    Type SF = WinRT("Windows.Storage.StorageFile", "Windows.Storage"), RAS = WinRT("Windows.Storage.Streams.IRandomAccessStream", "Windows.Storage"),
      FAM = WinRT("Windows.Storage.FileAccessMode", "Windows.Storage"), BD = WinRT("Windows.Graphics.Imaging.BitmapDecoder", "Windows.Graphics"),
      SB = WinRT("Windows.Graphics.Imaging.SoftwareBitmap", "Windows.Graphics"), OE = WinRT("Windows.Media.Ocr.OcrEngine", "Windows.Foundation"),
      OR = WinRT("Windows.Media.Ocr.OcrResult", "Windows.Foundation");
    var engine = OE.GetMethod("TryCreateFromUserProfileLanguages").Invoke(null, null);
    if (engine == null) throw new Fail("Windows has no OCR language installed: add one in Settings > Time & language > Language");
    var sf = Await(SF.GetMethod("GetFileFromPathAsync").Invoke(null, new object[] { Path.GetFullPath(file) }), SF);
    var stream = Await(SF.GetMethod("OpenAsync", new[] { FAM }).Invoke(sf, new[] { Enum.ToObject(FAM, 0) }), RAS);
    try {
      var decoder = Await(BD.GetMethod("CreateAsync", new[] { RAS }).Invoke(null, new[] { stream }), BD);
      var bitmap = Await(BD.GetMethod("GetSoftwareBitmapAsync", Type.EmptyTypes).Invoke(decoder, null), SB);
      var result = Await(OE.GetMethod("RecognizeAsync").Invoke(engine, new[] { bitmap }), OR);
      var lines = new List<object>();
      var text = new StringBuilder();
      foreach (var line in (IEnumerable)Prop(result, "Lines")) {
        string t = (string)Prop(line, "Text");
        double x0 = double.MaxValue, y0 = double.MaxValue, x1 = 0, y1 = 0;
        foreach (var word in (IEnumerable)Prop(line, "Words")) {
          var r = Prop(word, "BoundingRect");
          double x = Convert.ToDouble(Prop(r, "X")), y = Convert.ToDouble(Prop(r, "Y"));
          x0 = Math.Min(x0, x); y0 = Math.Min(y0, y);
          x1 = Math.Max(x1, x + Convert.ToDouble(Prop(r, "Width"))); y1 = Math.Max(y1, y + Convert.ToDouble(Prop(r, "Height")));
        }
        text.AppendLine(t);
        if (x0 != double.MaxValue) lines.Add(new Dictionary<string, object> { { "text", t }, { "x", (int)x0 }, { "y", (int)y0 }, { "w", (int)(x1 - x0) }, { "h", (int)(y1 - y0) } });
      }
      ((IDisposable)bitmap).Dispose();
      return new Dictionary<string, object> { { "text", text.ToString().TrimEnd() }, { "lines", lines } };
    } finally { ((IDisposable)stream).Dispose(); }
  }

  /** The screen (or a picture file) read: its text, and with png the screenshot itself (lossless, for QR codes). */
  static Dictionary<string, object> Read(string file, bool png) {
    if (file != "") return Ocr(file);
    var area = Screen.PrimaryScreen.Bounds;
    string tmp = Path.Combine(Path.GetTempPath(), "bob-read-" + Process.GetCurrentProcess().Id + ".png");
    try {
      using (var bmp = new Bitmap(area.Width, area.Height, PixelFormat.Format24bppRgb)) {
        using (var g = Graphics.FromImage(bmp)) g.CopyFromScreen(area.X, area.Y, 0, 0, area.Size, CopyPixelOperation.SourceCopy);
        bmp.Save(tmp, ImageFormat.Png);
      }
      var out_ = Ocr(tmp);
      if (png) out_["png"] = Convert.ToBase64String(File.ReadAllBytes(tmp));
      return out_;
    } finally { try { File.Delete(tmp); } catch { } }
  }

  // ---- apps ----

  static void Open(string target) {
    var psi = new ProcessStartInfo(target) { UseShellExecute = true };
    Process.Start(psi);
  }

  // Closes the windows of a running app by name ("notepad", "Google Chrome"). Never launches one.
  static string Quit(string name) {
    string want = name.Trim().ToLowerInvariant().Replace(" ", "");
    foreach (var h in OrdinaryWindows()) {
      string app = AppName(h);
      uint pid; Native.GetWindowThreadProcessId(h, out pid);
      string proc = "";
      try { proc = Process.GetProcessById((int)pid).ProcessName; } catch { }
      string a = app.ToLowerInvariant().Replace(" ", ""), p = proc.ToLowerInvariant();
      if (a == want || p == want || a.StartsWith(want) || p.StartsWith(want) || (want.Length >= 4 && a.Contains(want))) {
        int closed = 0;
        foreach (var w in OrdinaryWindows()) {
          uint wp; Native.GetWindowThreadProcessId(w, out wp);
          if (wp == pid) { Native.PostMessage(w, 0x0010 /* WM_CLOSE */, IntPtr.Zero, IntPtr.Zero); closed++; }
        }
        return "quit " + app + (closed > 1 ? " (" + closed + " windows)" : "");
      }
    }
    return name + " isn't open";
  }

  // ---- the machine, for his ambient watchers ----

  static Dictionary<string, object> Sys() {
    var li = new Native.LASTINPUTINFO { cbSize = 8 };
    Native.GetLastInputInfo(ref li);
    long idle = (uint)Environment.TickCount - li.dwTime;
    Native.SYSTEM_POWER_STATUS ps;
    int pct = 100; bool discharging = false;
    if (Native.GetSystemPowerStatus(out ps) && (ps.BatteryFlag & 128) == 0 && ps.BatteryLifePercent <= 100) {
      pct = ps.BatteryLifePercent; discharging = ps.ACLineStatus == 0;
    }
    return new Dictionary<string, object> { { "idleMs", idle }, { "battery", pct }, { "discharging", discharging } };
  }

  // Spotify's window title is "Artist - Song" while playing, and "Spotify ..." while paused.
  static Dictionary<string, object> Music() {
    foreach (var p in Process.GetProcessesByName("Spotify")) {
      string t;
      try { t = p.MainWindowTitle; } catch { continue; }
      if (string.IsNullOrEmpty(t)) continue;
      var track = new Dictionary<string, object> { { "app", "Spotify" }, { "name", "" }, { "artist", "" }, { "playing", false } };
      int dash = t.IndexOf(" - ");
      if (!t.StartsWith("Spotify") && dash > 0) { track["artist"] = t.Substring(0, dash); track["name"] = t.Substring(dash + 3); track["playing"] = true; }
      return new Dictionary<string, object> { { "track", track } };
    }
    return new Dictionary<string, object> { { "track", null } };
  }

  // ---- clipboard (dictation's paste): STA thread, text only ----

  static void Paste(string text) {
    string saved = null;
    RunSta(() => { try { if (Clipboard.ContainsText()) saved = Clipboard.GetText(); } catch { } Clipboard.SetText(string.IsNullOrEmpty(text) ? " " : text); });
    Press("ctrl+v", 1);
    Thread.Sleep(500);   // after the app has read it
    RunSta(() => { try { if (saved != null) Clipboard.SetText(saved); else Clipboard.Clear(); } catch { } });
  }
  static string Clip() {   // what a paste would put in, "" for a picture or nothing
    string text = "";
    RunSta(() => { if (Clipboard.ContainsText()) text = Clipboard.GetText(); });
    return text;
  }
  static void RunSta(Action a) {
    Exception err = null;
    var t = new Thread(() => { try { a(); } catch (Exception e) { err = e; } });
    t.SetApartmentState(ApartmentState.STA);
    t.Start(); t.Join();
    if (err != null) throw new Fail(err.Message);
  }

  // ---- his drop cursor and bubble: a click-through window on the hook thread, kept out of screenshots ----

  public static Overlay ui;
  public static Glow glow;
  static void OnUi(Action a) { if (ui != null) try { ui.Invoke(a); } catch { } }
  static void Glide(Point to) {
    if (ui == null || !ui.IsUp) return;
    PointF from = ui.Drop;
    for (int i = 1; i <= 10; i++) {
      float t = i / 10f, e = t * t * (3 - 2 * t);
      var p = new PointF(from.X + (to.X - from.X) * e, from.Y + (to.Y - from.Y) * e);
      OnUi(() => ui.MoveDrop(p));
      Thread.Sleep(18);
    }
  }

  // ---- Esc twice within 0.6 s, anywhere: stop. Ctrl+Win held: dictation (the Mac's Fn). One low-level hook. ----

  static Native.HookProc hookProc;   // kept alive: the GC must not collect a delegate Windows still calls
  static DateTime lastEsc = DateTime.MinValue;
  static bool ctrlDown, winDown, dictating, otherKey;
  static void Event(Dictionary<string, object> e) { ThreadPool.QueueUserWorkItem(_ => Send(e)); }   // never block the hook

  static IntPtr OnKey(int code, IntPtr w, IntPtr l) {
    if (code < 0) return Native.CallNextHookEx(IntPtr.Zero, code, w, l);
    var k = (Native.KBDLLHOOKSTRUCT)Marshal.PtrToStructure(l, typeof(Native.KBDLLHOOKSTRUCT));
    if ((k.flags & 0x10) != 0) return Native.CallNextHookEx(IntPtr.Zero, code, w, l);   // our own SendInput
    int msg = (int)w;
    bool down = msg == 0x0100 || msg == 0x0104, up = msg == 0x0101 || msg == 0x0105;
    uint vk = k.vkCode;
    bool isCtrl = vk == 0xA2 || vk == 0xA3 || vk == 0x11, isWin = vk == 0x5B || vk == 0x5C;
    if (down) {
      if (vk == 0x1B) {
        if ((DateTime.Now - lastEsc).TotalSeconds < 0.6) { Event(new Dictionary<string, object> { { "event", "stop" } }); lastEsc = DateTime.MinValue; }
        else lastEsc = DateTime.Now;
      }
      if (isCtrl) ctrlDown = true;
      else if (isWin) winDown = true;
      else if (ctrlDown || winDown) {   // a shortcut (Ctrl+Win+D, Ctrl+C), not dictation
        otherKey = true;
        if (dictating) { dictating = false; Event(new Dictionary<string, object> { { "event", "fn" }, { "cancel", true } }); }
      }
      if (ctrlDown && winDown && !dictating && !otherKey) { dictating = true; Event(new Dictionary<string, object> { { "event", "fn" }, { "down", true } }); }
    } else if (up) {
      bool was = dictating;
      if (isCtrl) ctrlDown = false;
      if (isWin) winDown = false;
      if (dictating && (isCtrl || isWin)) { dictating = false; Event(new Dictionary<string, object> { { "event", "fn" }, { "down", false } }); }
      if (!ctrlDown && !winDown) otherKey = false;
      if (was && isWin) {
        // Win let go on its own opens the Start menu: a key no one uses first, then Win up, both our own.
        Input(Key(0xE8, true, 0), Key(0xE8, false, 0), Key((ushort)vk, false, 0));
        return new IntPtr(1);
      }
    }
    return Native.CallNextHookEx(IntPtr.Zero, code, w, l);
  }

  static void StartUi() {
    var ready = new ManualResetEvent(false);
    var t = new Thread(() => {
      ui = new Overlay();
      var h = ui.Handle;   // made now, so Invoke works while it's hidden
      Native.SetWindowDisplayAffinity(h, 0x11 /* WDA_EXCLUDEFROMCAPTURE: not in his own screenshots */);
      glow = new Glow();
      Native.SetWindowDisplayAffinity(glow.Handle, 0x11);
      hookProc = OnKey;
      Native.SetWindowsHookEx(13 /* WH_KEYBOARD_LL */, hookProc, Native.GetModuleHandle(null), 0);
      ready.Set();
      Application.Run();   // the hook and the overlay need a message loop
    });
    t.IsBackground = true;
    t.SetApartmentState(ApartmentState.STA);
    t.Start();
    ready.WaitOne(5000);
  }

  // ---- talking over a pipe when elevated ----

  static Stream OpenPipe(string name, string token, string sid) {
    if (string.IsNullOrEmpty(sid)) sid = WindowsIdentity.GetCurrent().User.Value;
    // Only that user (and SYSTEM) may open it, and a normal, medium-integrity Bob may write to this elevated one.
    string sddl = "D:P(A;;GA;;;" + sid + ")(A;;GA;;;SY)S:(ML;;NW;;;ME)";
    IntPtr sd; uint size;
    if (!Native.ConvertStringSecurityDescriptorToSecurityDescriptor(sddl, 1, out sd, out size)) throw new Fail("bad security descriptor");
    var sa = new Native.SECURITY_ATTRIBUTES { nLength = Marshal.SizeOf(typeof(Native.SECURITY_ATTRIBUTES)), lpSecurityDescriptor = sd };
    // DUPLEX | FIRST_PIPE_INSTANCE (no squatting on the name); REJECT_REMOTE_CLIENTS; one client.
    var h = Native.CreateNamedPipe(@"\\.\pipe\" + name, 0x3 | 0x00080000, 0x8, 1, 65536, 65536, 0, ref sa);
    if (h.IsInvalid) throw new Fail("couldn't make the pipe: " + Marshal.GetLastWin32Error());
    var connected = new ManualResetEvent(false);
    var t = new Thread(() => { Native.ConnectNamedPipe(h, IntPtr.Zero); connected.Set(); });
    t.IsBackground = true; t.Start();
    if (!connected.WaitOne(60000)) Environment.Exit(2);   // Bob never came: don't linger elevated
    var pipe = new NamedPipeServerStream(PipeDirection.InOut, false, true, h);
    var first = ReadLine(pipe);
    if (first != token) Environment.Exit(3);
    return pipe;
  }
  static string ReadLine(Stream s) {
    var bytes = new List<byte>();
    int b;
    while ((b = s.ReadByte()) >= 0 && b != '\n') { bytes.Add((byte)b); if (bytes.Count > 4096) break; }
    return Encoding.UTF8.GetString(bytes.ToArray()).Trim();
  }

  // ---- commands ----

  static Point? Pt(Dictionary<string, object> cmd, string key) {
    object v;
    if (!cmd.TryGetValue(key, out v) || v == null) return null;
    var a = v as ArrayList;
    if (a == null || a.Count != 2) return null;
    return new Point((int)Math.Round(Convert.ToDouble(a[0])), (int)Math.Round(Convert.ToDouble(a[1])));
  }
  static string Str(Dictionary<string, object> cmd, string key, string dflt) {
    object v; return cmd.TryGetValue(key, out v) && v != null ? Convert.ToString(v) : dflt;
  }
  static int Int(Dictionary<string, object> cmd, string key, int dflt) {
    object v; return cmd.TryGetValue(key, out v) && v != null ? Convert.ToInt32(v) : dflt;
  }
  static ushort[] Mods(Dictionary<string, object> cmd) {
    var s = Str(cmd, "mods", "");
    if (s.Length == 0) return new ushort[0];
    ushort[] m; ushort k; Parse(s, out m, out k);
    return m;
  }

  static readonly Dictionary<string, object> OK = new Dictionary<string, object>();

  static Dictionary<string, object> Handle(Dictionary<string, object> cmd, Action<Dictionary<string, object>> later) {
    string op = Str(cmd, "op", "");
    var at = Pt(cmd, "at") ?? Pointer();
    switch (op) {
      case "info":
      case "permissions": {
        var b = Screen.PrimaryScreen.Bounds;
        return new Dictionary<string, object> { { "width", b.Width }, { "height", b.Height }, { "accessibility", true }, { "screen", true }, { "elevated", selfElevated } };
      }
      case "show": {
        bool visible = cmd.ContainsKey("visible") && cmd["visible"] is bool && (bool)cmd["visible"];
        object f; bool? follow = cmd.TryGetValue("follow", out f) && f is bool ? (bool?)(bool)f : null;
        OnUi(() => { if (follow.HasValue) ui.Follow = follow.Value; ui.SetShown(visible); });
        return OK;
      }
      case "say": {
        string text = Str(cmd, "text", ""); int ms = Int(cmd, "ms", 4000);
        OnUi(() => ui.Say(text, ms));
        return OK;
      }
      case "point": Glide(at); return OK;   // only the drop moves: shows where an element action lands
      case "target": return Target();
      case "inspect": return Inspect(Pt(cmd, "at"));
      case "elements": {
        var r = ReadElements(Int(cmd, "limit", 150));
        // Chromium and Electron apps build their tree only once a screen reader asks: the first look wakes it.
        if (((List<object>)r["elements"]).Count < 5) { Thread.Sleep(300); r = ReadElements(Int(cmd, "limit", 150)); }
        return r;
      }
      case "press": PressElement(ElementId(cmd)); return OK;
      case "focus": FocusElement(ElementId(cmd)); return OK;
      case "cursor": { var p = Pointer(); return new Dictionary<string, object> { { "x", p.X }, { "y", p.Y } }; }
      case "move": Glide(at); MoveTo(at); return OK;
      case "click": Click(at, Str(cmd, "button", "left"), Int(cmd, "count", 1), Mods(cmd)); return OK;
      case "down": case "up": {
        MoveTo(at);
        var mods = Mods(cmd);
        if (op == "down") { foreach (var m in mods) Input(Key(m, true, 0)); Input(Mouse(M_LEFTDOWN, 0)); }
        else { Input(Mouse(M_LEFTUP, 0)); foreach (var m in mods.Reverse()) Input(Key(m, false, 0)); }
        return OK;
      }
      case "drag": {
        var from = Pt(cmd, "from");
        if (!from.HasValue) throw new Fail("drag needs from");
        var mods = Mods(cmd);
        MoveTo(from.Value);
        foreach (var m in mods) Input(Key(m, true, 0));
        Input(Mouse(M_LEFTDOWN, 0));
        for (int i = 1; i <= 12; i++) {   // a few steps, so apps see a drag and not a jump
          double t = i / 12.0;
          Native.SetCursorPos((int)(from.Value.X + (at.X - from.Value.X) * t), (int)(from.Value.Y + (at.Y - from.Value.Y) * t));
          Thread.Sleep(16);
        }
        Input(Mouse(M_LEFTUP, 0));
        foreach (var m in mods.Reverse()) Input(Key(m, false, 0));
        return OK;
      }
      case "scroll": Scroll(at, Str(cmd, "direction", "down"), Int(cmd, "amount", 3), Mods(cmd)); return OK;
      case "type": TypeText(Str(cmd, "text", "")); return OK;
      case "key": Press(Str(cmd, "text", ""), Int(cmd, "repeat", 1)); return OK;
      case "hold": {   // holds modifiers (and a key) down for `seconds`, without blocking other commands
        ushort[] mods; ushort key;
        Parse(Str(cmd, "text", ""), out mods, out key);
        double secs = Math.Min(cmd.ContainsKey("seconds") && cmd["seconds"] != null ? Convert.ToDouble(cmd["seconds"]) : 1, 300);
        foreach (var m in mods) Input(Key(m, true, 0));
        if (key != 0) Input(Key(key, true, 0));
        var timer = new Thread(() => {
          Thread.Sleep((int)(secs * 1000));
          if (key != 0) Input(Key(key, false, 0));
          foreach (var m in mods.Reverse()) Input(Key(m, false, 0));
          later(OK);
        });
        timer.IsBackground = true;
        timer.Start();
        return null;   // answered by the timer
      }
      case "paste": Paste(Str(cmd, "text", "")); return OK;
      case "clip": return new Dictionary<string, object> { { "text", Clip() } };
      case "copy": { string t = Str(cmd, "text", ""); RunSta(() => Clipboard.SetText(t == "" ? " " : t)); return OK; }
      case "display_off": Native.PostMessage((IntPtr)0xFFFF, 0x0112 /* WM_SYSCOMMAND */, (IntPtr)0xF170 /* SC_MONITORPOWER */, (IntPtr)2); return OK;
      case "lock": Native.LockWorkStation(); return OK;
      case "glow": {   // the screen's edge lights up while he looks at it or works on it
        bool on = cmd.ContainsKey("on") && cmd["on"] is bool && (bool)cmd["on"];
        string mode = Str(cmd, "mode", "work");
        if (glow != null) try { glow.Invoke((Action)(() => glow.Set(on, mode))); } catch { }
        return OK;
      }
      case "shot": {
        int[] region = null;
        object r;
        if (cmd.TryGetValue("region", out r) && r is ArrayList && ((ArrayList)r).Count == 4)
          region = ((ArrayList)r).Cast<object>().Select(x => (int)Math.Round(Convert.ToDouble(x))).ToArray();
        return new Dictionary<string, object> { { "data", Shot(region, Int(cmd, "max", 1024), Int(cmd, "quality", 70)) } };
      }
      case "open": Open(Str(cmd, "target", "")); return OK;
      case "quit": return new Dictionary<string, object> { { "did", Quit(Str(cmd, "app", "")) } };
      case "activate": return Activate(Str(cmd, "app", ""));
      case "sys": return Sys();
      case "music": return Music();
      case "duck": {   // quiet while he listens: other apps' sound down, so music and videos don't drown you out
        bool on = cmd.ContainsKey("on") && cmd["on"] is bool && (bool)cmd["on"];
        double level = cmd.ContainsKey("level") && cmd["level"] != null ? Convert.ToDouble(cmd["level"]) : 0.15;
        var except = new List<string>();
        object ex;
        if (cmd.TryGetValue("except", out ex) && ex is ArrayList) foreach (var n in (ArrayList)ex) if (n is string) except.Add((string)n);
        return new Dictionary<string, object> { { "ducked", Quiet.Duck(on, (float)Math.Max(0, Math.Min(1, level)), except) } };
      }
      case "awake": {   // held by the UI thread, which lives as long as we do
        bool on = cmd.ContainsKey("on") && cmd["on"] is bool && (bool)cmd["on"];
        OnUi(() => Native.SetThreadExecutionState(on ? 0x80000001u /* CONTINUOUS | SYSTEM_REQUIRED */ : 0x80000000u));
        return OK;
      }
      case "whoami":
        return new Dictionary<string, object> { { "sid", WindowsIdentity.GetCurrent().User.Value }, { "elevated", selfElevated } };
      case "read": return Read(Str(cmd, "file", ""), cmd.ContainsKey("png") && cmd["png"] is bool && (bool)cmd["png"]);
      case "transcribe": throw new Fail("on-device speech isn't on Windows yet; set up Whisper instead");
      default: throw new Fail("unknown op " + op);
    }
  }

  static int Main(string[] args) {
    try { if (!Native.SetProcessDpiAwarenessContext(new IntPtr(-4))) Native.SetProcessDPIAware(); } catch { Native.SetProcessDPIAware(); }
    stdout = Console.OpenStandardOutput();
    if (args.Contains("--selftest")) {   // run by the test suite: key parsing only
      ushort[] m; ushort k;
      Parse("ctrl+shift+Tab", out m, out k);
      if (!(m.Contains((ushort)0x11) && m.Contains((ushort)0x10) && k == 0x09)) return 1;
      Parse("super+r", out m, out k);
      if (!(m.Contains((ushort)0x5B) && k == 'R')) return 1;
      Parse("Page_Down", out m, out k);
      if (k != 0x22) return 1;
      foreach (var bad in new[] { "hyper+q", " Return", "\r", "ctrl+\n" }) {   // only spellings the risk check knows too
        try { Parse(bad, out m, out k); return 1; } catch (Fail) { }
      }
      Console.WriteLine("ok");
      return 0;
    }
    Stream input = Console.OpenStandardInput();
    int pi = Array.IndexOf(args, "--pipe");
    if (pi >= 0 && pi + 1 < args.Length) {
      int ti = Array.IndexOf(args, "--token"), si = Array.IndexOf(args, "--sid");
      var pipe = OpenPipe(args[pi + 1], ti >= 0 && ti + 1 < args.Length ? args[ti + 1] : Guid.NewGuid().ToString(), si >= 0 && si + 1 < args.Length ? args[si + 1] : null);
      input = pipe; stdout = pipe;
    }
    Quiet.Recover();   // a helper that died while you talked left your music quiet: put it back
    StartUi();
    var stdin = new StreamReader(input, new UTF8Encoding(false));
    string line;
    while ((line = stdin.ReadLine()) != null) {
      Dictionary<string, object> cmd;
      try { cmd = json.Deserialize<Dictionary<string, object>>(line); } catch { continue; }
      if (cmd == null) continue;
      object id = cmd.ContainsKey("id") ? cmd["id"] : 0;
      Action<Dictionary<string, object>> reply = r => {
        var o = new Dictionary<string, object>(r);
        o["id"] = id; o["ok"] = true;
        Send(o);
      };
      try {
        var r = Handle(cmd, reply);
        if (r != null) reply(r);
      } catch (Exception e) {
        string msg = Explain(e);
        Send(new Dictionary<string, object> { { "id", id }, { "error", msg } });
      }
    }
    Quiet.Duck(false, 1, null);
    return 0;
  }
}

// His drop: a small blue drop with a white rim, and a dark bubble beside it for what he's saying.
class Overlay : Form {
  public bool Follow = true, IsUp;
  public PointF Drop;
  string bubble = "";
  readonly System.Windows.Forms.Timer follow = new System.Windows.Forms.Timer { Interval = 33 };
  readonly System.Windows.Forms.Timer hideBubble = new System.Windows.Forms.Timer();
  static readonly Font font = new Font("Segoe UI", 10f);
  const int R = 9, PAD = 4;

  public Overlay() {
    FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; TopMost = true; StartPosition = FormStartPosition.Manual;
    BackColor = Color.Magenta; TransparencyKey = Color.Magenta; DoubleBuffered = true;
    Bounds = new Rectangle(-100, -100, 2 * (R + PAD), 2 * (R + PAD));
    follow.Tick += (s, e) => { if (Follow && IsUp) { var p = Hands.Pointer(); MoveDrop(new PointF(p.X + 14, p.Y + 18)); } };
    follow.Start();
    hideBubble.Tick += (s, e) => { hideBubble.Stop(); bubble = ""; Layout2(); };
  }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams {
    get {
      var cp = base.CreateParams;
      cp.ExStyle |= 0x80000 /* LAYERED */ | 0x20 /* TRANSPARENT */ | 0x80 /* TOOLWINDOW */ | 0x08000000 /* NOACTIVATE */ | 0x8 /* TOPMOST */;
      return cp;
    }
  }

  public void SetShown(bool on) {
    if (on && !IsUp) { var p = Hands.Pointer(); Drop = new PointF(p.X + 14, p.Y + 18); Layout2(); Show(); }
    if (!on && IsUp) { Hide(); bubble = ""; }
    IsUp = on;
  }
  public void Say(string text, int ms) {
    bubble = text ?? "";
    hideBubble.Stop();
    if (ms > 0) { hideBubble.Interval = ms; hideBubble.Start(); }
    Layout2();
  }
  public void MoveDrop(PointF p) { Drop = p; Layout2(); }

  Size BubbleSize() {
    if (bubble.Length == 0) return Size.Empty;
    var sz = TextRenderer.MeasureText(bubble, font, new Size(300, 400), TextFormatFlags.WordBreak);
    return new Size(Math.Min(300, sz.Width) + 16, Math.Min(400, sz.Height) + 10);
  }
  void Layout2() {
    var b = BubbleSize();
    int w = 2 * (R + PAD) + (b.Width > 0 ? b.Width + 6 : 0), h = Math.Max(2 * (R + PAD), b.Height);
    var loc = new Point((int)Drop.X - R - PAD, (int)Drop.Y - R - PAD);
    if (Size != new Size(w, h)) Size = new Size(w, h);
    if (Location != loc) Location = loc;
    Invalidate();
  }
  protected override void OnPaint(PaintEventArgs e) {
    var g = e.Graphics;   // no anti-aliasing: it would fringe pink against the transparency key
    g.FillEllipse(Brushes.White, PAD - 2, PAD - 2, 2 * R + 4, 2 * R + 4);
    using (var blue = new SolidBrush(Color.FromArgb(59, 130, 246))) g.FillEllipse(blue, PAD, PAD, 2 * R, 2 * R);
    var b = BubbleSize();
    if (b.Width == 0) return;
    var rect = new Rectangle(2 * (R + PAD) + 6, 0, b.Width - 1, b.Height - 1);
    using (var dark = new SolidBrush(Color.FromArgb(31, 41, 55))) g.FillRectangle(dark, rect);
    TextRenderer.DrawText(g, bubble, font, new Rectangle(rect.X + 8, rect.Y + 5, rect.Width - 16, rect.Height - 10), Color.White, Color.FromArgb(31, 41, 55), TextFormatFlags.WordBreak);
  }
}


// A soft glow around the edge of the screen while Bob looks at it ("look": one bright pulse) or works on it ("work":
// breathing until he's done). Per-pixel alpha through UpdateLayeredWindow; click-through and kept out of screenshots.
class Glow : Form {
  IntPtr memDc = IntPtr.Zero, bmp = IntPtr.Zero, old = IntPtr.Zero;
  string mode = "";
  bool on;
  double phase;
  readonly System.Windows.Forms.Timer tick = new System.Windows.Forms.Timer { Interval = 40 };
  const int EDGE = 26;

  public Glow() {
    FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; TopMost = true; StartPosition = FormStartPosition.Manual;
    Bounds = Screen.PrimaryScreen.Bounds;
    tick.Tick += (s, e) => Step();
  }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams {
    get {
      var cp = base.CreateParams;
      cp.ExStyle |= 0x80000 /* LAYERED */ | 0x20 /* TRANSPARENT */ | 0x80 /* TOOLWINDOW */ | 0x08000000 /* NOACTIVATE */ | 0x8 /* TOPMOST */;
      return cp;
    }
  }

  void Draw(Color tint) {
    Free();
    var area = Screen.PrimaryScreen.Bounds;
    Bounds = area;
    using (var art = new Bitmap(area.Width, area.Height, PixelFormat.Format32bppArgb)) {
      using (var g = Graphics.FromImage(art)) {
        g.Clear(Color.FromArgb(0, 0, 0, 0));
        for (int i = 0; i < EDGE; i++) {
          double f = 1.0 - (double)i / EDGE;
          using (var pen = new Pen(Color.FromArgb((int)(200 * f * f), tint), 1)) g.DrawRectangle(pen, i, i, area.Width - 1 - 2 * i, area.Height - 1 - 2 * i);
        }
      }
      IntPtr screen = Native.GetDC(IntPtr.Zero);
      memDc = Native.CreateCompatibleDC(screen);
      Native.ReleaseDC(IntPtr.Zero, screen);
      bmp = art.GetHbitmap(Color.FromArgb(0));
      old = Native.SelectObject(memDc, bmp);
    }
  }
  void Free() {
    if (memDc == IntPtr.Zero) return;
    Native.SelectObject(memDc, old); Native.DeleteObject(bmp); Native.DeleteDC(memDc);
    memDc = bmp = IntPtr.Zero;
  }
  void Render(double level) {
    if (memDc == IntPtr.Zero) return;
    var pos = new Native.POINT { X = Left, Y = Top };
    var size = new Native.SIZE { W = Width, H = Height };
    var at = new Native.POINT();
    var blend = new Native.BLEND { Op = 0, Flags = 0, Alpha = (byte)Math.Max(0, Math.Min(255, (int)(255 * level))), Format = 1 /* AC_SRC_ALPHA */ };
    IntPtr screen = Native.GetDC(IntPtr.Zero);
    Native.UpdateLayeredWindow(Handle, screen, ref pos, ref size, memDc, ref at, 0, ref blend, 2 /* ULW_ALPHA */);
    Native.ReleaseDC(IntPtr.Zero, screen);
  }

  public void Set(bool turnOn, string how) {
    if (turnOn) {
      if (!on || how != mode) Draw(how == "look" ? Color.FromArgb(103, 232, 249) : Color.FromArgb(129, 140, 248));
      mode = how; on = true; phase = 0;
      Render(0);
      if (!Visible) Show();
      tick.Start();
    } else if (on) { on = false; phase = 0; tick.Start(); }   // fades out in Step
  }
  void Step() {
    phase += tick.Interval / 1000.0;
    double level;
    if (!on) { level = Math.Max(0, 0.8 - phase * 3); if (level <= 0) { tick.Stop(); Hide(); Free(); return; } }
    else if (mode == "look") { level = phase < 0.2 ? phase / 0.2 : Math.Max(0, 1 - (phase - 0.6) / 0.5); if (phase > 1.1) { on = false; tick.Stop(); Hide(); Free(); return; } }
    else level = Math.Min(1, phase / 0.3) * (0.65 + 0.35 * Math.Sin(phase * 3.2));   // breathing
    Render(level);
  }
}


// Quiet while he listens. The microphone's echo cancellation only removes sound Bob himself plays: Spotify, a video in
// Brave or a game go straight into the mic, and Whisper writes down the lyrics instead of you. So for as long as he
// listens, every other app playing sound is turned down in Windows' volume mixer (its own per-app volume, which
// your Volume slider doesn't move), then put back. Put back only if you didn't change it meanwhile; put back by
// itself after 90 s whatever happens; and noted in a file, so a helper that was killed mid-sentence is undone by
// the next one (Windows remembers per-app volumes, even across restarts).
static class Quiet {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator { [PreserveSig] int EnumAudioEndpoints(int flow, int state, out IMMDeviceCollection devices); }
  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceCollection { [PreserveSig] int GetCount(out int n); [PreserveSig] int Item(int i, out IMMDevice device); }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice { [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionManager2 {
    [PreserveSig] int GetAudioSessionControl(IntPtr guid, int flags, out IntPtr ctl);
    [PreserveSig] int GetSimpleAudioVolume(IntPtr guid, int flags, out IntPtr vol);
    [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator e);
  }
  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionEnumerator { [PreserveSig] int GetCount(out int n); [PreserveSig] int GetSession(int i, [MarshalAs(UnmanagedType.IUnknown)] out object s); }
  [ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl2 {
    [PreserveSig] int GetState(out int state);
    [PreserveSig] int GetDisplayName(out IntPtr s);
    [PreserveSig] int SetDisplayName(IntPtr s, IntPtr ctx);
    [PreserveSig] int GetIconPath(out IntPtr s);
    [PreserveSig] int SetIconPath(IntPtr s, IntPtr ctx);
    [PreserveSig] int GetGroupingParam(out Guid g);
    [PreserveSig] int SetGroupingParam(IntPtr g, IntPtr ctx);
    [PreserveSig] int RegisterAudioSessionNotification(IntPtr n);
    [PreserveSig] int UnregisterAudioSessionNotification(IntPtr n);
    [PreserveSig] int GetSessionIdentifier(out IntPtr s);
    [PreserveSig] int GetSessionInstanceIdentifier(out IntPtr s);
    [PreserveSig] int GetProcessId(out uint pid);
    [PreserveSig] int IsSystemSoundsSession();
  }
  [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISimpleAudioVolume {
    [PreserveSig] int SetMasterVolume(float level, ref Guid ctx);
    [PreserveSig] int GetMasterVolume(out float level);
  }

  class Held { public string App; public ISimpleAudioVolume Vol; public float Was, Set; }
  static readonly object gate = new object();
  static List<Held> held;
  static System.Threading.Timer expiry;
  static Guid me = new Guid("6b0b5e5c-1d4f-4c1e-9a43-0b0b5e5c1d4f");
  static readonly string NOTE = Path.Combine(Path.GetTempPath(), "bob-quiet.txt");

  // Every session on every active speaker: (app id, process name, state, volume).
  static IEnumerable<Tuple<string, string, int, ISimpleAudioVolume>> Sessions() {
    var list = new List<Tuple<string, string, int, ISimpleAudioVolume>>();
    var en = (IMMDeviceEnumerator)new MMDeviceEnumerator();
    IMMDeviceCollection devices;
    if (en.EnumAudioEndpoints(0 /* render */, 1 /* active */, out devices) != 0) return list;
    int nd; devices.GetCount(out nd);
    var iid = typeof(IAudioSessionManager2).GUID;
    for (int d = 0; d < nd; d++) {
      try {
        IMMDevice dev; object o;
        if (devices.Item(d, out dev) != 0 || dev.Activate(ref iid, 0x17 /* CLSCTX_ALL */, IntPtr.Zero, out o) != 0) continue;
        IAudioSessionEnumerator se;
        if (((IAudioSessionManager2)o).GetSessionEnumerator(out se) != 0) continue;
        int ns; se.GetCount(out ns);
        for (int i = 0; i < ns; i++) {
          try {
            object so; if (se.GetSession(i, out so) != 0) continue;
            var c = (IAudioSessionControl2)so;
            if (c.IsSystemSoundsSession() == 0) continue;   // Windows' own dings
            int state; c.GetState(out state);
            uint pid; c.GetProcessId(out pid);
            IntPtr sid; string app = "";
            if (c.GetSessionIdentifier(out sid) == 0 && sid != IntPtr.Zero) { app = Marshal.PtrToStringUni(sid); Marshal.FreeCoTaskMem(sid); }
            string name = "";
            try { name = Process.GetProcessById((int)pid).ProcessName; } catch { }
            list.Add(Tuple.Create(app, name, state, (ISimpleAudioVolume)so));
          } catch { }
        }
      } catch { }
    }
    return list;
  }

  /** On: every app playing sound (but Bob, and `except`) to `level` of its volume. Off: back as they were. */
  public static int Duck(bool on, float level, List<string> except) {
    lock (gate) {
      if (!on) { Restore(); return 0; }
      if (expiry != null) expiry.Dispose();
      expiry = new System.Threading.Timer(_ => Duck(false, 1, null), null, 90000, Timeout.Infinite);
      if (held != null) return held.Count;   // already quiet: just later
      held = new List<Held>();
      var skip = new HashSet<string>(except ?? new List<string>(), StringComparer.OrdinalIgnoreCase);
      skip.Add(Process.GetCurrentProcess().ProcessName);
      try {
        foreach (var s in Sessions()) {
          if (s.Item3 != 1 /* playing */ || skip.Contains(s.Item2)) continue;
          float v;
          if (s.Item4.GetMasterVolume(out v) != 0 || v < 0.02f) continue;
          var h = new Held { App = s.Item1, Vol = s.Item4, Was = v, Set = v * level };
          if (h.Vol.SetMasterVolume(h.Set, ref me) == 0) held.Add(h);
        }
      } catch (Exception e) { Console.Error.WriteLine("[hands] quiet: " + e.Message); }
      try { File.WriteAllLines(NOTE, held.Select(h => h.App + "\t" + h.Was.ToString(System.Globalization.CultureInfo.InvariantCulture) + "\t" + h.Set.ToString(System.Globalization.CultureInfo.InvariantCulture))); } catch { }
      return held.Count;
    }
  }

  static void Restore() {
    if (expiry != null) { expiry.Dispose(); expiry = null; }
    if (held == null) return;
    foreach (var h in held) {
      try { float now; if (h.Vol.GetMasterVolume(out now) == 0 && Math.Abs(now - h.Set) < 0.01f) h.Vol.SetMasterVolume(h.Was, ref me); } catch { }
    }
    held = null;
    try { File.Delete(NOTE); } catch { }
  }

  /** At start: undo what a helper that was killed while ducking left behind. */
  public static void Recover() {
    try {
      if (!File.Exists(NOTE)) return;
      var was = new Dictionary<string, float[]>();
      foreach (var line in File.ReadAllLines(NOTE)) {
        var f = line.Split('\t');
        float a, b;
        if (f.Length == 3 && float.TryParse(f[1], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out a)
          && float.TryParse(f[2], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out b)) was[f[0]] = new[] { a, b };
      }
      foreach (var s in Sessions()) {
        float[] wb; float now;
        if (was.TryGetValue(s.Item1, out wb) && s.Item4.GetMasterVolume(out now) == 0 && Math.Abs(now - wb[1]) < 0.01f) s.Item4.SetMasterVolume(wb[0], ref me);
      }
      File.Delete(NOTE);
    } catch (Exception e) { Console.Error.WriteLine("[hands] quiet recover: " + e.Message); }
  }
}
