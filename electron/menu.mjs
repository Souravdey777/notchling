// Bob's menu (menu bar icon and right-click), as plain data: main.mjs fills in what's live and the actions,
// and a test can read it without Electron. Grouped as: update, talk, quick controls, what he shows and how,
// extras, hide/quit. Rows that only matter sometimes (the update, the song) only appear then.

// Windows: no macOS shortcuts behind these, so things his hands and brain do well there.
export const ASK_PC = ['Open Notepad and write a haiku', 'Search YouTube for lo-fi music', 'Copy the text on screen', 'Read the QR code on screen', "What's next on my calendar?", 'Turn on dark mode', 'Empty the Recycle Bin', "What's on port 3000?"];
// Linux (GNOME): the same, with its own apps and words.
export const ASK_LINUX = ['Open Text Editor and write a haiku', 'Search YouTube for lo-fi music', 'Copy the text on screen', 'Read the QR code on screen', "What's next on my calendar?", 'Turn on dark mode', 'Empty the trash', "What's on port 3000?"];
export const ASK = ['Lock the screen', 'Turn on dark mode', "What's on port 3000?", 'Copy the text on screen', 'Read the QR code on screen', 'Empty the trash'];
export const BRAINS = [
  ['claude', 'Claude', 'ANTHROPIC_API_KEY in ~/.bob/.env'],
  ['gemini', 'Gemini', 'GEMINI_API_KEY in ~/.bob/.env'],
  ['local', 'This computer (private)', 'Ollama or LM Studio running'],
  // A subscription instead of a key: Bob runs the CLI you're signed in to.
  ['claude-code', 'Claude subscription', 'Claude Code signed in · no API key'],
  ['codex', 'ChatGPT subscription', 'Codex CLI signed in · no API key'],
  ['gemini-cli', 'Google subscription', 'Gemini CLI signed in · text only'],
  ['opencode', 'OpenCode', 'Any provider signed in to OpenCode'],
];
const mins = (ms) => Math.max(1, Math.round(ms / 60_000));

/**
 * s: { version, update?: {version, headline}, listening, micMuted, micFixed (no level to mute), visible, track?: {name, artist, playing},
 *      focusEnds (0 = off), prefs: {sessions, meetings, music, water, bed, health, news, muted, speak, awake, provider},
 *      perms: {microphone, accessibility, screen, camera} (true, false, or undefined = unknown) }
 * a: the actions, by name (see main.mjs).
 */
export function menuItems(s, a, now = Date.now()) {
  const p = s.prefs, perms = s.perms;
  const mac = (s.platform ?? 'darwin') === 'darwin', win = s.platform === 'win32', linux = s.platform === 'linux';
  const pc = mac ? 'Mac' : 'PC';
  const bob = s.name || 'Bob';   // the name you gave him
  const known = Object.values(perms).filter((v) => v !== undefined);
  const granted = known.filter(Boolean).length;
  const tick = (label, key, sublabel) => ({ label, sublabel, type: 'checkbox', checked: !!p[key], click: () => a.toggle(key) });
  const perm = (label, key, allow) => ({
    label, type: 'checkbox', checked: perms[key] === true, enabled: perms[key] !== true,
    sublabel: perms[key] === true ? undefined : perms[key] === false ? 'Not allowed yet · click to allow' : 'Checking…',
    click: allow,
  });
  const brains = BRAINS.map(([id, label, sub]) => [id, id === 'local' && mac ? 'This Mac (private)' : label, sub]);
  const brain = brains.find(([id]) => id === p.provider) ?? brains[0];
  // Its plan's limit is used up: another brain stands in until it resets.
  const t = s.thinking, standIn = t && t.using !== t.chosen ? BRAINS.find(([id]) => id === t.using) : undefined;
  const until = t?.until ? new Date(t.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  return [
    ...(s.update ? [{ label: s.update.ready ? `Restart to update to v${s.update.version}` : `Update to v${s.update.version}`,
      sublabel: s.update.headline || (s.update.ready ? 'Downloaded · or it installs when you quit' : 'Click to download'), click: a.update }, { type: 'separator' }] : []),

    { label: `${bob} is listening`, type: 'checkbox', checked: s.listening, accelerator: 'CommandOrControl+Shift+Space', click: a.listen },
    { label: `Type to ${bob}`, click: a.type },
    { label: mac ? 'Hold fn anywhere to dictate' : linux ? 'Hold Ctrl+Super+Space anywhere to dictate' : 'Hold Ctrl+Win anywhere to dictate', enabled: false },
    { label: `What can ${bob} do?`, submenu: (mac ? ASK : linux ? ASK_LINUX : ASK_PC).map((t) => ({ label: `"${t}"`, click: () => a.ask(t) })) },
    { type: 'separator' },

    ...(s.track ? [{ label: `${s.track.name} · ${s.track.artist}`, submenu: [
      { label: s.track.playing ? 'Pause' : 'Play', click: () => a.music('playpause') },
      { label: 'Next', click: () => a.music('next') },
      { label: 'Previous', click: () => a.music('previous') },
    ] }] : []),
    s.micFixed
      ? { label: 'Mute my mic', sublabel: "This mic's level can't be changed", enabled: false }
      : { label: s.micMuted ? 'Unmute my mic' : 'Mute my mic', sublabel: s.micMuted ? 'Muted for every app' : undefined, accelerator: 'Alt+Shift+M', click: a.mic },
    s.focusEnds > now
      ? { label: 'Stop focus session', sublabel: `${mins(s.focusEnds - now)} min left`, click: () => a.focus(false) }
      : { label: 'Start a focus session', sublabel: '25 min, then a 5 min break', click: () => a.focus(true) },
    tick(`Keep ${pc} awake while AI works`, 'awake'),
    { type: 'separator' },

    { label: mac ? 'Show under the notch' : 'Show under the island', submenu: [
      tick('AI coding sessions', 'sessions', 'Claude Code, Codex, Cursor, OpenCode, Copilot'),
      tick('Meetings', 'meetings', 'With a camera check before calls'),
      ...(mac ? [] : [{ label: 'Connect Google Calendar…', sublabel: 'Or Outlook, iCloud: its private iCal address', click: a.calendar }]),   // the Mac reads its own Calendar
      tick("What's playing", 'music'),
    ] },
    { label: 'Nudges and alerts', submenu: [
      tick('Battery, memory and disk warnings', 'health'),
      tick('Drink water', 'water'),
      tick('Go to bed', 'bed', 'After midnight'),
      tick('News about Bob', 'news', 'Launches and the like, now and then'),
      { label: 'Sound effects', type: 'checkbox', checked: !p.muted, click: () => a.toggle('muted') },
    ] },
    { label: `${bob}'s brain: ${brain[1]}`, sublabel: standIn ? `Limit hit · using ${standIn[1]}${until ? ` until ${until}` : ''}` : undefined, submenu: [
      ...brains.map(([id, label, sublabel]) => ({ label, sublabel, type: 'radio', checked: p.provider === id, click: () => a.brain(id) })),
      { type: 'separator' },
      ...(mac ? [] : [{ label: 'When a plan hits its limit', sublabel: 'He switches to your next one by himself', enabled: false },
        { label: 'Choose subscription or API key…', click: a.brainSetup }]),
      { label: 'Add an API key…', click: a.keys },
    ] },
    tick('Read replies out loud', 'speak', 'His voice starts a moment after the text'),
    { label: 'Permissions', sublabel: known.length ? `${granted} of ${known.length} allowed` : undefined, submenu: [
      perm('Microphone', 'microphone', () => a.allow('microphone')),
      // Windows asks for neither: his hands can use the PC and see the screen as they are.
      ...(mac ? [perm('Use your Mac (Accessibility)', 'accessibility', () => a.allow('accessibility')),
        perm('See your screen', 'screen', () => a.allow('screen'))] : []),
      perm('Camera (meeting check)', 'camera', () => a.allow('camera')),
      // Linux: GNOME asks once ("Allow remote interaction?", then which screen); forgetting it asks again.
      ...(linux ? [{ label: 'Use and see your screen', sublabel: 'GNOME asks once when he first needs it', click: a.resetPortal }] : []),
    ] },
    // Windows: an app running as administrator ignores a normal process's clicks and keys (UIPI).
    ...(win ? [{ label: `Let ${bob} use admin apps`, type: 'checkbox', checked: !!s.elevated, enabled: !s.elevated,
      sublabel: s.elevated ? 'His hands run as administrator until you quit' : 'Asks Windows once (UAC)', click: a.elevate }] : []),
    { type: 'separator' },

    { label: `Make ${bob} dance`, click: a.dance },
    ...(mac ? [] : [{ label: s.name && s.name !== 'Bob' ? `Rename ${bob}…` : 'Give Bob a name…', sublabel: s.user ? `He calls you ${s.user}` : undefined, click: a.rename }]),
    { label: 'Help and more', submenu: [
      { label: 'Website', click: () => a.open('https://notchling.souravdey.space') },
      { label: 'GitHub', click: () => a.open('https://github.com/Souravdey777/notchling') },
      { label: 'Report a problem', click: a.report },
      { type: 'separator' },
      { label: 'Show the log', click: a.log },
      { label: 'Open the test lab', click: a.lab },
    ] },
    { type: 'separator' },
    { label: s.visible ? `Hide ${bob}` : `Show ${bob}`, sublabel: s.visible ? (mac ? 'The menu bar icon brings him back' : 'The tray icon brings him back') : undefined, click: a.hide },
    { label: `Quit ${bob} (v${s.version})`, role: 'quit' },
  ];
}
