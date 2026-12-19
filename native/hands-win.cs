// Bob's hands on Windows: the same one-JSON-line-each-way protocol as native/hands.swift, so server/hands.ts
// drives both. Mouse and keyboard through SendInput, the front window's controls through UI Automation,
// screenshots through GDI. Built on first use with the C# compiler that ships with Windows (.NET Framework 4),
// so there is nothing to install. C# 5 only: that compiler is old.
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
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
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
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int v, int size);
  [DllImport("user32.dll")] public static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr mod, uint thread);
  [DllImport("user32.dll")] public static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
  [DllImport("kernel32.dll")] public static extern IntPtr GetModuleHandle(string name);
  [DllImport("user32.dll")] public static extern short VkKeyScan(char c);

  public delegate IntPtr HookProc(int code, IntPtr w, IntPtr l);

  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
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

  static Point Pointer() { Native.POINT p; Native.GetCursorPos(out p); return new Point(p.X, p.Y); }
  static void MoveTo(Point p) { Native.SetCursorPos(p.X, p.Y); Thread.Sleep(15); }

  static void Click(Point at, string button, int count, ushort[] mods) {
    MoveTo(at);
    uint down = button == "right" ? M_RIGHTDOWN : button == "middle" ? M_MIDDLEDOWN : M_LEFTDOWN;
    uint up = button == "right" ? M_RIGHTUP : button == "middle" ? M_MIDDLEUP : M_LEFTUP;
    foreach (var m in mods) Input(Key(m, true, 0));
    try {
      for (int i = 0; i < Math.Max(1, count); i++) { Input(Mouse(down, 0), Mouse(up, 0)); Thread.Sleep(40); }
    } finally { foreach (var m in mods.Reverse()) Input(Key(m, false, 0)); }
  }

  static void Scroll(Point at, string dir, int amount, ushort[] mods) {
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

  static void TypeText(string text) {
    var list = new List<Native.INPUT>();
    foreach (var raw in text.Replace("\r\n", "\n")) {
      if (raw == '\n') { list.Add(Key(0x0D, true, 0)); list.Add(Key(0x0D, false, 0)); }
      else if (raw == '\t') { list.Add(Key(0x09, true, 0)); list.Add(Key(0x09, false, 0)); }
      else { list.Add(Unicode(raw, true)); list.Add(Unicode(raw, false)); }
      if (list.Count >= 40) { Input(list.ToArray()); list.Clear(); Thread.Sleep(5); }
    }
    Input(list.ToArray());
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
      var p = raw.Trim();
      if (p.Length == 0) continue;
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
    return new Dictionary<string, object> { { "app", AppName(h) }, { "pid", (int)pid }, { "title", Title(h) } };
  }

  static readonly string[] SECRET = { "password", "credential", "bitwarden", "lastpass", "dashlane", "keeper", "enpass", "keepass", "1password" };

  // ---- the accessibility list (UI Automation) ----

  static List<AutomationElement> elements = new List<AutomationElement>();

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
    var outList = new List<object>();
    var windows = new List<object>();
    var h = targetWindow != IntPtr.Zero ? targetWindow : Native.GetForegroundWindow();
    if (h == IntPtr.Zero) return Result(outList, windows);   // no desktop (locked screen): screenshot only
    var app = AppName(h);
    windows.Add(new Dictionary<string, object> { { "app", app }, { "title", Title(h) }, { "front", true } });
    if (SECRET.Any(s => app.ToLowerInvariant().Contains(s))) return Result(outList, windows);   // password managers: never read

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

  static Dictionary<string, object> Inspect(Point? at) {
    AutomationElement e = null;
    try { e = at.HasValue ? AutomationElement.FromPoint(new System.Windows.Point(at.Value.X, at.Value.Y)) : AutomationElement.FocusedElement; } catch { }
    var o = new Dictionary<string, object>();
    var walker = TreeWalker.ControlViewWalker;
    for (int i = 0; i < 3 && e != null; i++) {
      try {
        var c = e.Current;
        string role;
        if (!ROLES.TryGetValue(c.ControlType.Id, out role)) role = "AX" + c.ControlType.ProgrammaticName.Replace("ControlType.", "");
        bool actionable = ROLES.ContainsKey(c.ControlType.Id) && c.ControlType != ControlType.Text;
        if (!o.ContainsKey("role") || actionable) {
          o["role"] = role;
          o.Remove("subrole");
          if (c.IsPassword) o["subrole"] = "AXSecureTextField";
          else if (role == "AXTextField" && (c.Name ?? "").ToLowerInvariant().Contains("search")) o["subrole"] = "AXSearchField";
          if (!string.IsNullOrEmpty(c.Name)) o["name"] = c.Name;
          if (actionable) break;
        }
        e = walker.GetParent(e);
      } catch { break; }
    }
    return o;
  }

  static AutomationElement Element(Dictionary<string, object> cmd) {
    int id = cmd.ContainsKey("element") ? Convert.ToInt32(cmd["element"]) : 0;
    if (id < 1 || id > elements.Count) throw new Fail("no element #" + id + " on screen now");
    return elements[id - 1];
  }

  static Point Centre(AutomationElement e) {
    var r = e.Current.BoundingRectangle;
    return new Point((int)(r.X + r.Width / 2), (int)(r.Y + r.Height / 2));
  }

  static void PressElement(AutomationElement e) {
    object p;
    if (e.TryGetCurrentPattern(InvokePattern.Pattern, out p)) { ((InvokePattern)p).Invoke(); return; }
    if (e.TryGetCurrentPattern(TogglePattern.Pattern, out p)) { ((TogglePattern)p).Toggle(); return; }
    if (e.TryGetCurrentPattern(SelectionItemPattern.Pattern, out p)) { ((SelectionItemPattern)p).Select(); return; }
    if (e.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out p)) {
      var ec = (ExpandCollapsePattern)p;
      if (ec.Current.ExpandCollapseState == ExpandCollapseState.Expanded) ec.Collapse(); else ec.Expand();
      return;
    }
    Click(Centre(e), "left", 1, new ushort[0]);   // nothing to invoke: a real click on its centre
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

  // ---- clipboard (dictation's paste): STA thread, text only ----

  static void Paste(string text) {
    string saved = null;
    RunSta(() => { try { if (Clipboard.ContainsText()) saved = Clipboard.GetText(); } catch { } Clipboard.SetText(string.IsNullOrEmpty(text) ? " " : text); });
    Press("ctrl+v", 1);
    Thread.Sleep(500);   // after the app has read it
    RunSta(() => { try { if (saved != null) Clipboard.SetText(saved); else Clipboard.Clear(); } catch { } });
  }
  static void RunSta(Action a) {
    Exception err = null;
    var t = new Thread(() => { try { a(); } catch (Exception e) { err = e; } });
    t.SetApartmentState(ApartmentState.STA);
    t.Start(); t.Join();
    if (err != null) throw new Fail(err.Message);
  }

  // ---- Esc twice within 0.6 s, anywhere: stop (a low-level keyboard hook on its own thread) ----

  static Native.HookProc hookProc;   // kept alive: the GC must not collect a delegate Windows still calls
  static DateTime lastEsc = DateTime.MinValue;
  static void WatchKeys() {
    var t = new Thread(() => {
      hookProc = (code, w, l) => {
        if (code >= 0 && (int)w == 0x0100 /* WM_KEYDOWN */) {
          var k = (Native.KBDLLHOOKSTRUCT)Marshal.PtrToStructure(l, typeof(Native.KBDLLHOOKSTRUCT));
          bool injected = (k.flags & 0x10) != 0;   // ignore our own SendInput
          if (k.vkCode == 0x1B && !injected) {
            if ((DateTime.Now - lastEsc).TotalSeconds < 0.6) { Send(new Dictionary<string, object> { { "event", "stop" } }); lastEsc = DateTime.MinValue; }
            else lastEsc = DateTime.Now;
          }
        }
        return Native.CallNextHookEx(IntPtr.Zero, code, w, l);
      };
      Native.SetWindowsHookEx(13 /* WH_KEYBOARD_LL */, hookProc, Native.GetModuleHandle(null), 0);
      Application.Run();   // the hook needs a message loop
    });
    t.IsBackground = true;
    t.Start();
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
        return new Dictionary<string, object> { { "width", b.Width }, { "height", b.Height }, { "accessibility", true }, { "screen", true } };
      }
      case "show": case "say": case "point":   // his drop cursor isn't drawn on Windows yet
        return OK;
      case "target": return Target();
      case "inspect": return Inspect(Pt(cmd, "at"));
      case "elements": return ReadElements(Int(cmd, "limit", 150));
      case "press": PressElement(Element(cmd)); return OK;
      case "focus": {
        var e = Element(cmd);
        try { e.SetFocus(); } catch { Click(Centre(e), "left", 1, new ushort[0]); }
        return OK;
      }
      case "cursor": { var p = Pointer(); return new Dictionary<string, object> { { "x", p.X }, { "y", p.Y } }; }
      case "move": MoveTo(at); return OK;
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
      case "shot": {
        int[] region = null;
        object r;
        if (cmd.TryGetValue("region", out r) && r is ArrayList && ((ArrayList)r).Count == 4)
          region = ((ArrayList)r).Cast<object>().Select(x => (int)Math.Round(Convert.ToDouble(x))).ToArray();
        return new Dictionary<string, object> { { "data", Shot(region, Int(cmd, "max", 1024), Int(cmd, "quality", 70)) } };
      }
      case "open": Open(Str(cmd, "target", "")); return OK;
      case "quit": return new Dictionary<string, object> { { "did", Quit(Str(cmd, "app", "")) } };
      case "read": throw new Fail("reading text from pictures isn't on Windows yet");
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
      try { Parse("hyper+q", out m, out k); return 1; } catch (Fail) { }
      Console.WriteLine("ok");
      return 0;
    }
    WatchKeys();
    var stdin = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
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
        string msg = e is Fail ? e.Message : e.GetType().Name + ": " + e.Message;
        Send(new Dictionary<string, object> { { "id", id }, { "error", msg } });
      }
    }
    return 0;
  }
}
