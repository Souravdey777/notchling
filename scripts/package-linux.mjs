// Builds the Linux app on Linux: dist/Bob-the-Notchling-<version>.AppImage and a .deb for Ubuntu (x64).
// In-app updates, as on Windows: both check the GitHub releases of package.json's "bob.updateRepo" every 4 hours and
// download a newer one in the background. The AppImage replaces itself; the .deb installs through dpkg (Ubuntu asks for
// your password). Upload dist/latest-linux.yml with the .AppImage and .deb to the v<version> release (scripts/release.mjs).
// `npm run package:linux`, on an Ubuntu machine (sh scripts/linux-setup.sh first). Like package-win.mjs: the voice and
// speech models ship inside, so users download nothing. The hands helper is Python, run by the system's python3 (the
// .deb depends on it and on the portal and AT-SPI pieces; the AppImage's users run scripts/linux-setup.sh once).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

if (process.platform !== 'linux') { console.error('Run this on Linux (Ubuntu): it builds the Linux app.'); process.exit(1); }
const root = path.resolve(import.meta.dirname, '..');
process.chdir(root);
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const { version } = pkg;
const [owner, repo] = String(process.env.BOB_UPDATE_REPO ?? pkg.bob?.updateRepo ?? 'Souravdey777/notchling').split('/');
const npx = (args) => execFileSync('npx', args, { stdio: 'inherit' });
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

// 2. The app folder: as on Windows, without the Mac and Windows helpers and the other platforms' onnxruntime.
npx(['--yes', '@electron/packager', '.', 'bob-the-notchling', '--platform=linux', '--arch=x64', '--out=dist', '--overwrite',
  '--no-prune', '--no-asar', '--executable-name=bob-the-notchling',
  '--ignore=^/(dist|test|docs|site|videos|\\.git|\\.claude|rig-work)($|/)', '--ignore=\\.(log|map)$',
  '--ignore=^/(README\\.md|tsconfig\\.json|package-lock\\.json|\\.gitignore|assets/concept|scripts/(readme-shots|site-video|package\\.sh|icons\\.swift|Info\\.extra\\.plist))($|/)',
  '--ignore=^/node_modules/(\\.vitest-cache|electron|@electron-internal|typescript|@typescript|vitest|@vitest|@types|onnxruntime-web)($|/)',
  '--ignore=^/node_modules/onnxruntime-node/bin/napi-v[0-9]+/(win32|darwin)($|/)',
  '--ignore=^/node_modules/@huggingface/transformers/dist/(ort-wasm.*|transformers(\\.min)?\\.js|transformers\\.web.*)$',
  '--ignore=^/node_modules/@huggingface/transformers/\\.cache/onnx-community/whisper-(tiny|small)',
  '--ignore=^/native/(\\.build|__pycache__|hands-win\\.cs|hands\\.swift)($|/)']);

// Where the installed app looks for updates (electron-updater reads it from resources/).
fs.writeFileSync(path.join('dist', 'bob-the-notchling-linux-x64', 'resources', 'app-update.yml'),
  `provider: github\nowner: ${owner}\nrepo: ${repo}\nupdaterCacheDirName: bob-the-notchling-updater\n`);

// 3. The .deb and the AppImage, from that folder. The .deb pulls in what the hands helper needs.
const deps = ['python3', 'python3-gi', 'gir1.2-atspi-2.0', 'gir1.2-gstreamer-1.0', 'gir1.2-gdkpixbuf-2.0', 'gstreamer1.0-pipewire',
  'gstreamer1.0-plugins-base', 'wl-clipboard', 'tesseract-ocr', 'curl', 'libglib2.0-bin', 'xdg-desktop-portal-gnome'];
npx(['--yes', 'electron-builder@26', '--linux', 'deb', 'AppImage', '--x64', '--prepackaged', path.join('dist', 'bob-the-notchling-linux-x64'),
  '-c.appId=io.github.notchling.Bob', '-c.productName=Bob the Notchling', '-c.executableName=bob-the-notchling', '-c.directories.output=dist',
  '-c.linux.icon=assets/icon/bob.png', '-c.linux.category=Utility', '-c.linux.maintainer=Notchling <noreply@notchling.invalid>',
  ...deps.map((d, i) => `-c.deb.depends[${i}]=${d}`),
  `-c.deb.artifactName=Bob-the-Notchling-${version}-amd64.deb`, `-c.appImage.artifactName=Bob-the-Notchling-${version}-x86_64.AppImage`,
  '-c.publish.provider=github', `-c.publish.owner=${owner}`, `-c.publish.repo=${repo}`, '--publish=never']);
console.log(`Built: dist/Bob-the-Notchling-${version}-amd64.deb and dist/Bob-the-Notchling-${version}-x86_64.AppImage`);
