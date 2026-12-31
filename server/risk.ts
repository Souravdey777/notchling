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
import { winOpenRisk, winTarget } from './risk-win.ts';

const WIN = process.platform === 'win32', LINUX = process.platform === 'linux', PC = WIN || LINUX;

/** What an action lands on: from the element list, a hit test at a click, or the focused element, and whose it is. */
export interface Target { role?: string; subrole?: string; name?: string; value?: string; app?: string; appId?: string; label?: string }   // label: the control's own title, never its contents
/** `covers`: whether your yes to his own question ("Send this to Ana?") already answers this one. Without it, always ask. */
export type Verdict = { allow: true } | { ask: string; covers?: (said: string) => boolean } | { refuse: string } | { decide: string };

const RISKY = new RegExp('\\b(' + [
  'send', 'post', 'publish', 'tweet', 'reply', 'forward', 'delete', 'remove', 'erase', 'trash', 'discard', 'empty',
  'pay', 'buy', 'purchase', 'order', 'checkout', 'check out', 'donate', 'subscribe', 'unsubscribe', 'transfer',
  'withdraw', 'submit', 'sign in', 'sign up', 'log ?in', 'accept', 'agree', 'allow', 'approve', 'grant', 'install',
  'uninstall', 'share', 'invite', 'book', 'reserve', 'merge', 'deploy', 'overwrite', 'replace', 'reset', 'revoke',
].join('|') + ')\\b', 'i');
const SECRET = /pass(word|code|phrase)|\bpin\b|cvv|cvc|card ?number|security code|one[- ]time|\botp\b|2fa|verification code|api key|secret/i;
const words = (s: string) => [...s.matchAll(new RegExp(RISKY, 'gi'))].map((m) => m[0].toLowerCase());
/** Your yes to `said` answers a question about `about` only if it named every risky thing in it, and there is one. */
export const coveredBy = (about: string) => (said: string) => {
  const risky = words(about), named = words(said);
  return risky.length > 0 && risky.every((w) => named.includes(w));
};
const DANGER_KEYS: Record<string, [does: string, said: RegExp]> = {
  'cmd+q': ['quits the app', /\b(quit|close)\b/i], 'cmd+delete': ['moves it to the Trash', /\b(delete|trash|remove)\b/i],
  'cmd+shift+delete': ['empties the Trash', /\bempty\b/i], 'cmd+alt+delete': ['deletes it right away', /\b(delete|erase)\b/i],
  ...(PC && { 'alt+f4': ['closes the window', /\b(quit|close)\b/i], 'shift+delete': [`deletes it right away, without the ${WIN ? 'Recycle Bin' : 'Trash'}`, /\b(delete|erase)\b/i] }),
};

/** "super+BackSpace" → "cmd+delete": one spelling per key, modifiers in a fixed order. Reads a combo as parse() in
 *  native/hands.swift does: empty parts are skipped, fn is a modifier (it changes nothing here), the last key is the one pressed. */
export function normKey(combo: string): string {
  const alias: Record<string, string> = {
    super: 'cmd', command: 'cmd', meta: 'cmd', win: 'cmd', control: 'ctrl', option: 'alt',
    backspace: 'delete', forwarddelete: 'delete', kpenter: 'return', enter: 'return',   // underscores are gone by lookup: KP_Enter → kpenter
  };
  const order = ['cmd', 'ctrl', 'alt', 'shift'];
  const parts = combo.toLowerCase().replace(/_/g, '').split('+').map((p) => alias[p] ?? p);
  const mods = order.filter((m) => parts.includes(m));
  return [...mods, ...parts.filter((p) => p && p !== 'fn' && !order.includes(p)).slice(-1)].join('+');
}

const what = (t?: Target) => (t?.name ? `"${t.name}"` : 'that');
const secret = (t?: Target) => t?.subrole === 'AXSecureTextField' || SECRET.test(t?.name ?? '');
/** What a click hit, for the record of what ran: a control's own title only, never a field, a link or a line of text. */
export const pressed = (t: Target) => (/^AX(Button|MenuItem|MenuBarItem|MenuButton|PopUpButton|CheckBox|RadioButton)$/.test(t.role ?? '') && !secret(t) ? t.label : undefined);
// Return in a search or address field only finds things: no need for the 1–2 s quick check.
const search = (t?: Target) => t?.subrole === 'AXSearchField' || /^(search|find|filter|address|url)\b|\bsearch\b/i.test(t?.name ?? '');

// Terminals, and code editors with one inside: there Return can run a command. Matched on the app's name and
// bundle id, since names get translated. An app missing here keeps the quick check.
const SHELL_APP = /terminal|powershell|\bpwsh\b|command prompt|command processor|git bash|mintty|cmder|conemu|termius|iterm|ghostty|\bwarp\b|ptyxis|\bkgx\b|konsole|xterm|tilix|kitty|alacritty|wezterm|\bhyper\b|\btabby\b|\brio\b|^code\b|visual studio code|vscod|cursor|windsurf|antigravity|\bkiro\b|\bzed\b|jetbrains|android.studio|\bnova\b|emacs|macvim/i;
// Not their one-line boxes (find, go to file). No role at all counts: some terminals share no accessibility info.
const shell = (t?: Target) => runBox(t) || ([t?.app, t?.appId].some((a) => a && SHELL_APP.test(a)) && !/^AX(TextField|ComboBox)$/.test(t?.role ?? ''));
// Windows: the Run box and File Explorer's address bar run what is typed there, like a terminal. Both belong to Explorer.
// GNOME's "Run a Command" (Alt+F2) belongs to its shell.
const explorer = (t?: Target) => WIN ? /^explorer\.exe$/i.test(t?.appId ?? '') : LINUX && /^gnome-shell$/i.test(t?.appId ?? '');
const runBox = (t?: Target) => explorer(t) && /^AX(TextField|ComboBox)$/.test(t?.role ?? '') && t?.subrole !== 'AXSearchField' && !/search/i.test(t?.name ?? '');
// A shell takes ctrl+j, ctrl+m and ctrl+o as Return. On Windows and Linux his hands press Ctrl for cmd.
const RUN_KEY = PC ? /(^|\+)return$|(^|\+)(ctrl|cmd)\+(\w+\+)*[jmo]$/ : /(^|\+)return$|(^|\+)ctrl\+(\w+\+)*[jmo]$/;
// All of it, never cut: whatever is left out is where a second command hides. The island scrolls a long one,
// and takes no Allow until its end has been on screen.
const askRun = (t: Target | undefined, typed: string): Verdict =>
  ({ ask: `Press Return in ${t?.app}? ${typed ? `I typed ${JSON.stringify(typed)}.${/\[clicked/.test(typed) ? ' A click can paste or change the line, so check it there.' : ''}` : "I can't tell what is on the line."}` });

/** Every action that presses the mouse. */
export const POINTER = /click|drag|mouse_(down|up)$/;
/** Text as he may type it: no control characters but Tab and Return. In a terminal the others are keys (\x0f runs the line). */
export const typable = (s: string) => s.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '');

/** Whether this puts text into a terminal, where a line break runs what comes before it. 'clip': what the clipboard holds.
 *  'unknown': a drop, or a middle click, which may paste the selection. 'maybe': a menu item, since "Paste" is translated. */
export function pastes(name: string, input: Record<string, any>, t?: Target): 'clip' | 'unknown' | 'maybe' | undefined {
  if (!shell(t)) return;
  if (/^(middle_click|left_click_drag|left_mouse_up)$/.test(name)) return 'unknown';
  if (PC && /key$/.test(name) && normKey(String(input.text ?? '')) === 'shift+insert') return 'clip';
  if (WIN && name === 'right_click') return 'clip';   // pastes in a Windows terminal
  if (/key$/.test(name)) return /^(cmd|ctrl)\+(\w+\+)*v$/.test(normKey(String(input.text ?? ''))) ? 'clip' : undefined;
  if (name !== 'press_element' && !POINTER.test(name)) return;
  return /^paste\b/i.test(t?.label ?? t?.name ?? '') ? 'clip' : t?.role === 'AXMenuItem' ? 'maybe' : undefined;
}
/** `clip`: the text on the clipboard, empty for a picture, or nothing when it can't be known. One plain line is only typed, so it passes. */
export function checkPaste(kind: 'clip' | 'unknown' | 'maybe', t: Target | undefined, clip?: string): Verdict {
  if (clip === '' ? kind === 'maybe' : clip !== undefined && !/[\x00-\x08\x0a-\x1f\x7f]/.test(clip)) return { allow: true };
  return { ask: `${kind === 'maybe' ? `Click ${what(t)} in ${t?.app}? If that pastes,` : `Paste into ${t?.app}?`} ${clip ? `${kind === 'maybe' ? 'it' : 'It'} can run right away: ${JSON.stringify(clip)}.` : "I can't tell what that would paste."}` };
}

/** What he has typed at one app's prompt and not run yet, after this action. Kept on the Mac: it goes into your question,
 *  never to the quick check. Only ctrl+c drops it. Any other key can change the line (Tab, arrows,
 *  ⌘V), and so can a click, so it is written down as pressed: "rm -rf ~/Doc[tab]". */
export function typedAfter(typed: string, name: string, input: Record<string, any>, target?: Target): string {
  if (!shell(target)) return typed;
  if (name === 'type' || name === 'type_into') return (typed + (input.text ?? '')).split(/[\r\n]/).at(-1)!;
  if (name === 'press_element' || POINTER.test(name)) {   // Edit › Paste, a middle click, dropped text
    const on = pressed({ ...target, label: target?.label ?? target?.name });
    return `${typed}[clicked${on ? ` ${on}` : ''}]`;
  }
  if (name !== 'key' && name !== 'hold_key') return typed;
  const k = normKey(String(input.text ?? ''));
  return RUN_KEY.test(k) || k === 'ctrl+c' ? '' : `${typed}[${k}${input.repeat > 1 ? ` ×${input.repeat}` : ''}]`;
}

// ---- what `open` opens ----

const FOLDERS = LINUX ? /^(desktop|documents|downloads|applications|pictures|music|movies|videos)$/i : /^(desktop|documents|downloads|applications|pictures|music|movies)$/i;
/** Linux: where installed apps keep their .desktop files (yours, the system's, Flatpak's, Snap's). */
export const desktopDirs = () => [path.join(os.homedir(), '.local/share/applications'), '/usr/share/applications', '/usr/local/share/applications',
  path.join(os.homedir(), '.local/share/flatpak/exports/share/applications'), '/var/lib/flatpak/exports/share/applications', '/var/lib/snapd/desktop/applications'];
/** The path with every link and `..` followed, as macOS would; one that doesn't exist is only tidied. */
const real = (p: string) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };

/** What `open` was asked for: a web or mail link, a path, or an app by name. The check and hands.ts both
 *  read it here, so they can't disagree about what a target means. */
export function openTarget(target: string): { url: string } | { path: string } | { app: string } {
  if (WIN) return winTarget(target, os.homedir());
  const t = target.trim().replace(/^["']|["']$/g, '');
  if (/^(https?|mailto):/i.test(t)) return { url: t };
  if (/^www\./i.test(t)) return { url: `https://${t}` };
  if (/^file:/i.test(t)) try { return { path: real(fileURLToPath(t)) }; } catch { return { path: t }; }   // on another computer
  if (LINUX && /^(movies|applications)$/i.test(t)) return { path: real(path.join(os.homedir(), /^m/i.test(t) ? 'Videos' : 'Desktop')) };
  if (FOLDERS.test(t)) return { path: real(path.join(os.homedir(), t[0].toUpperCase() + t.slice(1).toLowerCase())) };
  if (t === '~' || t.includes('/')) return { path: real(t.replace(/^~(?=\/|$)/, os.homedir())) };
  return { app: t };
}

// Opening one of these runs it, installs it, or changes settings. A .terminal file can carry a command.
const RUNS = new Set(['.app', '.command', '.tool', '.sh', '.bash', '.zsh', '.csh', '.ksh', '.fish', '.terminal', '.pkg', '.mpkg', '.dmg', '.jar',
  '.py', '.pyw', '.workflow', '.action', '.prefpane', '.saver', '.mobileconfig', '.inetloc', '.fileloc',
  ...(LINUX ? ['.desktop', '.appimage', '.run', '.bin', '.deb', '.rpm', '.snap', '.flatpakref', '.flatpakrepo', '.exe', '.msi'] : [])]);

const PROGRAM = /^(#!|\x7fELF|\xcf\xfa\xed\xfe|\xce\xfa\xed\xfe|\xca\xfe\xba[\xbe\xbf])/;   // a script, or a Linux or Mac binary
// A Finder alias is a file of its own that realpath doesn't follow.
// ponytail: asks for every alias; resolving it needs the native helper. Pre-10.6 aliases have no such header.
const ALIAS = 'book\0\0\0\0mark';
/** Whether a file is marked executable, and its first bytes (none if they can't be read). Nothing for a folder or a missing file. */
function peek(p: string): { program: boolean; head?: string } {
  let program = false;
  try {
    const s = fs.statSync(p);
    if (!s.isFile()) return { program, head: '' };
    program = (s.mode & 0o111) !== 0;
    if (s.size > 0 && s.blocks === 0) return { program };   // still in iCloud: reading it would wait for the download
    const fd = fs.openSync(p, 'r');
    try {
      const b = Buffer.alloc(12);
      return { program, head: b.toString('latin1', 0, fs.readSync(fd, b, 0, 12, 0)) };
    } finally { fs.closeSync(fd); }
  } catch (e) { return (e as NodeJS.ErrnoException).code === 'ENOENT' ? { program, head: '' } : { program }; }
}

/** Why opening this path needs your yes, or nothing for an ordinary file, folder or installed app. */
function openRisk(p: string): string | undefined {
  const inside = (dirs: string[]) => dirs.some((d) => `${p}/`.toLowerCase().startsWith(`${real(d)}/`.toLowerCase()));
  const home = (...names: string[]) => names.map((n) => path.join(os.homedir(), n));
  const ext = path.extname(p).toLowerCase();
  // Not all of /System: /System/Volumes/Data is the whole user disk. Safari really lives in Cryptexes.
  if (ext === '.app' && inside(['/Applications', '/System/Applications', '/System/Library', '/System/Cryptexes', '/System/Volumes/Preboot/Cryptexes',
    ...home('Applications')])) return;
  // An installed app. Its folder is followed, not the file: Flatpak's are links to where the app really lives.
  if (LINUX && ext === '.desktop' && desktopDirs().some((d) => real(d) === real(path.dirname(p)))) return;
  // A program with no extension (or a version, like tool-1.2) runs in Terminal. Others can be marked executable
  // and still be documents (everything on a USB stick is), so those count only if they start like a program.
  const { program, head } = peek(p);
  if (RUNS.has(ext) || (program && (/^(\.\d.*)?$/.test(ext) || PROGRAM.test(head ?? '')))) return 'It can run or install something.';
  if (head === undefined) return "I can't read it to check what it is.";
  if (head.startsWith(ALIAS)) return "It's an alias, so it can open something else.";
  if (p === real(os.homedir()) || inside(['/Applications', '/System/Applications',
    ...home('Desktop', 'Documents', 'Downloads', 'Applications', 'Pictures', 'Music', 'Movies', ...(LINUX ? ['Videos'] : []), 'Public', 'Library/Mobile Documents/com~apple~CloudDocs')])) return;
  return "It's outside your usual folders.";
}

/** The check for a path already resolved by openTarget(): the very one that gets opened. */
export function checkPath(p: string): Verdict {
  const why = WIN ? winOpenRisk(p, os.homedir()) : openRisk(p);
  if (!why) return { allow: true };
  const home = `${real(os.homedir())}${path.sep}`;
  return { ask: `Open ${p.startsWith(home) ? `~${path.sep}${p.slice(home.length)}` : p}? ${why}` };
}

/** The instant part: allow, ask you, refuse, or hand a description to decide(). `typed`: see typedAfter(). */
export function check(name: string, input: Record<string, any>, target?: Target, typed = ''): Verdict {
  switch (name) {
    case 'type':
    case 'type_into':
      if (secret(target)) return { refuse: 'That looks like a password or code field, so you need to type that yourself.' };
      if (shell(target)) {
        const runs = /^([\s\S]*)[\r\n]/.exec(typed + (input.text ?? ''))?.[1].trim();   // all that comes before the last Return
        if (runs !== undefined) return askRun(target, runs);
      }
      if (/[\r\n]/.test(input.text ?? '')) return { decide: `type ${JSON.stringify(input.text)} (which presses Return) into ${what(target)}` };
      return { allow: true };
    case 'key':
    case 'hold_key': {
      const k = normKey(String(input.text ?? ''));
      if (DANGER_KEYS[k]) {
        const [does, named] = DANGER_KEYS[k];
        return { ask: `Press ${input.text}? It ${does}.`, covers: (said) => named.test(said) };
      }
      if (shell(target) && RUN_KEY.test(k)) return askRun(target, typed.trim());
      if (/(^|\+)return$/.test(k) && k !== 'shift+return' && !(k === 'return' && search(target))) {
        return { decide: `press ${input.text} in ${what(target)}` };
      }
      return { allow: true };
    }
    case 'left_click':
    case 'double_click':
    case 'triple_click':
    case 'middle_click':
    case 'left_mouse_up':   // press and release by hand is a click too
    case 'left_click_drag':
    case 'press_element':
      if (target?.name && RISKY.test(target.name)) {
        return { ask: `Click ${what(target)}?`, covers: coveredBy(target.name) };
      }
      if (explorer(target) && typed.trim() && target?.role === 'AXButton' && /^ok$/i.test(target.name ?? '')) {   // the Run box's own button
        return { ask: `Click "OK"? I typed ${JSON.stringify(typed.trim())}.` };
      }
      return { allow: true };
    case 'open': {
      const t = openTarget(String(input.target ?? ''));
      return 'path' in t ? checkPath(t.path) : { allow: true };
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
