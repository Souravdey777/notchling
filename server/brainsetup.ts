// The first-run question after the names: how should he think? "subscription" uses the plans you're signed in to
// through their CLIs (Claude Code, then Codex for ChatGPT, then Gemini CLI: no API key, nothing more to pay), "API key"
// takes a pasted key. Either way, when one plan's limit runs out the next one you have takes over (llm.ts).
// A key is saved in ~/.bob/.env on this computer only; it never reaches a model, here or pasted into the chat later.
import fs from 'node:fs';
import path from 'node:path';
import { INSTALL, installed, type Cli } from './cli.ts';
import { LABEL, recheck, setProvider, type Provider } from './llm.ts';
import { HOME as BOB_HOME, loadEnv } from './env.ts';

const HOME = () => process.env.BOB_HOME ?? BOB_HOME;   // read late: the tests point BOB_HOME at a temp folder
const SUBSCRIPTIONS: Cli[] = ['claude-code', 'codex', 'gemini-cli'];

type Stage = 'mode' | 'key' | undefined;
let stage: Stage;
export const brainStage = () => stage;

const list = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
/** The plans signed in on this computer, best first. (Installed, really: a missing sign-in shows on first use.) */
const subscriptions = (has: (c: Cli) => boolean = installed) => SUBSCRIPTIONS.filter((c) => { try { return has(c); } catch { return false; } });

export function startBrainSetup(has?: (c: Cli) => boolean): string {
  stage = 'mode';
  const subs = subscriptions(has);
  return 'How should I think? Say "subscription" to use ' +
    (subs.length ? `your ${list(subs.map((c) => LABEL[c]))} plan${subs.length > 1 ? 's' : ''} (found on this PC)` : 'your Claude, ChatGPT or Google plan') +
    ', no API key needed. Or say "API key" to paste one.';
}

/** A Claude or Gemini API key in what was typed. */
export function keyIn(text: string): { env: 'ANTHROPIC_API_KEY' | 'GEMINI_API_KEY'; value: string; provider: Provider } | undefined {
  const claude = /\b(sk-ant-[A-Za-z0-9_-]{20,})/.exec(text);
  if (claude) return { env: 'ANTHROPIC_API_KEY', value: claude[1], provider: 'claude' };
  const gemini = /\b(AIza[0-9A-Za-z_-]{30,})/.exec(text);
  if (gemini) return { env: 'GEMINI_API_KEY', value: gemini[1], provider: 'gemini' };
  return undefined;
}

/** Into ~/.bob/.env (replacing that key's line, keeping the rest) and this process, so it works without a restart. */
export function saveKey(k: NonNullable<ReturnType<typeof keyIn>>) {
  const file = path.join(HOME(), '.env');
  let lines: string[] = [];
  try { lines = fs.readFileSync(file, 'utf8').split(/\r?\n/); } catch { /* new file */ }
  lines = lines.filter((l) => !new RegExp(`^\\s*#?\\s*${k.env}\\s*=`).test(l) && l !== '');
  lines.push(`${k.env}=${k.value}`);
  fs.mkdirSync(HOME(), { recursive: true });
  fs.writeFileSync(file, lines.join('\n') + '\n', { mode: 0o600 });
  loadEnv();
  process.env[k.env] = k.value;   // now, even if the file kept its timestamp or the shell set an older key
  recheck();
}

/** The answer to his question -> what he says next. */
export function answerBrain(text: string, has?: (c: Cli) => boolean): string {
  const t = text.trim().toLowerCase();
  if (/^(?:skip|later|not now|no thanks|never ?mind|cancel)\W*$/.test(t)) {
    stage = undefined;
    return 'Okay. You can choose any time from my brain menu in the tray.';
  }
  const key = keyIn(text);
  if (stage === 'key' || key) {
    if (!key) return "That doesn't look like a Claude key (sk-ant-…) or a Gemini key (AIza…). Paste it again, or say skip.";
    saveKey(key);
    setProvider(key.provider);
    stage = undefined;
    return `Saved on this computer only. I'm thinking with ${LABEL[key.provider]} now.`;
  }
  const subscription = /\bno (?:api )?key|without/.test(t);
  if (!subscription && /\b(?:api|key)\b|^2\b|second/.test(t)) {
    stage = 'key';
    return 'Paste your API key here. A Claude key starts with sk-ant-, a Gemini key with AIza. It stays in ~/.bob/.env on this computer, and I never send it to a model.';
  }
  if (subscription || /sub|plan|account|claude code|codex|chatgpt|gemini|google|^1\b|first/.test(t)) {
    const subs = subscriptions(has);
    stage = undefined;
    if (!subs.length) return `I couldn't find Claude Code, Codex or Gemini CLI on this computer. To use your Claude plan, ${INSTALL['claude-code']}. Then choose again from my brain menu.`;
    setProvider(subs[0]);
    const backups = subs.slice(1).map((c) => LABEL[c]);
    return `Done: I'll think with your ${LABEL[subs[0]]} plan` +
      (backups.length ? `, and switch to ${list(backups)} by myself if its limit runs out.` : '. For a backup when its limit runs out, sign in to Codex (ChatGPT) or Gemini CLI.');
  }
  return 'Say "subscription" to use your plan, or "API key" to paste a key.';
}
