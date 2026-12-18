#!/usr/bin/env node
// npx bob install|uninstall [--project]   Hooks Bob into Claude Code settings (user-level by default).
// npx bob status                         Are the hooks installed (user and project), is Bob's server answering?
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addHooks, hasHooks, removeHooks, type Settings } from './hooks.ts';

const [cmd, ...flags] = process.argv.slice(2);
const port = process.env.BOB_PORT ?? 4848;
if (cmd === 'status') {
  for (const f of [path.join(os.homedir(), '.claude', 'settings.json'), path.join(process.cwd(), '.claude', 'settings.json')]) {
    let state = 'no settings file';
    if (fs.existsSync(f)) {
      try {
        const text = fs.readFileSync(f, 'utf8');
        state = hasHooks(text.trim() ? JSON.parse(text) : {}) ? 'hooks installed' : 'no Bob hooks';
      } catch { state = "isn't valid JSON"; }
    }
    console.log(`${f}: ${state}`);
  }
  const url = `http://127.0.0.1:${port}/`;
  const up = await fetch(url, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false);
  console.log(`server: ${up ? 'running' : 'not answering'} at ${url}`);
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
