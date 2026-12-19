// Bob's ears on the microphone, for the call card (server/calls.ts): which apps are using it right now, by bundle
// id, as one line of JSON (["net.whatsapp.WhatsApp"]) each time that changes. Nothing is recorded or read: Core Audio
// is only asked which of its processes are running input (macOS 14.2 and later), which needs no permission.
// On an older macOS it prints {"any":true|false} instead: only whether the default input is in use at all.
// Run as `bob-micwatch out`: the same for sound going out (server/ambient.ts: which browser is really playing), as
// {"out":[ids],"titles":{app id: front window title}}: titles only for browsers that can't be asked anything else
// (Firefox, Zen), only while they're playing, and only if macOS lets Bob see window names (Screen Recording).
// Quits when its parent (Bob's server) is gone.
import AppKit
import CoreAudio
import Foundation

setvbuf(stdout, nil, _IOLBF, 0)

func address(_ selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
  AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
}
let system = AudioObjectID(kAudioObjectSystemObject)

let outMode = CommandLine.arguments.dropFirst().first == "out"

/** Bundle ids of the processes using an input (or, in out mode, sending sound out) right now, or nil if this macOS can't say. */
func usersOfInput() -> [String]? {
  var addr = address(kAudioHardwarePropertyProcessObjectList), size = UInt32(0)
  guard AudioObjectGetPropertyDataSize(system, &addr, 0, nil, &size) == noErr else { return nil }
  var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
  guard AudioObjectGetPropertyData(system, &addr, 0, nil, &size, &ids) == noErr else { return nil }
  var out = Set<String>()
  for id in ids {
    var running = UInt32(0), rsize = UInt32(MemoryLayout<UInt32>.size), raddr = address(outMode ? kAudioProcessPropertyIsRunningOutput : kAudioProcessPropertyIsRunningInput)
    guard AudioObjectGetPropertyData(id, &raddr, 0, nil, &rsize, &running) == noErr, running != 0 else { continue }
    var bundle: Unmanaged<CFString>? = nil, bsize = UInt32(MemoryLayout<Unmanaged<CFString>?>.size), baddr = address(kAudioProcessPropertyBundleID)
    if AudioObjectGetPropertyData(id, &baddr, 0, nil, &bsize, &bundle) == noErr, let b = bundle?.takeRetainedValue() as String?, !b.isEmpty { out.insert(b) }
  }
  return out.sorted()
}

/** Older macOS: is the default input running for anyone? */
func defaultInputInUse() -> Bool {
  var id = AudioDeviceID(0), size = UInt32(MemoryLayout<AudioDeviceID>.size)
  var addr = address(kAudioHardwarePropertyDefaultInputDevice)
  guard AudioObjectGetPropertyData(system, &addr, 0, nil, &size, &id) == noErr, id != 0 else { return false }
  var running = UInt32(0), rsize = UInt32(MemoryLayout<UInt32>.size)
  var raddr = address(kAudioDevicePropertyDeviceIsRunningSomewhere)
  return AudioObjectGetPropertyData(id, &raddr, 0, nil, &rsize, &running) == noErr && running != 0
}

/** The focused window's title and, if the browser shows it to Accessibility, its page's address. */
func axFront(_ pid: pid_t) -> (String, String?)? {
  guard AXIsProcessTrusted() else { return nil }
  let app = AXUIElementCreateApplication(pid)
  var win: CFTypeRef?
  guard AXUIElementCopyAttributeValue(app, kAXFocusedWindowAttribute as CFString, &win) == .success || AXUIElementCopyAttributeValue(app, kAXMainWindowAttribute as CFString, &win) == .success,
        let w = win else { return nil }
  let window = w as! AXUIElement
  var t: CFTypeRef?
  AXUIElementCopyAttributeValue(window, kAXTitleAttribute as CFString, &t)
  guard let title = t as? String, !title.isEmpty else { return nil }
  // The page: the first web area a few levels down, and its AXURL.
  var url: String?
  var queue: [(AXUIElement, Int)] = [(window, 0)], seen = 0
  while !queue.isEmpty, url == nil, seen < 200 {
    let (el, depth) = queue.removeFirst(); seen += 1
    var role: CFTypeRef?
    AXUIElementCopyAttributeValue(el, kAXRoleAttribute as CFString, &role)
    if (role as? String) == "AXWebArea" {
      var u: CFTypeRef?
      if AXUIElementCopyAttributeValue(el, "AXURL" as CFString, &u) == .success { url = (u as? URL)?.absoluteString ?? (u as? String) }
      continue
    }
    guard depth < 6 else { continue }
    var kids: CFTypeRef?
    if AXUIElementCopyAttributeValue(el, kAXChildrenAttribute as CFString, &kids) == .success, let k = kids as? [AXUIElement] { queue += k.map { ($0, depth + 1) } }
  }
  return (title, url)
}

/** Browsers with no scripting: the title of their front window is all there is to say what's playing. */
// Sound from any of a family's processes (Firefox plays through plugin-container); titles only from its browser apps (not Thunderbird).
let windowOnly: [(sound: String, apps: [String])] = [("org.mozilla.", ["org.mozilla.firefox", "org.mozilla.nightly"]), ("app.zen-browser.", ["app.zen-browser."])]
func titles(for users: [String]) -> [String: String] {
  var out: [String: String] = [:]
  let windows = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]) ?? []
  for family in windowOnly where users.contains(where: { $0.hasPrefix(family.sound) }) {
    for app in NSWorkspace.shared.runningApplications where app.activationPolicy == .regular && family.apps.contains(where: { (app.bundleIdentifier ?? "").hasPrefix($0) }) {
      // Its front window's title (and page address) through Accessibility, which Bob has for his hands; failing that,
      // the window list (needs Screen Recording). Never a private window.
      if let id = app.bundleIdentifier, let (title, url) = axFront(app.processIdentifier) {
        if !title.contains("Private Browsing") { out[id] = String(title.prefix(200)); if let url { out[id + "#url"] = String(url.prefix(500)) } }
        continue
      }
      let name = windows.first { ($0[kCGWindowOwnerPID as String] as? Int32) == app.processIdentifier && ($0[kCGWindowLayer as String] as? Int) == 0
        && !(($0[kCGWindowName as String] as? String) ?? "").isEmpty && !(($0[kCGWindowName as String] as? String) ?? "").contains("Private Browsing") }?[kCGWindowName as String] as? String
      if let id = app.bundleIdentifier, let name { out[id] = String(name.prefix(200)) }
    }
  }
  return out
}

var last = ""
func report() {
  let line: String
  if outMode {
    let users = usersOfInput() ?? []
    let data = try? JSONSerialization.data(withJSONObject: ["out": users, "titles": titles(for: users)], options: [.sortedKeys])
    line = data.flatMap { String(data: $0, encoding: .utf8) } ?? "{\"out\":[]}"
  } else if let users = usersOfInput(), let data = try? JSONSerialization.data(withJSONObject: users), let json = String(data: data, encoding: .utf8) { line = json }
  else { line = "{\"any\":\(defaultInputInUse())}" }
  if line != last { last = line; print(line) }
}

// Once a second: cheap (a few property reads), and it catches every app starting or stopping without a listener per process.
report()
Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in
  if getppid() == 1 { exit(0) }   // Bob's server is gone
  report()
}
RunLoop.main.run()
