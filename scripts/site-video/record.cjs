// The landing page's hero video (site/media/hero.mp4 + .webm): Bob's real page playing a short story
// (idle, hover for the session tiles, a task with his hands, asking, done) on the top of a MacBook.
// Needs Bob running on 127.0.0.1:4848 (your Bob isn't affected: this page ignores live events) and ffmpeg.
//   npx electron scripts/site-video/record.cjs
const { app, BrowserWindow } = require('electron');
const { spawnSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const { desktop, wait } = require('../readme-shots/main.cjs');
const OUT = path.join(__dirname, '../../site/media');
const URL = `http://127.0.0.1:${process.env.BOB_PORT ?? 4848}/`;
const W = 760, H = 300, TOP = 40, BEZEL = 15, EDGE = 2.5;   // points; the video is 3x: 2280 x 900
const X = 3, Z = 1.5;   // pixels per point: page zoom 1.5 on a 2x screen
const SCREEN = H - TOP - BEZEL - EDGE;
const FPS = 30;

const task = 'text Jev that I’m on my way';
const work = (step, doing) => ({ session: 'hands', state: 'working', work: { task, step, doing } });
// [seconds from start, what happens]
const STORY = [
  [0.0, { session: 's1', project: 'notchling', title: 'Fix dictation test', state: 'working', bubble: 'editing voice.ts' }],
  [0.0, { session: 's2', project: 'api', title: 'Rate-limit /chat', state: 'working', bubble: 'running npm test' }],
  [0.0, { session: 's3', project: 'site', title: 'Island polish', state: 'done', bubble: 'done ✓', badge: { kind: 'pr', text: 'PR ready' } }],
  [1.2, 'hover'],
  [4.4, 'leave'],
  [5.4, work(1, 'Opening Contacts')],
  [6.9, work(2, 'Pressing “Search” in Contacts')],
  [8.3, work(3, 'Typing “Jev”')],
  [9.6, work(4, 'Opening Messages')],
  [11.0, work(5, 'Typing “On my way!”')],
  [12.4, { session: 'hands', state: 'needs_attention', bubble: 'Send “On my way!” to Jev in Messages?', confirm: 'demo' }],
  [15.6, work(6, 'Pressing Return in Messages')],
  [16.8, { session: 'hands', work: null }],
  [16.8, { session: 'hands', state: 'done', bubble: 'Done · Message sent to Jev', project: 'Messages', meta: '6 steps' }],
  [21.0, 'end'],
];

// Everything around the screen, drawn once by ffmpeg (Electron won't load a second page in one run): white above,
// the aluminium edge, the bezel with its camera, and the sides and bottom fading into white. The screen stays clear.
function overlayExpr() {
  const [w, h, top, edge, bezel] = [W * X, H * X, TOP * X, EDGE * X, BEZEL * X];
  const side = `clip(max(1-X/120,(X-${w - 120})/120),0,1)`, bottom = `clip((Y-${h - 260})/170,0,1)`;
  const cam = `lt(hypot(X-${w / 2},Y-${top + edge + 16}),6)`;
  const base = (topC, edgeC, bezelC, camC) => `if(lt(Y,${top}),${topC},if(lt(Y,${top + edge}),${edgeC},if(${cam},${camC},${bezelC})))`;
  const ch = (b) => `if(lt(Y,${top + edge + bezel}),(${b})*(1-${side})+255*${side},255)`;
  return `geq=r='${ch(base(255, 206, 6, 31))}':g='${ch(base(255, 207, 6, 38))}':b='${ch(base(255, 210, 7, 56))}':a='if(lt(Y,${top + edge + bezel}),255,255*max(${side},${bottom}))'`;
}

app.whenReady().then(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hero-'));
  fs.mkdirSync(OUT, { recursive: true });

  // 1. The screen: the middle of a MacBook screen, W points wide, with the real island.
  const win = new BrowserWindow({
    width: W * Z, height: Math.round(SCREEN * Z), show: false, frame: false, useContentSize: true,
    webPreferences: { partition: 'hero', preload: path.join(__dirname, '../readme-shots/preload.cjs'), contextIsolation: false, sandbox: false, backgroundThrottling: false },
  });
  await win.loadURL(URL);
  win.webContents.setZoomFactor(Z);
  const js = (s) => win.webContents.executeJavaScript(s);
  for (let i = 0; i < 100 && !(await js('!!window.bob')); i++) await wait(200);
  await js(`bob.setListen(false); document.body.insertAdjacentHTML('afterbegin', ${JSON.stringify(desktop('Messages', W) + '<style>#tiles[hidden] { display: none; }</style>')});`);   // ponytail: index.html's #tiles { display: flex } beats [hidden], so the tiles never hide; remove once the app fixes it
  await wait(3000);   // his model loads and settles
  // The story has no tiles of its own: drop live ones (the song you're playing, your meetings) and keep new ones out.
  await js(`{ const c = bob.presence.cards; c.clear(); c.set = () => c; bob.presence.render(); }`);

  // Every frame Chromium paints, with when it came; resampled to FPS below.
  const frames = [];
  let t0 = 0;
  win.webContents.beginFrameSubscription(false, (image) => {
    const t = performance.now() - t0;
    const file = path.join(tmp, `f${String(frames.length).padStart(5, '0')}.png`);
    fs.writeFileSync(file, image.toPNG());
    frames.push({ t, file });
  });
  t0 = performance.now();
  for (const [at, ev] of STORY) {
    const left = at * 1000 - (performance.now() - t0);
    if (left > 0) await wait(left);
    if (ev === 'end') break;
    if (ev === 'hover') await js(`document.getElementById('island').dispatchEvent(new PointerEvent('pointerenter'))`);
    else if (ev === 'leave') await js(`document.getElementById('island').dispatchEvent(new PointerEvent('pointerleave'))`);
    else await js(`bob.handle(${JSON.stringify(ev)})`);
  }
  win.webContents.endFrameSubscription();
  const end = performance.now() - t0;
  win.destroy();
  console.log(`${frames.length} painted frames over ${(end / 1000).toFixed(1)} s`);

  // 2. The overlay.
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=black:s=${W * X}x${H * X},format=rgba,${overlayExpr()}`, '-frames:v', '1', path.join(tmp, 'overlay.png')], { stdio: 'inherit' });

  // 3. Resample to a steady FPS (each output frame shows the latest painted one), then encode.
  const list = [];
  for (let i = 0, k = 0; i < Math.floor((end / 1000) * FPS); i++) {
    while (k + 1 < frames.length && frames[k + 1].t <= (i * 1000) / FPS) k++;
    list.push(`file '${frames[k].file}'\nduration ${1 / FPS}`);
  }
  fs.writeFileSync(path.join(tmp, 'list.txt'), list.join('\n') + `\nfile '${frames.at(-1).file}'\n`);
  const sw = W * X, sh = SCREEN * X;
  const graph = `color=white:s=${W * X}x${H * X}[bg];[0:v]scale=${sw}:${Math.round(sh)}[sc];[bg][sc]overlay=0:${Math.round((TOP + BEZEL + EDGE) * X)}:shortest=1[s];[s][1:v]overlay=0:0,format=yuv420p`   // not pad: it put the screen at half the y asked;
  const enc = (args, file) => {
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'list.txt'), '-i', path.join(tmp, 'overlay.png'),
      '-filter_complex', graph, '-r', String(FPS), ...args, path.join(OUT, file)], { stdio: 'inherit' });
    if (r.status) throw new Error(`ffmpeg failed for ${file}`);
    console.log(`site/media/${file}`, `${Math.round(fs.statSync(path.join(OUT, file)).size / 1024)} KB`);
  };
  enc(['-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-movflags', '+faststart', '-an'], 'hero.mp4');
  enc(['-c:v', 'libvpx-vp9', '-crf', '36', '-b:v', '0', '-row-mt', '1', '-an'], 'hero.webm');
  // The poster: the done frame, shown before the video plays.
  const still = path.join(tmp, 'poster.png');
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-sseof', '-1.5', '-i', path.join(OUT, 'hero.mp4'), '-frames:v', '1', still]);
  spawnSync('cwebp', ['-quiet', '-q', '85', still, '-o', path.join(OUT, 'hero-poster.webp')]);
  fs.rmSync(tmp, { recursive: true });
}).catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => app.quit());
