// Who he is and who you are: the name you gave him (Bob until you pick another) and yours. Asked in a short chat the
// first time he starts ("What's your name?", "What would you like to call me?"), changed any time by saying
// "call yourself Pip" or from the tray. Kept in ~/.bob/profile.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface Profile { name: string; user: string; setup: boolean }
const HOME = process.env.BOB_HOME ?? path.join(os.homedir(), '.bob');
const FILE = () => path.join(HOME, 'profile.json');

let cached: Profile | undefined;
export function profile(): Profile {
  if (cached) return cached;
  try {
    const p = JSON.parse(fs.readFileSync(FILE(), 'utf8')) as Partial<Profile>;
    cached = { name: cleanName(p.name ?? '') || 'Bob', user: cleanName(p.user ?? ''), setup: p.setup === true };
  } catch { cached = { name: 'Bob', user: '', setup: false }; }
  return cached;
}
export function saveProfile(change: Partial<Profile>): Profile {
  cached = { ...profile(), ...change };
  fs.mkdirSync(HOME, { recursive: true });
  fs.writeFileSync(FILE(), JSON.stringify(cached, null, 2));
  return cached;
}

/** A name out of what was typed or said: "My name is yash." -> "Yash", "call me captain jack" -> "Captain Jack".
 *  '' when there isn't one (too long, no letters). */
export function cleanName(said: string): string {
  let t = said.normalize('NFKC').trim()
    .replace(/^(?:hey|hi|hello|ok(?:ay)?|well|um+|uh+)[,!.\s]+/i, '')
    .replace(/^(?:my name is|my name's|i am|i'm|im|it's|it is|this is|call me|you can call me|just call me|call you|i'll call you|i will call you|i want to call you|let's call you|your name is|your name will be|be called|name you|name yourself|call yourself|rename yourself to|you are|you're)\s+/i, '')
    .replace(/[.!?,;:]+$/g, '').replace(/^["'“‘]|["'”’]$/g, '').trim();
  t = t.replace(/\s+(?:please|thanks|thank you)$/i, '').trim();
  if (!t || t.length > 24 || t.split(/\s+/).length > 3 || !/\p{L}/u.test(t) || /[^\p{L}\p{N}\s'’.-]/u.test(t)) return '';
  return t.split(/\s+/).map((w) => (w === w.toLowerCase() ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
}

/** "call yourself Pip", "your name is Pip now", "I'll call you Pip", "rename yourself to Pip" -> "Pip". */
export function renameIn(text: string): string | undefined {
  const m = /^(?:hey\s+\S+,?\s+)?(?:from now on,?\s+)?(?:call yourself|your name is|your new name is|rename yourself(?: to)?|i(?:'ll| will) call you|i want to call you|let's call you|be called)\s+(.+?)(?:\s+(?:now|from now on))?[.!]*$/i.exec(text.trim());
  if (!m) return;
  return cleanName(m[1]) || undefined;
}

/** The first-run chat: what he says at each stage, and what to do with the answer. */
export type Stage = 'user' | 'name' | undefined;
let stage: Stage;
export const setupStage = () => stage;
export function startSetup(): string {
  stage = 'user';
  return `Hi! I'm ${profile().name}, your new buddy. What's your name?`;
}
/** The answer to the current question -> his reply. Unclear answers get asked again. */
export function answerSetup(text: string): string {
  if (/^(?:skip|later|not now|no thanks|never ?mind|cancel)\W*$/i.test(text.trim())) { stage = undefined; saveProfile({ setup: true }); return 'No problem. You can name me any time from the tray.'; }
  if (stage === 'user') {
    const user = cleanName(text);
    if (!user) return "Sorry, I didn't catch your name. What should I call you?";
    saveProfile({ user });
    stage = 'name';
    return `Nice to meet you, ${user}! What would you like to call me? Say "${profile().name}" to keep my name.`;
  }
  const name = cleanName(text);
  if (!name) return 'What name would you like to give me? One to three words.';
  saveProfile({ name, setup: true });
  stage = undefined;
  return `${name} it is! ${process.platform === 'darwin' ? 'Hold Fn to dictate, press ⇧⌘Space' : process.platform === 'linux' ? 'Hold Ctrl+Super+Space to dictate, press Ctrl+Shift+Space' : 'Hold Ctrl+Win to dictate, press Ctrl+Shift+Space'} to talk to me, or just type here.`;
}
