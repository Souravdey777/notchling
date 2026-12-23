// The README's island pictures (docs/images/*.webp): Bob's real page, with sample events, on the top of a
// MacBook display with a light wallpaper and the macOS menu bar, zoomed in the way Apple shows a detail.
// Needs Bob running (npm run dev, or the app) on 127.0.0.1:4848, and cwebp (brew install webp).
// Your Bob isn't affected: this page ignores live events.
//   npx electron scripts/readme-shots/main.cjs            every picture
//   npx electron scripts/readme-shots/main.cjs working    just one
const { app, BrowserWindow } = require('electron');
const { spawnSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const OUT = path.join(__dirname, '../../docs/images');
const URL = `http://127.0.0.1:${process.env.BOB_PORT ?? 4848}/`;
const Z = 1.5;   // page zoom on a 2x screen = 3x pictures, still sharp when the README shows them zoomed in
const DISPLAY = 1512;   // a 14" MacBook Pro's screen width in points: the menus clear a tall island
const TRAY = fs.readFileSync(path.join(__dirname, '../../electron/trayTemplate@2x.png')).toString('base64');

const MENUS = {
  Finder: ['File', 'Edit', 'View', 'Go', 'Window', 'Help'],
  Contacts: ['File', 'Edit', 'View', 'Card', 'Window', 'Help'],
  Messages: ['File', 'Edit', 'View', 'Conversations', 'Window', 'Help'],
  Terminal: ['Shell', 'Edit', 'View', 'Window', 'Help'],
};
const now = Date.now();
const SHOTS = [
  { name: 'idle', h: 140, app: 'Finder', hover: true, events: [] },
  { name: 'working', h: 180, app: 'Contacts', events: [
    { session: 'hands', state: 'working', work: { task: 'search for Jev in Contacts', step: 3, doing: 'Pressing “Search” in Contacts' } }] },
  { name: 'asking', h: 220, app: 'Messages', events: [
    { session: 'hands', state: 'needs_attention', bubble: 'Send “On my way, see you at 6!” to Jev in Messages?', confirm: 'demo' }] },
  { name: 'done', h: 100, app: 'Contacts', events: [
    { session: 'hands', state: 'done', bubble: "Done · Jev's card is open", project: 'Contacts', meta: '6 steps' }] },
  { name: 'setup', h: 220, app: 'Finder', events: [
    { session: 'hands', state: 'needs_attention', bubble: 'I need two permissions to use your Mac', setup: { accessibility: true, screen: false } }] },
  { name: 'sessions', h: 250, app: 'Terminal', hover: true, events: [
    { session: 's1', project: 'notchling', title: 'Fix dictation test', state: 'working', bubble: 'editing voice.ts' },
    { session: 's2', project: 'api', title: 'Rate-limit /chat', state: 'working', bubble: 'running npm test' },
    { session: 's3', project: 'site', title: 'Island polish', state: 'done', bubble: 'done ✓', badge: { kind: 'pr', text: 'PR ready' } },
    { session: 'ambient', card: { id: 'meet', kind: 'meeting', title: 'Standup', at: now + 5 * 60_000, url: 'https://example.com' } }] },
  // For the site's /docs page (npm run docs-shots copies them to site/media/docs).
  { name: 'states', h: 250, app: 'Terminal', hover: true, events: [
    { session: 's1', project: 'notchling', title: 'Add the docs page', state: 'needs_attention', bubble: 'needs your OK: running npm test' },
    { session: 'agent:codex:api', project: 'api', title: 'Codex', state: 'working', bubble: 'working' },
    { session: 's3', project: 'site', title: 'Fix the FAQ icon', state: 'listening', bubble: 'on it' },
    { session: 's4', project: 'cli', title: 'Bump to 0.0.4', state: 'failed', bubble: 'hit an error', ended: true }] },
  { name: 'update', h: 220, app: 'Finder', hover: true, events: [
    { session: 'ambient', card: { id: 'update', kind: 'update', title: 'Bob v0.0.3', url: 'https://github.com/Souravdey777/notchling/releases/tag/v0.0.3', note: 'Watches Codex and Cursor too' } }] },
  { name: 'music', h: 220, app: 'Finder', hover: true, events: [
    { session: 'ambient', card: { id: 'music', kind: 'music', title: 'Midnight City', note: 'M83', playing: true, url: 'Spotify' } }] },
];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// An original light wallpaper: soft overlapping forms in pale blue, lilac, peach and mint.
const WALLPAPER = `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 400" preserveAspectRatio="xMidYMid slice">
<defs><filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="55"/></filter>
<filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="18"/></filter></defs>
<rect width="1280" height="400" fill="#eef1f7"/>
<g filter="url(#b)">
<ellipse cx="180" cy="60" rx="380" ry="180" fill="#cddcf7"/>
<ellipse cx="640" cy="-20" rx="420" ry="150" fill="#f4f6fb"/>
<ellipse cx="1080" cy="90" rx="360" ry="200" fill="#f6dcd2"/>
<ellipse cx="820" cy="330" rx="460" ry="170" fill="#e2d7f4"/>
<ellipse cx="260" cy="380" rx="420" ry="160" fill="#d5ece6"/>
</g>
<g filter="url(#s)" opacity=".7">
<path d="M-50 250 C 250 150, 520 330, 820 220 S 1200 120, 1330 190 L1330 260 C 1180 210, 1000 300, 800 300 S 300 220, -50 330 Z" fill="#ffffff"/>
<path d="M-50 120 C 300 40, 600 200, 900 110 S 1200 30, 1330 70 L1330 105 C 1150 80, 980 170, 880 160 S 320 90, -50 170 Z" fill="#ffffff" opacity=".6"/>
</g></svg>`)}`;

const ICON = {   // 16 pt menu bar icons, drawn like the system's
  battery: '<svg width="27" height="13" viewBox="0 0 27 13"><rect x=".75" y=".75" width="22.5" height="11.5" rx="3.2" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="1.2"/><rect x="2.6" y="2.6" width="16" height="7.8" rx="1.8" fill="currentColor"/><path d="M25 4.5v4c.9-.3 1.5-1.1 1.5-2s-.6-1.7-1.5-2z" fill="currentColor" fill-opacity=".45"/></svg>',
  wifi: '<svg width="17" height="13" viewBox="0 0 17 13"><path d="M8.5 12.2 6.2 9.6a3.4 3.4 0 0 1 4.6 0zM3.9 7.3a6.6 6.6 0 0 1 9.2 0l1.3-1.4a8.6 8.6 0 0 0-11.8 0zM1.1 4.4a10.6 10.6 0 0 1 14.8 0l1.2-1.4a12.6 12.6 0 0 0-17.2 0z" fill="currentColor"/></svg>',
  search: '<svg width="15" height="15" viewBox="0 0 15 15"><circle cx="6.2" cy="6.2" r="4.6" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M9.6 9.6 13.6 13.6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  control: '<svg width="17" height="15" viewBox="0 0 17 15"><rect x=".8" y=".8" width="15.4" height="5.6" rx="2.8" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="13.4" cy="3.6" r="1.8" fill="currentColor"/><rect x=".8" y="8.6" width="15.4" height="5.6" rx="2.8" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="3.6" cy="11.4" r="1.8" fill="currentColor"/></svg>',
};

function desktop(appName, viewport = DISPLAY) {
  const edge = 16 + (viewport - DISPLAY) / 2;   // a narrower viewport is the middle of the screen: the menus run off its sides
  const menus = MENUS[appName].map((m) => `<span>${m}</span>`).join('');
  return `<div id="rs-wall"></div><div id="rs-bar">
    <div class="l"><b>${appName}</b>${menus}</div>
    <div class="r"><img src="data:image/png;base64,${TRAY}">${ICON.battery}${ICON.wifi}${ICON.search}${ICON.control}<span>Wed 16 Dec&nbsp;&nbsp;9:41</span></div></div>
  <style>
    #rs-wall { position: fixed; inset: 0; z-index: -2; background: url("${WALLPAPER}") center top / cover; }
    #rs-bar { position: fixed; top: 0; left: 0; right: 0; height: 37px; z-index: -1; display: flex; justify-content: space-between; align-items: center;
      padding: 0 16px; box-sizing: border-box; color: rgba(0,0,0,.86); font: 500 13.5px/1 -apple-system, BlinkMacSystemFont, sans-serif;
      background: rgba(255,255,255,.42); -webkit-backdrop-filter: blur(24px) saturate(1.6); backdrop-filter: blur(24px) saturate(1.6); }
    #rs-bar .l, #rs-bar .r { position: absolute; display: flex; align-items: center; gap: 20px; white-space: nowrap; }
    #rs-bar .l { left: ${edge}px; } #rs-bar .r { right: ${edge}px; }
    #rs-bar .r { gap: 18px; }
    #rs-bar b { font-weight: 700; }
    #rs-bar img { width: 18px; height: 18px; }
  </style>`;
}

// Zoomed in on the island, the way Apple shows a detail: the bezel's top edge and camera, the screen under it,
// the sides and bottom fading into white. crop = how many points of the screen's width to show.
function frame(png, h, crop) {
  const fade = 'linear-gradient(to right,transparent,#000 70px,#000 calc(100% - 70px),transparent),linear-gradient(#000 calc(100% - 40px),transparent)';
  return `<!doctype html><html><body style="margin:0;background:#fff">
  <div style="width:${crop}px;margin:0 auto;padding-top:28px;overflow:hidden;-webkit-mask-image:${fade};-webkit-mask-composite:source-in">
    <div style="height:2.5px;background:linear-gradient(#e4e5e8,#b9bbbf)"></div>
    <div style="position:relative;height:15px;background:#060607">
      <div style="position:absolute;left:50%;top:5px;width:6px;height:6px;margin-left:-3px;border-radius:50%;background:radial-gradient(circle at 35% 35%,#3a4766,#0d1018 70%)"></div>
    </div>
    <img src="${png}" style="display:block;width:${DISPLAY}px;height:${h}px;margin-left:${(crop - DISPLAY) / 2}px">
  </div></body></html>`;
}
const frameH = (h) => 28 + 2.5 + 15 + h;

async function shoot(shot) {
  const win = new BrowserWindow({
    width: DISPLAY * Z, height: Math.round(shot.h * Z), show: false, frame: false, useContentSize: true,
    // A fresh partition: no saved session tiles; preload.cjs makes the page draw a notched MacBook's island.
    webPreferences: { partition: 'readme-' + shot.name, preload: path.join(__dirname, 'preload.cjs'), contextIsolation: false, sandbox: false },
  });
  await win.loadURL(URL);
  win.webContents.setZoomFactor(Z);
  const js = (s) => win.webContents.executeJavaScript(s);
  for (let i = 0; i < 100 && !(await js('!!window.bob')); i++) await wait(200);
  await js(`bob.setListen(false); document.body.insertAdjacentHTML('afterbegin', ${JSON.stringify(desktop(shot.app))});`);
  await wait(2500);   // his model loads and settles
  for (const ev of shot.events) await js(`bob.handle(${JSON.stringify(ev)})`);
  // Only the shot's own tiles: drop live ones that reached the page anyway (the song you're playing, your meetings).
  const keep = shot.events.map((ev) => ev.card?.id).filter(Boolean);
  await js(`{ const c = bob.presence.cards; for (const id of [...c.keys()]) if (!${JSON.stringify(keep)}.includes(id)) c.delete(id); bob.presence.render(); }`);
  if (shot.hover) await js(`document.getElementById('island').dispatchEvent(new PointerEvent('pointerenter'))`);
  await wait(1800);   // the island's springs settle
  const screen = await win.webContents.capturePage();
  // Show just the island and what hangs under it, plus some menu bar either side.
  const used = await js(`Math.max(...['island', 'tiles', 'hint'].map((id) => document.getElementById(id))
    .filter((el) => el && !el.hidden && getComputedStyle(el).opacity !== '0').map((el) => el.getBoundingClientRect().width))`);
  const crop = Math.round(Math.min(DISPLAY, Math.max(640, used + 240)));

  // Second pass: the screen inside the MacBook frame.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'readme-'));
  fs.writeFileSync(path.join(tmp, 'screen.png'), screen.toPNG());
  fs.writeFileSync(path.join(tmp, 'frame.html'), frame('screen.png', shot.h, crop));
  win.setContentSize(Math.round(crop * Z), Math.round(frameH(shot.h) * Z));
  await win.loadFile(path.join(tmp, 'frame.html'));
  win.webContents.setZoomFactor(Z);
  await wait(300);
  const img = await win.webContents.capturePage();
  const png = path.join(tmp, 'out.png'), webp = path.join(OUT, `${shot.name}.webp`);
  fs.writeFileSync(png, img.toPNG());
  // WebP: a third the size of JPEG and a tenth of PNG, so the README loads fast.
  const out = spawnSync('cwebp', ['-quiet', '-q', '88', '-m', '6', png, '-o', webp]);
  fs.rmSync(tmp, { recursive: true });
  if (out.error || out.status) throw new Error('cwebp failed (brew install webp)');
  console.log(`docs/images/${shot.name}.webp`, img.getSize(), `${Math.round(fs.statSync(webp).size / 1024)} KB`);
}

module.exports = { desktop, DISPLAY, wait };
// Run directly? (require.main isn't this module when Electron loads the entry, so compare argv instead.)
if (!process.argv.slice(1).some((a) => path.resolve(a) === __filename)) return;
const only = SHOTS.find((s) => s.name === process.argv.at(-1));
if (only) app.whenReady().then(() => shoot(only)).catch((e) => { console.error(only.name, e.message); process.exitCode = 1; }).finally(() => app.quit());
else {
  // ponytail: one process per picture; a second page load in the same process fails with ERR_FAILED.
  let failed = 0;
  for (const s of SHOTS) failed += spawnSync(process.execPath, [__filename, s.name], { stdio: 'inherit' }).status ? 1 : 0;
  process.exit(failed ? 1 : 0);
}
