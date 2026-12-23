// The risk check: every action his hands take passes through here before it runs, so asking first never
// depends on the model remembering to. Rules first (instant, no model); a quick yes/no from Haiku only for
// the one case rules can't judge: pressing Return, which sends a chat message but only confirms a search.
// ponytail: an unnamed button clicked by pixel passes; naming it needs the screenshot, i.e. a vision call.
import type Anthropic from '@anthropic-ai/sdk';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { complete, models, provider } from './llm.ts';

/** What an action lands on: from the element list, a hit test at a click, or the focused element. */
export interface Target { role?: string; subrole?: string; name?: string; value?: string }
export type Verdict = { allow: true } | { ask: string } | { refuse: string } | { decide: string };

const RISKY = new RegExp('\\b(' + [
  'send', 'post', 'publish', 'tweet', 'reply', 'forward', 'delete', 'remove', 'erase', 'trash', 'discard', 'empty',
  'pay', 'buy', 'purchase', 'order', 'checkout', 'check out', 'donate', 'subscribe', 'unsubscribe', 'transfer',
  'withdraw', 'submit', 'sign in', 'sign up', 'log ?in', 'accept', 'agree', 'allow', 'approve', 'grant', 'install',
  'uninstall', 'share', 'invite', 'book', 'reserve', 'merge', 'deploy', 'overwrite', 'replace', 'reset', 'revoke',
].join('|') + ')\\b', 'i');
const SECRET = /pass(word|code|phrase)|\bpin\b|cvv|cvc|card ?number|security code|one[- ]time|\botp\b|2fa|verification code|api key|secret/i;
const DANGER_KEYS: Record<string, string> = {
  'cmd+q': 'quits the app', 'cmd+delete': 'moves it to the Trash', 'cmd+shift+delete': 'empties the Trash',
  'cmd+alt+delete': 'deletes it right away',
};

/** "super+BackSpace" → "cmd+delete": one spelling per key, modifiers in a fixed order. */
export function normKey(combo: string): string {
  const alias: Record<string, string> = {
    super: 'cmd', command: 'cmd', meta: 'cmd', win: 'cmd', control: 'ctrl', option: 'alt',
    backspace: 'delete', forwarddelete: 'delete', kpenter: 'return', enter: 'return',   // underscores are gone by lookup: KP_Enter → kpenter
  };
  const order = ['cmd', 'ctrl', 'alt', 'shift'];
  const parts = combo.toLowerCase().replace(/_/g, '').split('+').map((p) => alias[p] ?? p);
  const mods = order.filter((m) => parts.includes(m));
  return [...mods, ...parts.filter((p) => !order.includes(p))].join('+');
}

const what = (t?: Target) => (t?.name ? `"${t.name}"` : 'that');
const secret = (t?: Target) => t?.subrole === 'AXSecureTextField' || SECRET.test(t?.name ?? '');
// Return in a search or address field only finds things: no need for the 1–2 s quick check.
const search = (t?: Target) => t?.subrole === 'AXSearchField' || /^(search|find|filter|address|url)\b|\bsearch\b/i.test(t?.name ?? '');

// ---- what `open` opens ----

const FOLDERS = /^(desktop|documents|downloads|applications|pictures|music|movies)$/i;
/** The path with every link and `..` followed, as macOS would; one that doesn't exist is only tidied. */
const real = (p: string) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };

/** What `open` was asked for: a web or mail link, a path, or an app by name. The check and hands.ts both
 *  read it here, so they can't disagree about what a target means. */
export function openTarget(target: string): { url: string } | { path: string } | { app: string } {
  const t = target.trim().replace(/^["']|["']$/g, '');
  if (/^(https?|mailto):/i.test(t)) return { url: t };
  if (/^www\./i.test(t)) return { url: `https://${t}` };
  if (/^file:/i.test(t)) try { return { path: real(fileURLToPath(t)) }; } catch { return { path: t }; }   // on another computer
  if (FOLDERS.test(t)) return { path: real(path.join(os.homedir(), t[0].toUpperCase() + t.slice(1).toLowerCase())) };
  if (t === '~' || t.includes('/')) return { path: real(t.replace(/^~(?=\/|$)/, os.homedir())) };
  return { app: t };
}

// Opening one of these runs it, installs it, or changes settings. A .terminal file can carry a command.
const RUNS = new Set(['.app', '.command', '.tool', '.sh', '.bash', '.zsh', '.csh', '.ksh', '.fish', '.terminal', '.pkg', '.mpkg', '.dmg', '.jar',
  '.py', '.pyw', '.workflow', '.action', '.prefpane', '.saver', '.mobileconfig', '.inetloc', '.fileloc']);

/** Why opening this path needs your yes, or nothing for an ordinary file, folder or installed app. */
function openRisk(p: string): string | undefined {
  const inside = (dirs: string[]) => dirs.some((d) => `${p}/`.toLowerCase().startsWith(`${real(d)}/`.toLowerCase()));
  const home = (...names: string[]) => names.map((n) => path.join(os.homedir(), n));
  const ext = path.extname(p).toLowerCase();
  if (ext === '.app' && inside(['/Applications', '/System', ...home('Applications')])) return;   // same as opening it by name
  // A program with no extension (or a version, like tool-1.2) runs in Terminal. Others can be marked executable
  // and still be documents: everything on a USB stick is.
  const program = () => { try { const s = fs.statSync(p); return s.isFile() && (s.mode & 0o111) !== 0; } catch { return false; } };
  if (RUNS.has(ext) || (/^(\.\d.*)?$/.test(ext) && program())) return 'It can run or install something.';
  if (p === real(os.homedir()) || inside(['/Applications', '/System/Applications',
    ...home('Desktop', 'Documents', 'Downloads', 'Applications', 'Pictures', 'Music', 'Movies', 'Public', 'Library/Mobile Documents/com~apple~CloudDocs')])) return;
  return "It's outside your usual folders.";
}

/** The instant part: allow, ask you, refuse, or hand a description to decide(). */
export function check(name: string, input: Record<string, any>, target?: Target): Verdict {
  switch (name) {
    case 'type':
    case 'type_into':
      if (secret(target)) return { refuse: 'That looks like a password or code field, so you need to type that yourself.' };
      if (/[\r\n]/.test(input.text ?? '')) return { decide: `type ${JSON.stringify(input.text)} (which presses Return) into ${what(target)}` };
      return { allow: true };
    case 'key':
    case 'hold_key': {
      const k = normKey(String(input.text ?? ''));
      if (DANGER_KEYS[k]) return { ask: `Press ${input.text}? It ${DANGER_KEYS[k]}.` };
      if (/(^|\+)return$/.test(k) && k !== 'shift+return' && !(k === 'return' && search(target))) {
        return { decide: `press ${input.text} in ${what(target)}` };
      }
      return { allow: true };
    }
    case 'left_click':
    case 'double_click':
    case 'triple_click':
    case 'press_element':
      if (target?.name && RISKY.test(target.name)) return { ask: `Click ${what(target)}?` };
      return { allow: true };
    case 'open': {
      const t = openTarget(String(input.target ?? ''));
      const why = 'path' in t && openRisk(t.path);
      if (!why) return { allow: true };
      const home = `${real(os.homedir())}/`;
      return { ask: `Open ${t.path.startsWith(home) ? `~/${t.path.slice(home.length)}` : t.path}? ${why}` };
    }
    default:   // looking, scrolling, moving, waiting, right-click menus
      return { allow: true };
  }
}

const DECIDE_SYSTEM = `You check one action an assistant is about to take on the user's Mac, before it happens.
consequential: true when it would send, post, submit, delete, buy, pay, book, accept terms or change settings, i.e. something hard to undo or that other people would see. Searching, filtering, navigating, opening, or confirming a field that only finds things is not.
question: when consequential, one short line asking the user to allow it, such as "Send the message to Ana?"; otherwise "".`;

/** The quick yes/no: text only (no screenshot), small and fast. Any failure counts as "ask". */
export async function decide(client: () => Anthropic, action: string, context: string, signal: AbortSignal):
  Promise<{ consequential: boolean; question: string }> {
  const fallback = { consequential: true, question: `Go ahead and ${action}?` };
  try {
    if (provider() !== 'claude') {   // Gemini or the local model: a JSON object, checked here
      const r = await complete({ system: `${DECIDE_SYSTEM}\nReply with only a JSON object: {"consequential": true|false, "question": "..."}`,
        messages: [{ role: 'user', content: `Action: ${action}\n\n${context}` }], json: true, maxTokens: 300, signal });
      const out = JSON.parse(r.text.replace(/^```(?:json)?|```$/g, '').trim());
      if (out.consequential === false) return { consequential: false, question: '' };
      return { consequential: true, question: typeof out.question === 'string' && out.question ? out.question : fallback.question };
    }
    const r = await client().messages.create({
      model: models().fast, max_tokens: 200, system: DECIDE_SYSTEM,
      output_config: {
        effort: 'low',
        format: {
          type: 'json_schema',
          schema: {
            type: 'object', additionalProperties: false, required: ['consequential', 'question'],
            properties: { consequential: { type: 'boolean' }, question: { type: 'string' } },
          },
        },
      },
      messages: [{ role: 'user', content: `Action: ${action}\n\n${context}` }],
    }, { signal });
    const text = r.content.find((b) => b.type === 'text');
    const out = JSON.parse(text?.type === 'text' ? text.text : '');
    return out.consequential ? { consequential: true, question: out.question || fallback.question } : out;
  } catch (e) {
    if (signal.aborted) throw e;
    return fallback;
  }
}
