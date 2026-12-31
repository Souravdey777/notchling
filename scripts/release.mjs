// Puts the installers you built on GitHub, where the installed Bobs look for updates: a release tagged v<version> on
// package.json's "bob.updateRepo" (BOB_UPDATE_REPO overrides), with the update manifests electron-builder wrote.
// `node scripts/release.mjs` after `npm run package:win` (Windows) and/or `npm run package:linux` (Linux); run it on
// each machine, it adds that machine's files to the same release. Needs the GitHub CLI, signed in (gh auth login).
// Bob updates from the release marked "latest", so a draft or pre-release reaches nobody until you publish it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const repo = process.env.BOB_UPDATE_REPO ?? pkg.bob?.updateRepo ?? 'Souravdey777/notchling';
const tag = `v${pkg.version}`;
const dist = path.join(root, 'dist');
const wanted = [
  'latest.yml', `Bob-the-Notchling-${pkg.version}-Setup.exe`, `Bob-the-Notchling-${pkg.version}-Setup.exe.blockmap`,
  'latest-linux.yml', `Bob-the-Notchling-${pkg.version}-x86_64.AppImage`, `Bob-the-Notchling-${pkg.version}-amd64.deb`,
];
const files = wanted.map((f) => path.join(dist, f)).filter((f) => fs.existsSync(f));
if (!files.length) { console.error(`Nothing to release in dist/ for ${tag}: run npm run package:win or package:linux first.`); process.exit(1); }
// latest.yml must name this version, or the installed Bobs would be pointed at another build.
for (const m of files.filter((f) => f.endsWith('.yml'))) {
  if (!fs.readFileSync(m, 'utf8').includes(`version: ${pkg.version}`)) { console.error(`${path.basename(m)} is from another version: build again.`); process.exit(1); }
}
const gh = (args) => execFileSync('gh', args, { stdio: 'inherit' });
let exists = true;
try { execFileSync('gh', ['release', 'view', tag, '--repo', repo], { stdio: 'ignore' }); } catch { exists = false; }
if (!exists) gh(['release', 'create', tag, '--repo', repo, '--title', `Bob ${tag}`, '--notes', `Bob ${tag}`, '--draft']);
gh(['release', 'upload', tag, ...files, '--repo', repo, '--clobber']);
console.log(`Uploaded to ${repo} ${tag}${exists ? '' : ' (a draft: publish it on GitHub when every platform is up)'}:\n  ${files.map((f) => path.basename(f)).join('\n  ')}`);
