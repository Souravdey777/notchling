#!/usr/bin/env node
// npx bob install|uninstall [--project]   Hooks Bob into Claude Code settings (user-level by default).
// npx bob status                         Are the hooks installed (user and project), is Bob's server answering?
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addHooks, hasHooks, hookPorts, removeHooks, type Settings } from './hooks.ts';

const [cmd, ...flags] = process.argv.slice(2);
const port = process.env.BOB_PORT ?? 4848;
if (cmd === 'status') {
  const ports = new Set<string>();   // where the installed hooks post to
  for (const f of [path.join(os.homedir(), '.claude', 'settings.json'), path.join(process.cwd(), '.claude', 'settings.json')]) {
    let state = 'no settings file';
    if (fs.existsSync(f)) {
      try {
        const text = fs.readFileSync(f, 'utf8');
        const settings: Settings = text.trim() ? JSON.parse(text) : {};
        state = hasHooks(settings) ? 'hooks installed' : 'no Bob hooks';
        hookPorts(settings).forEach((p) => ports.add(p));
      } catch { state = "isn't valid JSON"; }
    }
    console.log(`${f}: ${state}`);
  }
  const answers = (p: string | number) => fetch(`http://127.0.0.1:${p}/`, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false);
  const usual = await answers(port);
  for (const p of ports.size ? ports : [String(port)]) {
    const up = p === String(port) ? usual : await answers(p);
    console.log(`server: ${up ? 'running' : 'not answering'} at http://127.0.0.1:${p}/`);
    if (!up && usual) console.log(`The hooks send to port ${p}, but port ${port} is the one answering. Install the hooks again to fix that.`);
  }
  process.exit(0);
}
if (cmd !== 'install' && cmd !== 'uninstall') {
  console.error('usage: npx bob install|uninstall|status [--project]');
  process.exit(1);
}
const file = flags.includes('--project')
  ? path.join(process.cwd(), '.claude', 'settings.json')
  : path.join(os.homedir(), '.claude', 'settings.json');

const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
let settings: Settings;
try {
  settings = before.trim() ? JSON.parse(before) : {};
} catch {
  console.error(`${file} isn't valid JSON; not touching it.`);
  process.exit(1);
}

const next = cmd === 'install' ? addHooks(settings, port) : removeHooks(settings);
const text = JSON.stringify(next, null, 2) + '\n';
if (text === before || (!before && cmd === 'uninstall')) {
  console.log(`${file}: nothing to change`);
  process.exit(0);
}
if (before) {
  const backup = `${file}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  fs.copyFileSync(file, backup);
  console.log(`backup: ${backup}`);
}
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, text, { mode: 0o600 });
console.log(`${cmd === 'install' ? 'installed into' : 'removed from'} ${file}`);
if (cmd === 'install') console.log(`Optional, to let Claude Code talk and ask through Bob:\n  claude mcp add --scope user --transport http bob http://127.0.0.1:${port}/mcp`);
