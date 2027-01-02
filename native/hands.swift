// Bob's hands on macOS: moves and clicks the mouse, types, presses keys, scrolls, draws his drop cursor
// gliding to each target, and watches for Esc pressed twice (the stop key). Screenshots are taken by the
// server with `screencapture`; this helper only acts.
// Protocol: one JSON object per line on stdin ({id, op, ...}); one reply per line on stdout ({id, ok} or
// {id, error}), plus {"event":"stop"} whenever you press Esc twice, and {"event":"fn","down":bool} (or
// "cancel") for hold-Fn dictation.
// Built by server/hands.ts with `swiftc -O native/hands.swift -o native/.build/bob-hands`.
// Coordinates are global points, origin top-left of the main display (what CGEvent uses).
import AppKit
import ApplicationServices
import AVFoundation
import Speech
import Vision

let MARK: Int64 = 0x4D494E49            // tags our own events, so our Escape presses never count as yours
let src = CGEventSource(stateID: .hidSystemState)

func send(_ obj: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: obj), let s = String(data: data, encoding: .utf8) else { return }
  FileHandle.standardOutput.write((s + "\n").data(using: .utf8)!)
}

func post(_ e: CGEvent?) {
  guard let e else { return }
  e.setIntegerValueField(.eventSourceUserData, value: MARK)
  e.post(tap: .cghidEventTap)
}

// MARK: keys

let CODES: [String: CGKeyCode] = [
  "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12, "w": 13,
  "e": 14, "r": 15, "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25,
  "7": 26, "-": 27, "8": 28, "0": 29, "]": 30, "o": 31, "u": 32, "[": 33, "i": 34, "p": 35, "l": 37, "j": 38,
  "'": 39, "k": 40, ";": 41, "\\": 42, ",": 43, "/": 44, "n": 45, "m": 46, ".": 47, "`": 50,
  "return": 36, "enter": 36, "kp_enter": 76, "tab": 48, "space": 49, "backspace": 51, "escape": 53, "esc": 53,
  "delete": 117, "forwarddelete": 117, "home": 115, "end": 119, "pageup": 116, "prior": 116, "pagedown": 121,
  "next": 121, "left": 123, "right": 124, "down": 125, "up": 126, "arrowleft": 123, "arrowright": 124,
  "arrowdown": 125, "arrowup": 126, "f1": 122, "f2": 120, "f3": 99, "f4": 118, "f5": 96, "f6": 97, "f7": 98,
  "f8": 100, "f9": 101, "f10": 109, "f11": 103, "f12": 111,
]
let MODS: [String: CGEventFlags] = [
  "cmd": .maskCommand, "command": .maskCommand, "super": .maskCommand, "meta": .maskCommand, "win": .maskCommand,
  "ctrl": .maskControl, "control": .maskControl, "alt": .maskAlternate, "option": .maskAlternate,
  "shift": .maskShift, "fn": .maskSecondaryFn,
]

/// "ctrl+shift+Tab" → (flags, keycode of the last non-modifier key, if any).
func parse(_ combo: String) throws -> (CGEventFlags, CGKeyCode?) {
  var flags = CGEventFlags()
  var key: CGKeyCode?
  for part in combo.split(separator: "+").map({ $0.lowercased().replacingOccurrences(of: "_", with: "") }) {
    if let m = MODS[part] { flags.insert(m) }
    else if let k = CODES[part] { key = k }
    else { throw Fail("unknown key \(part)") }
  }
  return (flags, key)
}

func press(_ combo: String, repeats: Int = 1) throws {
  let (flags, key) = try parse(combo)
  guard let key else { throw Fail("no key in \(combo)") }
  for _ in 0..<max(1, repeats) {
    for down in [true, false] {
      let e = CGEvent(keyboardEventSource: src, virtualKey: key, keyDown: down)
      e?.flags = flags
      post(e)
    }
    usleep(12_000)
  }
}

func type(_ text: String) {
  for (i, line) in text.components(separatedBy: "\n").enumerated() {
    if i > 0 { try? press("return") }
    let units = Array(line.utf16)
    var at = 0
    while at < units.count {   // key events carry at most ~20 UTF-16 units each
      let chunk = Array(units[at..<min(at + 16, units.count)])
      for down in [true, false] {
        let e = CGEvent(keyboardEventSource: src, virtualKey: 0, keyDown: down)
        e?.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: chunk)
        post(e)
      }
      at += 16
      usleep(8_000)
    }
  }
}

// MARK: mouse

struct Fail: Error { let message: String; init(_ m: String) { message = m } }

var held = CGEventFlags()
var endHold: (() -> Void)?   // lifts the keys a `hold` has down, before its time is up
var buttonDown = false       // `down` without its `up` yet
/// Lifts whatever he is still holding: keys and the mouse button.
func release() {
  if buttonDown { buttonDown = false; mouse(.leftMouseUp, pointer()) }
  endHold?()   // last: it answers the server, which may be gone
}
func pointer() -> CGPoint { CGEvent(source: nil)?.location ?? .zero }

func mouse(_ type: CGEventType, _ at: CGPoint, _ button: CGMouseButton = .left, clicks: Int = 1, flags: CGEventFlags = []) {
  let e = CGEvent(mouseEventSource: src, mouseType: type, mouseCursorPosition: at, mouseButton: button)
  e?.setIntegerValueField(.mouseEventClickState, value: Int64(clicks))
  e?.flags = flags.union(held)
  post(e)
}

func click(_ at: CGPoint, _ button: CGMouseButton, count: Int, flags: CGEventFlags) {
  let (down, up): (CGEventType, CGEventType) =
    button == .left ? (.leftMouseDown, .leftMouseUp) : button == .right ? (.rightMouseDown, .rightMouseUp) : (.otherMouseDown, .otherMouseUp)
  mouse(.mouseMoved, at)
  for n in 1...count {
    mouse(down, at, button, clicks: n, flags: flags)
    mouse(up, at, button, clicks: n, flags: flags)
    usleep(40_000)
  }
}

func scroll(_ at: CGPoint, _ dir: String, _ amount: Int, flags: CGEventFlags) {
  mouse(.mouseMoved, at)
  let dy: Int32 = dir == "up" ? 3 : dir == "down" ? -3 : 0
  let dx: Int32 = dir == "left" ? 3 : dir == "right" ? -3 : 0
  for _ in 0..<max(1, amount) {   // one wheel click ≈ 3 lines
    let e = CGEvent(scrollWheelEvent2Source: src, units: .line, wheelCount: 2, wheel1: dy, wheel2: dx, wheel3: 0)
    e?.flags = flags
    post(e)
    usleep(20_000)
  }
}

// MARK: his cursor: a drop in system blue that glides to each target before he acts

final class Drop: NSView {
  override func draw(_ dirtyRect: NSRect) {
    let ctx = NSGraphicsContext.current!.cgContext
    let r: CGFloat = 10, c = CGPoint(x: 15, y: 13)   // tip at (5, 23): top-left, like a pointer
    let path = CGMutablePath()
    path.move(to: CGPoint(x: c.x - r, y: c.y + r))
    path.addLine(to: CGPoint(x: c.x, y: c.y + r))
    path.addArc(center: c, radius: r, startAngle: .pi / 2, endAngle: .pi, clockwise: true)
    path.closeSubpath()
    ctx.setShadow(offset: CGSize(width: 0, height: -1.5), blur: 5, color: NSColor.black.withAlphaComponent(0.4).cgColor)
    ctx.addPath(path)
    ctx.setFillColor(NSColor(srgbRed: 0.04, green: 0.52, blue: 1, alpha: 1).cgColor)   // #0A84FF
    ctx.fillPath()
    ctx.setShadow(offset: .zero, blur: 0)
    ctx.addPath(path)
    ctx.setStrokeColor(NSColor.white.cgColor)
    ctx.setLineWidth(2)
    ctx.strokePath()
  }
}

let TIP = CGPoint(x: 5, y: 23)   // the drop's tip inside its 30×30 window (bottom-left origin)
let cursor: NSWindow = {
  let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 30, height: 30), styleMask: .borderless, backing: .buffered, defer: false)
  w.isOpaque = false
  w.backgroundColor = .clear
  w.hasShadow = false
  w.ignoresMouseEvents = true
  w.level = .screenSaver
  w.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
  w.sharingType = .none            // left out of screenshots, so it never confuses him
  w.contentView = Drop(frame: w.contentRect(forFrameRect: w.frame))
  return w
}()

/// Top-left points → where the window's origin goes so its tip lands there.
func origin(_ p: CGPoint) -> NSPoint {
  let h = NSScreen.screens.first?.frame.height ?? 0
  return NSPoint(x: p.x - TIP.x, y: h - p.y - TIP.y)
}

// Between tasks the drop trails your pointer like a buddy (follow), and what he says shows in a bubble beside it.
var follow = true
let BUBBLE_TEXT_WIDTH: CGFloat = 300   // wraps past this: his replies are sentences, not labels
let bubbleText: NSTextField = {
  let t = NSTextField(wrappingLabelWithString: "")
  t.font = .systemFont(ofSize: 13, weight: .medium)
  t.textColor = .white
  t.preferredMaxLayoutWidth = BUBBLE_TEXT_WIDTH
  t.maximumNumberOfLines = 14
  t.lineBreakMode = .byTruncatingTail
  return t
}()
let bubble: NSWindow = {
  let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 100, height: 26), styleMask: .borderless, backing: .buffered, defer: false)
  w.isOpaque = false
  w.backgroundColor = .clear
  w.hasShadow = true
  w.ignoresMouseEvents = true
  w.level = .screenSaver
  w.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
  w.sharingType = .none
  let v = NSView()
  v.wantsLayer = true
  v.layer?.backgroundColor = NSColor.black.withAlphaComponent(0.88).cgColor
  v.layer?.cornerRadius = 13
  v.addSubview(bubbleText)
  w.contentView = v
  return w
}()
var bubbleHide: DispatchWorkItem?
/// Shows `text` beside the drop for `ms` (0: until the next say); empty text hides it.
func say(_ text: String, ms: Int) {
  bubbleHide?.cancel()
  guard !text.isEmpty else { return bubble.orderOut(nil) }
  bubbleText.stringValue = text
  let size = bubbleText.fittingSize
  let width = min(BUBBLE_TEXT_WIDTH, ceil(size.width)) + 24
  let height = max(26, ceil(size.height) + 12)
  bubbleText.frame = NSRect(x: 12, y: (height - size.height) / 2, width: width - 24, height: ceil(size.height))
  bubble.contentView?.layer?.cornerRadius = height > 30 ? 14 : 13
  bubble.setContentSize(NSSize(width: width, height: height))
  place()
  if cursor.isVisible { bubble.orderFrontRegardless() }
  guard ms > 0 else { return }
  let hide = DispatchWorkItem { bubble.orderOut(nil) }
  bubbleHide = hide
  DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(ms), execute: hide)
}
/// The bubble hangs just right of the drop, its first line level with it; flips left or up to stay on screen.
func place() {
  let f = cursor.frame, b = bubble.frame.size
  let screen = (NSScreen.screens.first { $0.frame.contains(f.origin) } ?? NSScreen.main)?.visibleFrame ?? .zero
  var x = f.maxX - 2, y = f.minY + 26 - b.height
  if x + b.width > screen.maxX { x = f.minX - b.width + 2 }
  if y < screen.minY { y = f.maxY }
  bubble.setFrameOrigin(NSPoint(x: x, y: y))
}
// 60 times a second: in follow mode, ease the drop toward a spot just below-right of your pointer.
Timer.scheduledTimer(withTimeInterval: 1.0 / 60, repeats: true) { _ in
  guard cursor.isVisible else { return }
  if follow {
    let p = pointer(), goal = origin(CGPoint(x: p.x + 16, y: p.y + 20)), o = cursor.frame.origin
    let next = NSPoint(x: o.x + (goal.x - o.x) * 0.2, y: o.y + (goal.y - o.y) * 0.2)
    if abs(next.x - o.x) > 0.1 || abs(next.y - o.y) > 0.1 { cursor.setFrameOrigin(next) }
  }
  if bubble.isVisible { place() }
}

/// Glides the drop to `p` (when shown), then runs `then`.
func glide(_ p: CGPoint, then: @escaping () -> Void) {
  guard cursor.isVisible else { return then() }
  NSAnimationContext.runAnimationGroup({ ctx in
    ctx.duration = 0.22
    ctx.timingFunction = CAMediaTimingFunction(controlPoints: 0.32, 0.72, 0, 1)
    cursor.animator().setFrameOrigin(origin(p))
  }, completionHandler: then)
}

// MARK: the front app and its accessibility list (what screen readers see: buttons, fields, labels)

var targetPid: pid_t = 0
var elements: [AXUIElement] = []

func value(_ e: AXUIElement, _ name: String) -> CFTypeRef? {
  var v: CFTypeRef?
  return AXUIElementCopyAttributeValue(e, name as CFString, &v) == .success ? v : nil
}
func text(_ e: AXUIElement, _ name: String) -> String? { short(value(e, name)) }
func short(_ v: Any?) -> String? {
  guard let s = v as? String else { return nil }
  let t = s.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "\n", with: " ")
  return t.isEmpty ? nil : String(t.prefix(60))
}
func frame(_ e: AXUIElement) -> CGRect? { rect(value(e, kAXPositionAttribute), value(e, kAXSizeAttribute)) }
/// Several attributes in one question to the app: a big window has thousands of parts, and asking one by one took seconds.
func values(_ e: AXUIElement, _ names: [String]) -> [String: CFTypeRef] {
  var out: CFArray?
  guard AXUIElementCopyMultipleAttributeValues(e, names as CFArray, AXCopyMultipleAttributeOptions(), &out) == .success,
        let list = out as? [CFTypeRef], list.count == names.count else { return [:] }
  // What an element doesn't have comes back as an error value in its place.
  return Dictionary(uniqueKeysWithValues: zip(names, list).filter { CFGetTypeID($1) != AXValueGetTypeID() || AXValueGetType($1 as! AXValue) != .axError })
}
func rect(_ p: CFTypeRef?, _ s: CFTypeRef?) -> CGRect? {
  guard let p, let s, CFGetTypeID(p) == AXValueGetTypeID(), CFGetTypeID(s) == AXValueGetTypeID() else { return nil }
  var pt = CGPoint.zero, sz = CGSize.zero
  AXValueGetValue(p as! AXValue, .cgPoint, &pt)
  AXValueGetValue(s as! AXValue, .cgSize, &sz)
  return CGRect(origin: pt, size: sz)
}

let ACTIONABLE: Set<String> = [
  "AXButton", "AXCheckBox", "AXRadioButton", "AXPopUpButton", "AXMenuButton", "AXComboBox", "AXTextField",
  "AXTextArea", "AXLink", "AXMenuItem", "AXSlider", "AXIncrementor", "AXDisclosureTriangle", "AXTab", "AXSwitch",
]

/// A result as the reply to command `id`. That id always wins: the server matches replies by it, and drops one it can't match.
func answered(_ result: [String: Any], _ id: Any) -> [String: Any] { result.merging(["id": id, "ok": true]) { _, own in own } }

/// The frontmost ordinary window's app (the island floats above them, so it's never picked), brought forward.
func target() -> [String: Any] {
  let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
  let me = ProcessInfo.processInfo.processIdentifier
  for w in windows where (w[kCGWindowLayer as String] as? Int) == 0 {
    guard let pid = w[kCGWindowOwnerPID as String] as? pid_t, pid != me else { continue }
    targetPid = pid
    let app = NSRunningApplication(processIdentifier: pid)
    app?.activate()
    return ["app": app?.localizedName ?? (w[kCGWindowOwnerName as String] as? String ?? "?"), "appId": app?.bundleIdentifier ?? "", "pid": pid]
  }
  return ["app": "none", "pid": 0]
}

/// For dictation: target(), plus the website's host if the caret is in a page, and whether its field holds one line.
/// Never the page's address or contents. The end of the window's title (a tab's site: "… - Gmail") is for server/dictate.ts
/// to recognise a site by when a browser doesn't share its page; it stays on this Mac.
var woken: Set<pid_t> = []   // apps asked to share their controls: asking again restarts their wait
var caret: AXUIElement?   // the field caretPlace() found, for apps that don't name the focused one
func caretPlace() -> [String: Any] {
  caret = nil
  var out = target()
  let owner = NSRunningApplication(processIdentifier: targetPid)
  guard targetPid != 0, !secretApp(owner) else { return out }
  let app = AXUIElementCreateApplication(targetPid)
  AXUIElementSetMessagingTimeout(app, 0.5)
  if !woken.contains(targetPid), AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue) == .success { woken.insert(targetPid) }   // Electron apps
  if let w = value(app, kAXFocusedWindowAttribute), CFGetTypeID(w) == AXUIElementGetTypeID(), let t = value(w as! AXUIElement, kAXTitleAttribute) as? String { out["title"] = String(t.suffix(60)) }
  var focused = value(app, kAXFocusedUIElementAttribute)
  // Electron apps and some browsers don't name it: look through the front window, for at most 0.4 s.
  if focused == nil, let w = value(app, kAXFocusedWindowAttribute), CFGetTypeID(w) == AXUIElementGetTypeID() {
    var queue = [w as! AXUIElement], next = 0
    let until = Date().addingTimeInterval(0.4)
    while next < queue.count, Date() < until {
      let e = queue[next]; next += 1
      if out["site"] == nil, text(e, kAXRoleAttribute) == "AXWebArea", let host = (value(e, kAXURLAttribute) as? URL)?.host { out["site"] = host.lowercased() }
      if next > 1, value(e, kAXFocusedAttribute) as? Bool == true { focused = e; break }
      queue += (value(e, kAXChildrenAttribute) as? [AXUIElement]) ?? []
    }
  }
  guard let f = focused, CFGetTypeID(f) == AXUIElementGetTypeID() else { return out }
  var e = f as! AXUIElement
  caret = e
  out["line"] = ["AXTextField", "AXComboBox"].contains(text(e, kAXRoleAttribute) ?? "")
  for _ in 0..<60 {   // up to the outermost page: an editor often sits in a frame of its own
    if text(e, kAXRoleAttribute) == "AXWebArea", let host = (value(e, kAXURLAttribute) as? URL)?.host { out["site"] = host.lowercased() }
    guard let up = value(e, kAXParentAttribute), CFGetTypeID(up) == AXUIElementGetTypeID() else { break }
    e = up as! AXUIElement
  }
  return out
}

/// The character before the caret: "" at the start of the text, nil when the app doesn't say or it's a password.
func beforeCaret() -> String? {
  guard let front = NSWorkspace.shared.frontmostApplication, !secretApp(front) else { return nil }
  let app = AXUIElementCreateApplication(front.processIdentifier)
  AXUIElementSetMessagingTimeout(app, 0.5)
  var e = caret, pid: pid_t = 0
  if let f = value(app, kAXFocusedUIElementAttribute), CFGetTypeID(f) == AXUIElementGetTypeID() { e = (f as! AXUIElement) }
  guard let e, AXUIElementGetPid(e, &pid) == .success, pid == front.processIdentifier, text(e, kAXSubroleAttribute) != kAXSecureTextFieldSubrole,
        let sel = value(e, kAXSelectedTextRangeAttribute), CFGetTypeID(sel) == AXValueGetTypeID() else { return nil }
  var at = CFRange()
  guard AXValueGetValue(sel as! AXValue, .cfRange, &at), at.location >= 0 else { return nil }
  if at.location == 0 { return "" }
  let n = min(2, at.location)   // two, so half an emoji is never read
  var last = CFRange(location: at.location - n, length: n), out: CFTypeRef?
  if let range = AXValueCreate(.cfRange, &last), AXUIElementCopyParameterizedAttributeValue(e, kAXStringForRangeParameterizedAttribute as CFString, range, &out) == .success,
     let s = out as? String, let c = s.last { return String(c) }
  guard let all = value(e, kAXValueAttribute) as? NSString, at.location <= all.length else { return nil }
  return all.substring(with: NSRange(location: at.location - n, length: n)).last.map { String($0) }
}

/// Password managers and Keychain Access: their lists are never read.
/// ponytail: a name match; add bundle IDs if a manager slips past it.
func secretApp(_ app: NSRunningApplication?) -> Bool {
  let id = "\(app?.localizedName ?? "") \(app?.bundleIdentifier ?? "")".lowercased()
  return ["password", "keychain", "bitwarden", "lastpass", "dashlane", "keeper", "enpass", "keepass"].contains { id.contains($0) }
}

let PARTS = [kAXRoleAttribute, kAXSubroleAttribute, kAXPositionAttribute, kAXSizeAttribute, kAXTitleAttribute, kAXDescriptionAttribute,
             kAXPlaceholderValueAttribute, kAXValueAttribute, kAXChildrenAttribute]
/// Visible controls and labels of the task app's front window, then of its other windows (side by side,
/// behind), each tagged with its window. The front window gets most of the room. Secure fields are left out.
func readElements(limit: Int, until: Date = .distantFuture) -> [String: Any]? {
  elements = []
  guard targetPid != 0 else { return ["elements": [], "windows": []] }
  let screen = NSScreen.screens.first?.frame ?? .zero
  let me = ProcessInfo.processInfo.processIdentifier
  // Roots: the front window first, then other visible windows in front-to-back order, a few at most.
  var roots: [(AXUIElement, String)] = []
  func windowsOf(_ pid: pid_t) -> [AXUIElement] {
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 1)
    AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)   // Electron and Chrome apps
    var list = (value(app, kAXWindowsAttribute) as? [AXUIElement]) ?? []
    if let main = value(app, kAXFocusedWindowAttribute) ?? value(app, kAXMainWindowAttribute), CFGetTypeID(main) == AXUIElementGetTypeID() {
      let m = main as! AXUIElement
      list.removeAll { CFEqual($0, m) }
      list.insert(m, at: 0)
    }
    return list.filter { w in
      (value(w, kAXMinimizedAttribute) as? Bool) != true && (frame(w).map { $0.intersects(screen) && $0.width > 40 } ?? false)
    }
  }
  // Only the task's app: other apps' windows never leave the Mac, and nothing at all from a password manager.
  let app = NSRunningApplication(processIdentifier: targetPid)
  let name = app?.localizedName ?? "?"
  if secretApp(app) || targetPid == me { return ["elements": [], "windows": []] }
  for w in windowsOf(targetPid).prefix(4) { roots.append((w, name)) }
  var out: [[String: Any]] = []
  var windows: [[String: Any]] = []
  for (i, (root, appName)) in roots.enumerated() {
    let front = i == 0
    let cap = front ? limit : 60, labelCap = front ? 150 : 40   // ponytail: fixed budgets; tune if lists still cut off
    windows.append(["app": appName, "title": text(root, kAXTitleAttribute) ?? "", "front": front])
    var count = 0, labels = 0, visited = 0
    var stack: [AXUIElement] = [root]
    while let e = stack.popLast(), count < cap, visited < 4000 {
      visited += 1
      if Date() > until { return nil }
      let has = values(e, PARTS), role = short(has[kAXRoleAttribute]) ?? "", sub = short(has[kAXSubroleAttribute])
      if sub == "AXSecureTextField" { continue }   // password fields: not listed, not walked
      if let f = rect(has[kAXPositionAttribute], has[kAXSizeAttribute]), f.width >= 4, f.height >= 4, f.intersects(screen) {
        let name = short(has[kAXTitleAttribute]) ?? short(has[kAXDescriptionAttribute]) ?? short(has[kAXPlaceholderValueAttribute])
        let val = short(has[kAXValueAttribute])
        // A label that only repeats the control just before it (a link's own text) adds nothing.
        let echo = (out.last?["name"] as? String) == val
        let keep = ACTIONABLE.contains(role) || (role == "AXStaticText" && val != nil && !echo && labels < labelCap)
        if keep {
          if role == "AXStaticText" { labels += 1 }
          count += 1
          elements.append(e)
          var item: [String: Any] = ["id": elements.count, "win": i, "role": role, "x": f.minX, "y": f.minY, "w": f.width, "h": f.height]
          if let name { item["name"] = name }
          if let sub { item["subrole"] = sub }   // AXSecureTextField: a password field
          if let val, val != name { item["value"] = val }
          out.append(item)
        }
      }
      if let kids = has[kAXChildrenAttribute] as? [AXUIElement] { stack.append(contentsOf: kids.reversed()) }
    }
  }
  return ["elements": out, "windows": windows]
}

/// Whether the app in front looks different from the last list he read, for waiting only as long as it takes to load.
/// The numbered list stays as he read it: "#5" must keep meaning the same button. Only a fingerprint leaves here.
var listed = ""
func fingerprint(_ r: [String: Any]) -> String {
  let d = (try? JSONSerialization.data(withJSONObject: r, options: .sortedKeys)) ?? Data()
  return String(String(decoding: d, as: UTF8.self).hashValue)
}
func look() -> [String: Any] {
  let keep = (elements, targetPid)
  defer { (elements, targetPid) = keep }
  let front = NSWorkspace.shared.frontmostApplication, appId = front?.bundleIdentifier ?? ""
  if let front { targetPid = front.processIdentifier }
  // An app that is still opening answers nothing, and each question would wait a second or more: ask one short one first.
  let all = AXUIElementCreateSystemWide(), app = AXUIElementCreateApplication(targetPid)
  AXUIElementSetMessagingTimeout(all, 0.1)   // for every element
  defer { AXUIElementSetMessagingTimeout(all, 0) }   // 0: back to the usual
  AXUIElementSetMessagingTimeout(app, 0.1)
  var v: CFTypeRef?
  guard AXUIElementCopyAttributeValue(app, kAXWindowsAttribute as CFString, &v) == .success else { return ["key": "", "changed": false, "count": 0] }
  // A big window read in full would take longer than the pause it saves.
  guard let r = readElements(limit: 150, until: Date().addingTimeInterval(0.3)) else { return ["key": "", "changed": false, "count": 0] }
  let key = fingerprint(r)
  return ["key": key, "changed": key != listed, "count": elements.count, "appId": appId]
}

/// What a click at `at` would hit, or (without `at`) what has keyboard focus: for the risk check.
func inspect(_ at: CGPoint?) -> [String: Any] {
  let system = AXUIElementCreateSystemWide()
  var hit: AXUIElement?
  if let at {
    var e: AXUIElement?
    if AXUIElementCopyElementAtPosition(system, Float(at.x), Float(at.y), &e) == .success { hit = e }
  } else if let f = value(system, kAXFocusedUIElementAttribute), CFGetTypeID(f) == AXUIElementGetTypeID() {
    hit = (f as! AXUIElement)
  }
  var out: [String: Any] = [:]
  // Which app gets the keys, named even when it shares no accessibility info (some terminals).
  if at == nil, let app = NSWorkspace.shared.frontmostApplication {
    out["app"] = app.localizedName ?? ""
    out["appId"] = app.bundleIdentifier ?? ""
  }
  guard let e = hit else { return out }
  var pid: pid_t = 0
  let owned = AXUIElementGetPid(e, &pid) == .success, owner = NSRunningApplication(processIdentifier: pid)
  let secretive = !owned || secretApp(owner)
  if at != nil, owned, let owner {   // a click can land on an app that isn't in front
    out["app"] = owner.localizedName ?? ""
    out["appId"] = owner.bundleIdentifier ?? ""
  }
  if at == nil, !secretive, let v = value(e, kAXValueAttribute) as? String { out["empty"] = v.isEmpty }   // never what it holds
  // A click often lands on a label inside a button: walk up a little to the control that owns it.
  var node: AXUIElement? = e
  for _ in 0..<3 {
    guard let n = node else { break }
    let role = text(n, kAXRoleAttribute) ?? ""
    if out["role"] == nil || ACTIONABLE.contains(role) {
      out["role"] = role
      if let sub = text(n, kAXSubroleAttribute) { out["subrole"] = sub }
      if let name = text(n, kAXTitleAttribute) ?? text(n, kAXDescriptionAttribute) ?? text(n, kAXValueAttribute) { out["name"] = name }
      // label: safe to remember. name can be a field's contents, and nothing in a password manager is.
      out["label"] = secretive ? nil : text(n, kAXTitleAttribute) ?? text(n, kAXDescriptionAttribute)
      if ACTIONABLE.contains(role) { break }
    }
    if let parent = value(n, kAXParentAttribute), CFGetTypeID(parent) == AXUIElementGetTypeID() { node = (parent as! AXUIElement) } else { node = nil }
  }
  return out
}

func element(_ cmd: [String: Any]) throws -> AXUIElement {
  guard let id = cmd["element"] as? Int, id >= 1, id <= elements.count else { throw Fail("no element #\(cmd["element"] ?? "?") on screen now") }
  return elements[id - 1]
}

// MARK: speech

// Apple's on-device speech (macOS 26+): no download for the user, no account, audio stays on the Mac.
// The first use of a language may fetch Apple's model for it once.
func transcribe(_ path: String) async throws -> String {
  guard #available(macOS 26, *) else { throw Fail("Apple speech needs macOS 26; set up Whisper instead") }
  var found = await SpeechTranscriber.supportedLocale(equivalentTo: Locale.current)
  if found == nil { found = await SpeechTranscriber.supportedLocale(equivalentTo: Locale(identifier: "en-US")) }
  guard let locale = found else { throw Fail("Apple speech doesn't support this language") }
  let t = SpeechTranscriber(locale: locale, preset: .transcription)
  if let req = try await AssetInventory.assetInstallationRequest(supporting: [t]) { try await req.downloadAndInstall() }
  let analyzer = SpeechAnalyzer(modules: [t])
  let file = try AVAudioFile(forReading: URL(fileURLWithPath: path))
  async let text: String = t.results.reduce("") { $0 + String($1.text.characters) }
  try await analyzer.start(inputAudioFile: file, finishAfterFile: true)
  return try await text.trimmingCharacters(in: .whitespacesAndNewlines)
}

// MARK: commands

/// An image on disk -> its text (lines, top to bottom) and any QR or barcode payloads, all on this Mac.
func readImage(_ path: String) throws -> [String: Any] {
  let handler = VNImageRequestHandler(url: URL(fileURLWithPath: path))
  let text = VNRecognizeTextRequest(), codes = VNDetectBarcodesRequest()
  text.recognitionLevel = .accurate
  try handler.perform([text, codes])
  let lines = (text.results ?? []).compactMap { $0.topCandidates(1).first?.string }
  let found = (codes.results ?? []).compactMap { $0.payloadStringValue }
  return ["text": lines.joined(separator: "\n"), "codes": Array(NSOrderedSet(array: found)) as? [String] ?? found]
}

func point(_ cmd: [String: Any], _ key: String = "at") -> CGPoint? {
  guard let a = cmd[key] as? [Double], a.count == 2 else { return nil }
  return CGPoint(x: a[0], y: a[1])
}

func handle(_ cmd: [String: Any], reply: @escaping ([String: Any]) -> Void) throws {
  let op = cmd["op"] as? String ?? ""
  let flags = try parse(cmd["mods"] as? String ?? "").0
  let at = point(cmd) ?? pointer()
  switch op {
  case "info":
    let f = NSScreen.screens.first?.frame ?? .zero
    reply(["width": f.width, "height": f.height, "accessibility": AXIsProcessTrusted(), "screen": CGPreflightScreenCaptureAccess()])
  case "permissions":   // shows macOS's own prompts for what's missing
    let ax = AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue(): true] as CFDictionary)
    let screen = CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess()
    reply(["accessibility": ax, "screen": screen])
  case "show":
    follow = cmd["follow"] as? Bool ?? follow
    if cmd["visible"] as? Bool == true {
      if !cursor.isVisible { cursor.setFrameOrigin(origin(pointer())) }
      cursor.orderFrontRegardless()
    } else { cursor.orderOut(nil); bubble.orderOut(nil) }
    reply([:])
  case "say":
    say(cmd["text"] as? String ?? "", ms: cmd["ms"] as? Int ?? 4000)
    reply([:])
  case "target":
    reply(target())
  case "place":
    reply(caretPlace())
  case "before":
    reply(beforeCaret().map { ["char": $0] } ?? [:])
  case "inspect":
    reply(inspect(point(cmd)))
  case "elements":
    let r = readElements(limit: cmd["limit"] as? Int ?? 150) ?? [:]
    listed = fingerprint(r)
    reply(r)
  case "look":
    reply(look())
  case "point":   // only the drop moves: shows where an element action lands, the real pointer stays put
    glide(at) { reply([:]) }
  case "press":
    let e = try element(cmd)
    guard AXUIElementPerformAction(e, kAXPressAction as CFString) == .success else { throw Fail("that element can't be pressed") }
    reply([:])
  case "focus":
    let e = try element(cmd)
    guard AXUIElementSetAttributeValue(e, kAXFocusedAttribute as CFString, kCFBooleanTrue) == .success else { throw Fail("that element can't take focus") }
    reply([:])
  case "cursor":
    let p = pointer()
    reply(["x": p.x, "y": p.y])
  case "move":
    glide(at) { mouse(.mouseMoved, at); reply([:]) }
  case "click":
    let button: CGMouseButton = cmd["button"] as? String == "right" ? .right : cmd["button"] as? String == "middle" ? .center : .left
    glide(at) { click(at, button, count: cmd["count"] as? Int ?? 1, flags: flags); reply([:]) }
  case "down", "up":
    glide(at) {
      mouse(.mouseMoved, at)
      mouse(op == "down" ? .leftMouseDown : .leftMouseUp, at, flags: flags)
      buttonDown = op == "down"
      reply([:])
    }
  case "drag":
    guard let from = point(cmd, "from") else { throw Fail("drag needs from") }
    glide(from) {
      mouse(.mouseMoved, from)
      mouse(.leftMouseDown, from, flags: flags)
      for i in 1...12 {   // a few steps, so apps see a drag and not a jump
        let t = CGFloat(i) / 12
        mouse(.leftMouseDragged, CGPoint(x: from.x + (at.x - from.x) * t, y: from.y + (at.y - from.y) * t), flags: flags)
        cursor.setFrameOrigin(origin(CGPoint(x: from.x + (at.x - from.x) * t, y: from.y + (at.y - from.y) * t)))
        usleep(16_000)
      }
      mouse(.leftMouseUp, at, flags: flags)
      reply([:])
    }
  case "scroll":
    glide(at) { scroll(at, cmd["direction"] as? String ?? "down", cmd["amount"] as? Int ?? 3, flags: flags); reply([:]) }
  case "type":
    type(cmd["text"] as? String ?? "")
    reply([:])
  case "read":   // {file}: a screenshot -> {text, codes} (Vision: text and QR/barcodes)
    reply(try readImage(cmd["file"] as? String ?? ""))
  case "transcribe":   // {file}: a WAV on disk -> {text}
    let file = cmd["file"] as? String ?? ""
    Task {
      do { reply(["text": try await transcribe(file)]) }
      catch { reply(["error": (error as? Fail)?.message ?? "\(error)"]) }
    }
  case "paste":   // dictation: put text where the caret is via the clipboard, then give your clipboard back
    let board = NSPasteboard.general
    let saved = (board.pasteboardItems ?? []).map { item in
      Dictionary(uniqueKeysWithValues: item.types.compactMap { t in item.data(forType: t).map { (t, $0) } })
    }
    board.clearContents()
    board.setString(cmd["text"] as? String ?? "", forType: .string)
    for down in [true, false] {
      let e = CGEvent(keyboardEventSource: src, virtualKey: 9, keyDown: down)   // ⌘V
      e?.flags = .maskCommand
      post(e)
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {   // after the app has read it
      board.clearContents()
      board.writeObjects(saved.map { d in
        let item = NSPasteboardItem()
        for (t, data) in d { item.setData(data, forType: t) }
        return item
      })
      reply([:])
    }
  case "key":
    try press(cmd["text"] as? String ?? "", repeats: cmd["repeat"] as? Int ?? 1)
    reply([:])
  case "hold":   // holds modifiers (and a key) down for `seconds`, without blocking other commands
    let (mods, key) = try parse(cmd["text"] as? String ?? "")
    endHold?()
    held = mods
    if let key { let e = CGEvent(keyboardEventSource: src, virtualKey: key, keyDown: true); e?.flags = mods; post(e) }
    var ended = false
    let end = {
      if ended { return }   // released early: the timer below still fires
      ended = true
      endHold = nil
      if let key { let e = CGEvent(keyboardEventSource: src, virtualKey: key, keyDown: false); post(e) }
      held = []
      reply([:])
    }
    endHold = end
    DispatchQueue.main.asyncAfter(deadline: .now() + min(cmd["seconds"] as? Double ?? 1, 300), execute: end)
  case "release":   // he was stopped, or the task is over
    release()
    reply([:])
  default:
    throw Fail("unknown op \(op)")
  }
}

// MARK: main

if CommandLine.arguments.contains("--selftest") {   // run by the test suite: key parsing and replies
  // precondition, not assert: -O strips asserts
  let (f, k) = try parse("ctrl+shift+Tab")
  precondition(f.contains(.maskControl) && f.contains(.maskShift) && k == 48)
  let cmdC = try parse("super+c"), pageDown = try parse("Page_Down")
  precondition(cmdC.0.contains(.maskCommand) && cmdC.1 == 8 && pageDown.1 == 121)
  precondition((try? parse("hyper+q")) == nil)
  precondition(answered(["id": "com.apple.Notes"], 7)["id"] as? Int == 7)   // a result can't take the reply's id
  print("ok")
  exit(0)
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)

// Esc twice within 0.6 s, anywhere: stop. Needs Accessibility, like everything else here.
var lastEsc = Date.distantPast
NSEvent.addGlobalMonitorForEvents(matching: .keyDown) { e in
  guard e.keyCode == 53, e.cgEvent?.getIntegerValueField(.eventSourceUserData) != MARK else { return }
  if Date().timeIntervalSince(lastEsc) < 0.6 { send(["event": "stop"]); release(); lastEsc = .distantPast } else { lastEsc = Date() }
}

// Hold Fn (the 🌐 key) to dictate. Fn used with another key (Fn+arrow, Fn+F5...) is a shortcut, not dictation.
var fnDown = false
NSEvent.addGlobalMonitorForEvents(matching: [.flagsChanged, .keyDown]) { e in
  if e.type == .keyDown {
    // Not his own ⌘V: he may still be typing the last thing you said.
    if fnDown, e.cgEvent?.getIntegerValueField(.eventSourceUserData) != MARK { fnDown = false; send(["event": "fn", "cancel": true]) }
    return
  }
  guard e.keyCode == 63 else { return }
  let down = e.modifierFlags.contains(.function)
  if down == fnDown { return }
  fnDown = down
  send(["event": "fn", "down": down])
}

Thread.detachNewThread {
  while let line = readLine() {
    guard let data = line.data(using: .utf8),
          let cmd = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { continue }
    let id = cmd["id"] ?? NSNull()
    DispatchQueue.main.async {
      do { try handle(cmd) { send(answered($0, id)) } }
      catch { send(["id": id, "error": (error as? Fail)?.message ?? "\(error)"]) }
    }
  }
  DispatchQueue.main.async { release(); exit(0) }   // the server went away
}
app.run()
