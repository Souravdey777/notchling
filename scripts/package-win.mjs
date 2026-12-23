// Builds the Windows app and its installer: dist/Bob-the-Notchling-<version>-Setup.exe, a one-click install into
// your user folder (no administrator needed), with a Start Menu entry. `npm run package:win`.
// In-app updates: the installed Bob checks the GitHub releases of package.json's "bob.updateRepo" (BOB_UPDATE_REPO
// overrides) every 4 hours, downloads a newer installer in the background and installs it when you restart him. For
// that, upload dist/latest.yml, the Setup.exe and its .blockmap to a release tagged v<version> (scripts/release.mjs).
// Like scripts/package.sh for the Mac: the voice and speech models ship inside, so users download nothing, and the
// hands helper ships built. Unsigned: SmartScreen says "Windows protected your PC" the first time (More info > Run anyway).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
process.chdir(root);
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const { version } = pkg;
const [owner, repo] = String(process.env.BOB_UPDATE_REPO ?? pkg.bob?.updateRepo ?? 'Souravdey777/notchling').split('/');
// npx through Node itself, no shell: cmd.exe would eat the | and ^ in the --ignore patterns.
const NPX = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js');
const npx = (args) => execFileSync(process.execPath, [NPX, ...args], { stdio: 'inherit' });
const cache = 'node_modules/@huggingface/transformers/.cache/onnx-community';

// 1. Bob's voice (Kokoro) and his ears (Whisper), fetched once into node_modules.
if (!fs.existsSync(`${cache}/Kokoro-82M-v1.0-ONNX/onnx/model_quantized.onnx`)) {
  console.log('fetching his voice…');
  execFileSync(process.execPath, ['-e', "import('./server/kokoro.ts').then(async (k) => { k.startKokoro(); while (!k.kokoroReady()) await new Promise((r) => setTimeout(r, 500)); process.exit(0) })"], { stdio: 'inherit' });
}
console.log('fetching his speech model…');
execFileSync(process.execPath, ['-e', "import('./server/whisper.ts').then(async (w) => { await w.startWhisper(); process.exit(0) })"], { stdio: 'inherit' });

// 1b. The turn model (server/turn.ts: has the speaker finished?), shipped in models/ so nothing downloads on first use.
const turnModel = path.join('models', 'smart-turn-v3.2-cpu.onnx');
if (!fs.existsSync(turnModel)) {
  console.log('fetching the turn model…');
  const res = await fetch('https://huggingface.co/pipecat-ai/smart-turn-v3/resolve/main/smart-turn-v3.2-cpu.onnx');
  if (!res.ok) throw new Error(`turn model: HTTP ${res.status}`);
  fs.mkdirSync('models', { recursive: true });
  fs.writeFileSync(turnModel, Buffer.from(await res.arrayBuffer()));
}

// 2. The hands helper, built now (the installed app could build it too, but why make users wait). Into dist/, not
// native/.build/: a Bob running from this folder may hold that one open.
const netfx = path.join(process.env.WINDIR ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319');
fs.mkdirSync('dist', { recursive: true });
execFileSync(path.join(netfx, 'csc.exe'), ['-nologo', '-optimize', '-target:winexe', '-out:dist\\bob-hands.exe',
  ...['WPF\\UIAutomationClient.dll', 'WPF\\UIAutomationTypes.dll', 'WPF\\WindowsBase.dll'].map((d) => `-r:${path.join(netfx, d)}`),
  '-r:System.Drawing.dll', '-r:System.Windows.Forms.dll', '-r:System.Web.Extensions.dll', '-r:System.Core.dll', 'native\\hands-win.cs'], { stdio: 'inherit' });

// 3. His face as a Windows icon: a 256 px PNG inside an .ico (Windows Vista and later read those).
const ico = path.join('dist', 'bob.ico');
execFileSync('powershell.exe', ['-NoProfile', '-Command', `
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile('${path.resolve('assets/icon/bob.png')}')
$bmp = New-Object System.Drawing.Bitmap 256, 256
$g = [System.Drawing.Graphics]::FromImage($bmp); $g.InterpolationMode = 'HighQualityBicubic'; $g.DrawImage($src, 0, 0, 256, 256); $g.Dispose()
$ms = New-Object System.IO.MemoryStream; $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $png = $ms.ToArray()
$out = New-Object System.IO.MemoryStream; $w = New-Object System.IO.BinaryWriter $out
$w.Write([UInt16]0); $w.Write([UInt16]1); $w.Write([UInt16]1)
$w.Write([Byte]0); $w.Write([Byte]0); $w.Write([Byte]0); $w.Write([Byte]0); $w.Write([UInt16]1); $w.Write([UInt16]32)
$w.Write([UInt32]$png.Length); $w.Write([UInt32]22); $w.Write($png); $w.Flush()
[IO.File]::WriteAllBytes('${path.resolve(ico)}', $out.ToArray())`], { stdio: 'inherit' });

// 4. The app folder: Electron's Node runs server/*.ts and Vite serves web/ at runtime, so vite stays; dev tools,
// docs, the site, the Mac and Linux binaries and web-only builds of onnxruntime don't.
npx(['--yes', '@electron/packager', '.', 'Bob the Notchling', '--platform=win32', '--arch=x64', '--out=dist', '--overwrite',
  `--icon=${ico}`, '--no-prune', '--no-asar', '--win32metadata.CompanyName=Notchling', '--win32metadata.FileDescription=Bob the Notchling',
  '--ignore=^/(dist|test|docs|site|videos|\\.git|\\.claude|rig-work)($|/)', '--ignore=\\.(log|map)$',
  '--ignore=^/(README\\.md|tsconfig\\.json|package-lock\\.json|\\.gitignore|assets/(concept|icon)|scripts/(readme-shots|site-video|package\\.sh|icons\\.swift|Info\\.extra\\.plist))($|/)',
  '--ignore=^/node_modules/(\\.vitest-cache|electron|@electron-internal|typescript|@typescript|vitest|@vitest|@types|onnxruntime-web)($|/)',
  '--ignore=^/node_modules/onnxruntime-node/bin/napi-v[0-9]+/(linux|darwin)($|/)',
  '--ignore=^/node_modules/@huggingface/transformers/dist/(ort-wasm.*|transformers(\\.min)?\\.js|transformers\\.web.*)$',
  '--ignore=^/node_modules/@huggingface/transformers/\\.cache/onnx-community/whisper-(tiny|small)', // only the model config.json picks
  '--ignore=^/native/(\\.build|__pycache__|hands-linux\\.py|hands\\.swift)($|/)', '--ignore=^/overlay\\.html$']);
const app = path.join('dist', 'Bob the Notchling-win32-x64', 'resources', 'app');
fs.mkdirSync(path.join(app, 'native', '.build'), { recursive: true });
fs.copyFileSync(path.join('dist', 'bob-hands.exe'), path.join(app, 'native', '.build', 'bob-hands.exe'));
// Newer than its source, so the installed app never tries to rebuild it.
const later = new Date(Date.now() + 60_000);
fs.utimesSync(path.join(app, 'native', '.build', 'bob-hands.exe'), later, later);
// Where the installed app looks for updates (electron-updater reads it from resources/).
fs.writeFileSync(path.join('dist', 'Bob the Notchling-win32-x64', 'resources', 'app-update.yml'),
  `provider: github\nowner: ${owner}\nrepo: ${repo}\nupdaterCacheDirName: bob-the-notchling-updater\n`);

// 5. The installer, from that folder.
npx(['--yes', 'electron-builder@26', '--win', 'nsis', '--x64', '--prepackaged', path.join('dist', 'Bob the Notchling-win32-x64'),
  '-c.appId=com.notchling.bob', '-c.productName=Bob the Notchling', '-c.directories.output=dist', `-c.win.icon=${ico}`,
  '-c.nsis.oneClick=true', '-c.nsis.perMachine=false', '-c.nsis.runAfterFinish=true', `-c.nsis.artifactName=Bob-the-Notchling-${version}-Setup.exe`,
  // The update feed: with this, electron-builder writes dist/latest.yml (and the .blockmap for small downloads).
  '-c.publish.provider=github', `-c.publish.owner=${owner}`, `-c.publish.repo=${repo}`, '--publish=never']);
console.log(`Installer: dist/Bob-the-Notchling-${version}-Setup.exe`);
console.log(`For in-app updates, put it on a v${version} release of ${owner}/${repo}: node scripts/release.mjs`);
