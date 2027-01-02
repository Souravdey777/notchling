// Bob's menu (menu bar icon and right-click), as plain data: main.mjs fills in what's live and the actions,
// and a test can read it without Electron. Grouped as: update, talk, quick controls, what he shows and how,
// extras, hide/quit. Rows that only matter sometimes (the update, the song) only appear then.

export const ASK = ['Lock the screen', 'Turn on dark mode', "What's on port 3000?", 'Copy the text on screen', 'Read the QR code on screen', 'Empty the trash'];
export const BRAINS = [
  ['claude', 'Claude', 'ANTHROPIC_API_KEY in ~/.bob/.env'],
  ['chatgpt', 'ChatGPT', 'Your Plus or Pro plan, no API key'],
  ['gemini', 'Gemini', 'GEMINI_API_KEY in ~/.bob/.env'],
  ['local', 'This Mac (private)', 'Ollama or LM Studio running'],
  ['other', 'Another AI service', 'AI_URL, AI_API_KEY and AI_MODEL in ~/.bob/.env'],
];
// The shortcuts you can pick, the usual one first; '' is off. A fixed list: macOS never says when another app
// has a shortcut, or that one is nonsense, so a mistyped one could take a plain letter from every app.
export const SHORTCUTS = {
  talkKey: ['CommandOrControl+Shift+Space', 'Alt+Shift+Space', 'Control+Shift+Space'],
  muteKey: ['Alt+Shift+M', 'Control+Shift+M', 'Control+Alt+M'],
};
/** The saved shortcut, or the usual one if it isn't on the list. */
export const shortcut = (prefs, key) => (prefs[key] === '' || SHORTCUTS[key].includes(prefs[key]) ? prefs[key] : SHORTCUTS[key][0]);
const GLYPH = { Control: '⌃', Alt: '⌥', Shift: '⇧', CommandOrControl: '⌘' };
/** 'CommandOrControl+Shift+Space' -> ['⇧', '⌘', 'Space'], in the order Apple writes them. */
export const glyphs = (keys) => {
  const rank = (g) => ('⌃⌥⇧⌘'.indexOf(g) + 1) || 9;
  return keys ? keys.split('+').map((k) => GLYPH[k] ?? k).sort((a, b) => rank(a) - rank(b)) : [];
};
const mins = (ms) => Math.max(1, Math.round(ms / 60_000));

/**
 * s: { version, login (undefined unless installed): {openAtLogin, status}, update?: {version, headline}, listening, micMuted, micFixed (no level to mute), visible, track?: {name, artist, playing},
 *      focusEnds (0 = off), prefs: {sessions, meetings, music, water, bed, health, news, muted, speak, awake, provider, talkKey, muteKey},
 *      chatgpt (signed in),
 *      perms: {microphone, accessibility, screen, camera} (true, false, or undefined = unknown) }
 * a: the actions, by name (see main.mjs).
 */
export function menuItems(s, a, now = Date.now()) {
  const p = s.prefs, perms = s.perms;
  const known = Object.values(perms).filter((v) => v !== undefined);
  const granted = known.filter(Boolean).length;
  const tick = (label, key, sublabel) => ({ label, sublabel, type: 'checkbox', checked: !!p[key], click: () => a.toggle(key) });
  const perm = (label, key, allow) => ({
    label, type: 'checkbox', checked: perms[key] === true, enabled: perms[key] !== true,
    sublabel: perms[key] === true ? undefined : perms[key] === false ? 'Not allowed yet · click to allow' : 'Checking…',
    click: allow,
  });
  const keys = (key, name) => [
    { label: name, enabled: false },
    ...[...SHORTCUTS[key], ''].map((k) => ({ label: glyphs(k).join('') || 'Off', type: 'radio', checked: shortcut(p, key) === k, click: () => a.shortcut(key, k) })),
  ];
  const about = (id, text) => (id !== 'chatgpt' ? text : s.chatgpt ? 'Using your plan · screenshots he takes go to OpenAI' : 'Continue with ChatGPT · Plus or Pro, no API key');
  const brain = BRAINS.find(([id]) => id === p.provider) ?? BRAINS[0];
  return [
    ...(s.update ? [{ label: `Update to v${s.update.version}`, sublabel: s.update.headline || 'Click to download', click: a.update }, { type: 'separator' }] : []),

    { label: 'Bob is listening', type: 'checkbox', checked: s.listening, accelerator: shortcut(p, 'talkKey') || undefined, click: a.listen },
    { label: 'Type to Bob', click: a.type },
    { label: 'Hold fn anywhere to dictate', enabled: false },
    { label: 'What can Bob do?', submenu: ASK.map((t) => ({ label: `"${t}"`, click: () => a.ask(t) })) },
    { type: 'separator' },

    ...(s.track ? [{ label: `${s.track.name} · ${s.track.artist}`, submenu: [
      { label: s.track.playing ? 'Pause' : 'Play', click: () => a.music('playpause') },
      { label: 'Next', click: () => a.music('next') },
      { label: 'Previous', click: () => a.music('previous') },
    ] }] : []),
    s.micFixed
      ? { label: 'Mute my mic', sublabel: "This mic's level can't be changed", enabled: false }
      : { label: s.micMuted ? 'Unmute my mic' : 'Mute my mic', sublabel: s.micMuted ? 'Muted for every app' : undefined, accelerator: shortcut(p, 'muteKey') || undefined, click: a.mic },
    s.focusEnds > now
      ? { label: 'Stop focus session', sublabel: `${mins(s.focusEnds - now)} min left`, click: () => a.focus(false) }
      : { label: 'Start a focus session', sublabel: '25 min, then a 5 min break', click: () => a.focus(true) },
    tick('Keep Mac awake while AI works', 'awake'),
    ...(s.login ? [{ label: 'Open Bob at login', type: 'checkbox', checked: s.login.openAtLogin, click: a.login,
      sublabel: s.login.status === 'requires-approval' ? 'Not allowed yet · click to allow' : undefined }] : []),
    { type: 'separator' },

    { label: 'Show under the notch', submenu: [
      tick('AI coding sessions', 'sessions', 'Claude Code, Codex, Cursor, OpenCode, Copilot'),
      tick('Meetings', 'meetings', 'With a camera check before calls'),
      tick("What's playing", 'music'),
    ] },
    { label: 'Nudges and alerts', submenu: [
      tick('Battery, memory and disk warnings', 'health'),
      tick('Drink water', 'water'),
      tick('Go to bed', 'bed', 'After midnight'),
      tick('News about Bob', 'news', 'Launches and the like, now and then'),
      { label: 'Sound effects', type: 'checkbox', checked: !p.muted, click: () => a.toggle('muted') },
    ] },
    { label: `Bob's brain: ${brain[1]}`, submenu: [
      ...BRAINS.map(([id, label, sublabel]) => ({ label, sublabel: about(id, sublabel), type: 'radio', checked: p.provider === id, click: () => a.brain(id) })),
      { type: 'separator' },
      ...(s.chatgpt ? [{ label: 'See ChatGPT usage', click: () => a.open('https://chatgpt.com/settings/usage') }, { label: 'Sign out of ChatGPT', click: a.signOut }] : []),
      { label: 'Add an API key…', click: a.keys },
    ] },
    { label: 'Shortcuts', submenu: [
      ...keys('talkKey', 'Talk to Bob'),
      { type: 'separator' },
      ...keys('muteKey', 'Mute my mic'),
      { type: 'separator' },
      { label: 'Nothing happens? Another app may use it: pick another', enabled: false },
    ] },
    tick('Read replies out loud', 'speak', 'His voice starts a moment after the text'),
    { label: 'Permissions', sublabel: known.length ? `${granted} of ${known.length} allowed` : undefined, submenu: [
      perm('Microphone', 'microphone', () => a.allow('microphone')),
      perm('Use your Mac (Accessibility)', 'accessibility', () => a.allow('accessibility')),
      perm('See your screen', 'screen', () => a.allow('screen')),
      perm('Camera (meeting check)', 'camera', () => a.allow('camera')),
    ] },
    { type: 'separator' },

    { label: 'Make Bob dance', click: a.dance },
    { label: 'Help and more', submenu: [
      { label: 'Website', click: () => a.open('https://notchling.souravdey.space') },
      { label: 'GitHub', click: () => a.open('https://github.com/Souravdey777/notchling') },
      { label: 'Report a problem', click: a.report },
      { type: 'separator' },
      { label: 'Show the log', click: a.log },
      { label: 'Open the test lab', click: a.lab },
    ] },
    { type: 'separator' },
    { label: s.visible ? 'Hide Bob' : 'Show Bob', sublabel: s.visible ? 'The menu bar icon brings him back' : undefined, click: a.hide },
    { label: `Quit Bob (v${s.version})`, role: 'quit' },
  ];
}
