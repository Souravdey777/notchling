// One command from your work to a pull request on upstream: `npm run pr` (or tell Bob to run it in a terminal).
// What CONTRIBUTING.md asks, in order: tests and typecheck pass, a commit with a real message, a branch on your fork,
// then a pull request to Souravdey777/notchling's main that says what changed, why and how it was checked.
//
// The words come from .pr/ (not committed): commit.txt (the commit message), title.txt and body.md (the pull
// request). Write them, or have Claude Code write them, before running this. Run again later with new words: it
// commits, pushes to the same branch, and the open pull request updates itself.
//
// Once, by you: install the GitHub CLI (winget install GitHub.cli) and sign in (gh auth login). Signing in is yours to
// do, never Bob's. `npm run pr -- --check` shows what it would do without changing anything.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const UPSTREAM = 'Souravdey777/notchling';
const root = path.resolve(import.meta.dirname, '..');
process.chdir(root);
const check = process.argv.includes('--check');
const WIN = process.platform === 'win32';
// npm is npm.cmd on Windows: run it through cmd.exe (shell: true with arguments is deprecated, DEP0190).
const via = (cmd, args) => (WIN && cmd === 'npm' ? ['cmd.exe', ['/d', '/s', '/c', 'npm', ...args]] : [cmd, args]);
const sh = (cmd, args, opts = {}) => execFileSync(...via(cmd, args), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim();
const run = (cmd, args) => { console.log(`> ${cmd} ${args.join(' ')}`); if (!check) execFileSync(...via(cmd, args), { stdio: 'inherit' }); };
const stop = (why) => { console.error(`\nStopped: ${why}`); process.exit(1); };
const words = (f) => { const p = path.join('.pr', f); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').trim() : ''; };

// 1. Signed in to GitHub (gh), and git pushing with that sign-in.
try { sh('gh', ['--version']); } catch { stop('the GitHub CLI is missing. Install it once: winget install GitHub.cli'); }
let me;
try { me = sh('gh', ['api', 'user', '-q', '.login']); } catch { stop('not signed in to GitHub. Run "gh auth login" once yourself (choose GitHub.com, HTTPS, log in with a web browser), then run this again.'); }
if (!check) sh('gh', ['auth', 'setup-git']);
const branch = process.env.BOB_PR_BRANCH ?? `${me}/windows-linux`;
console.log(`GitHub: ${me} · branch ${branch} on ${me}/notchling · pull request to ${UPSTREAM}:main`);

// 2. CONTRIBUTING.md: tests and typecheck first.
run('npm', ['test']);
run('npm', ['run', 'typecheck']);

// 3. Your changes as one commit, with the message in .pr/commit.txt.
const dirty = sh('git', ['status', '--porcelain']);
if (dirty) {
  const message = words('commit.txt');
  if (!message) stop('there are changes to commit but no .pr/commit.txt with the commit message.');
  run('git', ['add', '-A']);
  if (!check) { const staged = sh('git', ['diff', '--cached', '--name-only']); console.log(`committing:\n  ${staged.split('\n').join('\n  ')}`); }
  run('git', ['commit', '-F', path.join('.pr', 'commit.txt')]);
} else console.log('nothing new to commit');

// 4. Your fork, as the remote "fork" (upstream stays "origin": you can't push there).
let remotes = sh('git', ['remote']).split('\n');
if (!remotes.includes('fork')) {
  let exists = true;
  try { sh('gh', ['repo', 'view', `${me}/notchling`, '--json', 'name']); } catch { exists = false; }
  if (!exists) run('gh', ['repo', 'fork', UPSTREAM, '--clone=false']);
  run('git', ['remote', 'add', 'fork', `https://github.com/${me}/notchling.git`]);
}

// 5. Up to your fork, on your branch.
run('git', ['push', '-u', 'fork', `HEAD:refs/heads/${branch}`]);

// 6. The pull request: opened once, then every push updates it.
let url = '';
try { url = sh('gh', ['pr', 'list', '--repo', UPSTREAM, '--head', branch, '--state', 'open', '--json', 'url', '-q', '.[0].url']); } catch { /* none */ }
if (url) console.log(`\nThe pull request already exists and now has your latest commit: ${url}`);
else {
  const title = words('title.txt'), body = path.join('.pr', 'body.md');
  if (!title || !fs.existsSync(body)) stop('no .pr/title.txt or .pr/body.md for the pull request.');
  run('gh', ['pr', 'create', '--repo', UPSTREAM, '--base', 'main', '--head', `${me}:${branch}`, '--title', title, '--body-file', body]);
  if (!check) url = sh('gh', ['pr', 'list', '--repo', UPSTREAM, '--head', branch, '--state', 'open', '--json', 'url', '-q', '.[0].url']);
  console.log(`\nPull request: ${url}`);
}

// 7. The words are used: put away, so the next run can't reuse an old message by mistake.
if (!check && fs.existsSync('.pr')) {
  const sent = path.join('.pr', 'sent', new Date().toISOString().replace(/[:.]/g, '-'));
  fs.mkdirSync(sent, { recursive: true });
  for (const f of ['commit.txt', 'title.txt', 'body.md']) if (fs.existsSync(path.join('.pr', f))) fs.renameSync(path.join('.pr', f), path.join(sent, f));
}
