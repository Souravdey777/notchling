// Bob's menu (menu bar icon and right-click), as plain data: main.mjs fills in what's live and the actions,
// and a test can read it without Electron. Grouped as: update, talk, quick controls, what he shows and how,
// extras, hide/quit. Rows that only matter sometimes (the update, the song) only appear then.

export const ASK = ['Lock the screen', 'Turn on dark mode', "What's on port 3000?", 'Copy the text on screen', 'Read the QR code on screen', 'Empty the trash'];
export const BRAINS = [
  ['claude', 'Claude', 'ANTHROPIC_API_KEY in ~/.bob/.env'],
  ['gemini', 'Gemini', 'GEMINI_API_KEY in ~/.bob/.env'],
  ['local', 'This Mac (private)', 'Ollama or LM Studio running'],
];
/** The panel's widgets (web/panel.ts), in the order they show. */
export const WIDGETS = [
  ['sessions', 'Claude Code sessions'],
  ['bob', 'Bob (talk, and what he held back)'],
  ['music', 'Media'],
  ['calendar', 'Calendar'],
  ['apps', 'Apps and browser tabs'],
];
/** On until you choose: the first four. Apps reads your browser's tabs, so it waits to be ticked. */
export const DEFAULT_WIDGETS = ['music', 'calendar', 'sessions', 'bob'];
const mins = (ms) => Math.max(1, Math.round(ms / 60_000));

/**
 * s: { version, update?: {version, headline}, listening, micMuted, micFixed (no level to mute), visible, track?: {name, artist, playing},
 *      focusEnds (0 = off), prefs: {sessions, meetings, music, water, bed, health, muted, speak, awake, provider, widgets: string[], cols: 1-4},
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
  const brain = BRAINS.find(([id]) => id === p.provider) ?? BRAINS[0];
  const usable = (Array.isArray(p.widgets) ? p.widgets : DEFAULT_WIDGETS).filter((id) => WIDGETS.some(([w]) => w === id));
  const shown = usable.length ? usable : DEFAULT_WIDGETS, cols = p.cols ?? 4, home = p.home ?? 'now';   // nothing usable saved: the defaults, as the panel shows
  const nameOf = (id) => WIDGETS.find(([w]) => w === id)?.[1] ?? id;
  return [
    ...(s.update ? [{ label: `Update to v${s.update.version}`, sublabel: s.update.headline || 'Click to download', click: a.update }, { type: 'separator' }] : []),

    { label: 'Bob is listening', type: 'checkbox', checked: s.listening, accelerator: 'CommandOrControl+Shift+Space', click: a.listen },
    { label: 'Type to Bob', click: a.type },
    { label: 'Hold fn anywhere to dictate', enabled: false },
    { label: 'What can Bob do?', submenu: ASK.map((t) => ({ label: `"${t}"`, click: () => a.ask(t) })) },
    { type: 'separator' },

    ...(s.track?.web && !s.track.web.controls ? [{ label: `${s.track.name} · ${s.track.web.site} in ${s.track.web.browserName}`, enabled: false }] : []),
    ...(s.track && !(s.track.web && !s.track.web.controls) ? [{ label: `${s.track.name} · ${s.track.artist}`, submenu: [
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
    tick('Keep Mac awake while AI works', 'awake'),
    { type: 'separator' },

    { label: 'Show under the notch', submenu: [
      tick('AI coding sessions', 'sessions', 'Claude Code, Codex, Cursor, OpenCode, Copilot'),
      tick('Meetings', 'meetings', 'With a camera check before calls'),
      tick("What's playing", 'music'),
      tick('Videos and music in browser tabs', 'webmedia', 'Play/pause too: Chrome › View › Developer › Allow JavaScript from Apple Events'),
      tick('Calls', 'calls', 'Zoom, Meet, Teams, FaceTime, WhatsApp… with a timer and mute'),
      tick('Pause music during calls', 'callpause', 'And play it again after'),
    ] },
    { label: 'Panel', sublabel: `${shown.length} widget${shown.length === 1 ? '' : 's'} · ${Math.min(cols, shown.length)} side by side`, submenu: [
      { label: 'Show when you hover the notch', enabled: false },
      ...WIDGETS.map(([id, label]) => ({
        label, type: 'checkbox', checked: shown.includes(id),
        enabled: !(shown.length === 1 && shown.includes(id)),   // at least one stays
        click: () => a.widget(id),
      })),
      { label: `First: ${nameOf(shown[0])}`, submenu: shown.map((id, i) => ({ label: nameOf(id), type: 'radio', checked: i === 0, click: () => a.first(id) })) },
      { type: 'separator' },
      { label: 'Side by side', enabled: false },
      ...[1, 2, 3, 4].map((n) => ({ label: n === 1 ? '1 column' : `${n} columns`, type: 'radio', checked: cols === n, click: () => a.columns(n) })),
      { type: 'separator' },
      { label: 'Opens on', enabled: false },
      ...[['now', "What you're doing", 'The song playing and the app you\'re in (needs Apps on for the app)'], ['smart', 'What needs you', 'Claude Code when a session needs you, else the song playing'], ['first', 'The first page'], ['last', 'Where I left off']]
        .map(([id, label, sublabel]) => ({ label, sublabel, type: 'radio', checked: home === id, click: () => a.home(id) })),
    ] },
    { label: 'Nudges and alerts', submenu: [
      tick('Battery, memory and disk warnings', 'health'),
      tick('Drink water', 'water'),
      tick('Go to bed', 'bed', 'After midnight'),
      { label: 'Sound effects', type: 'checkbox', checked: !p.muted, click: () => a.toggle('muted') },
    ] },
    { label: `Bob's brain: ${brain[1]}`, submenu: [
      ...BRAINS.map(([id, label, sublabel]) => ({ label, sublabel, type: 'radio', checked: p.provider === id, click: () => a.brain(id) })),
      { type: 'separator' },
      { label: 'Add an API key…', click: a.keys },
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
