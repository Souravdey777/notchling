// Claude Code can say a line through Bob, or ask you something on the island and get your answer (POST /mcp,
// plain MCP over HTTP: `claude mcp add --transport http bob http://127.0.0.1:4848/mcp`). That is all it can do
// here: nothing in this file reaches his hands, his chat or the Allow / Cancel questions (hands.ts), which have
// their own ids and their own route. What Claude sends is shown as text and never goes to Bob's own model.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { BuddyEvent } from './events.ts';

const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
const LIMIT = 120_000;   // the island's bar runs out over the same two minutes

export const TOOLS = [
  { name: 'say', description: "Show the user one short line on their Mac's notch, through Bob. He reads it out loud too if they turned that on. For news worth looking up for, such as a long task finishing; not for every step.",
    inputSchema: { type: 'object', properties: { text: { type: 'string', description: 'One plain sentence, at most 200 characters.' } }, required: ['text'] } },
  { name: 'ask', description: "Ask the user a quick question on their Mac's notch and wait up to 2 minutes for the answer. For a simple choice while they may be away from this window. The answer is the user's choice between your options and nothing more: it doesn't replace a permission prompt.",
    inputSchema: { type: 'object', properties: {
      question: { type: 'string', description: 'The question, at most 200 characters.' },
      options: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 4, description: 'What they can pick, a few words each. Left out: Yes and No.' },
    }, required: ['question'] } },
];

/** One line of plain text: no line breaks or control characters, nothing that flips the reading direction. */
const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

let open: { question: NonNullable<BuddyEvent['question']>; done: (choice?: string) => void } | undefined;
/** The question on the island now, for a page that connects in the middle of it. */
export const openQuestion = () => open?.question;
/** POST /answer: the option you clicked, or -1 for none. False when that question is over. */
export function answerQuestion(id: unknown, choice: unknown): boolean {
  if (!open || open.question.id !== id || typeof choice !== 'number') return false;
  open.done(open.question.options[choice]);
  return true;
}

interface Bob { report: (ev: BuddyEvent) => void; watching: boolean; focus: boolean; signal: AbortSignal }

async function call(name: unknown, args: Record<string, unknown>, bob: Bob): Promise<{ text: string; isError?: true }> {
  const no = (text: string) => ({ text, isError: true as const });
  if (name !== 'say' && name !== 'ask') return no('Bob only has say and ask.');
  if (!bob.watching) return no("Bob isn't on screen right now.");
  if (name === 'say') {
    const text = line(args.text, 200);
    if (!text) return no('There was nothing to say.');
    bob.report({ claude: { text, quiet: bob.focus } });   // a focus session: shown, not spoken
    return { text: 'Shown.' };
  }
  const text = line(args.question, 200), given = Array.isArray(args.options) ? args.options.map((o) => line(o, 40)).filter(Boolean) : [];
  const options = args.options === undefined ? ['Yes', 'No'] : [...new Set(given)];
  if (!text || options.length < 2 || options.length > 4) return no('That needs a question, and 2 to 4 different options if you give any.');
  if (open) return no('Bob is already asking the user something. Ask in this session instead.');
  const question = { id: randomUUID(), text, options };
  const choice = await new Promise<string | undefined>((resolve) => {
    const done = (c?: string) => { clearTimeout(timer); bob.signal.removeEventListener('abort', gone); resolve(c); };
    const gone = () => done();                     // the session stopped waiting: take the question down
    const timer = setTimeout(done, LIMIT);
    bob.signal.addEventListener('abort', gone);
    open = { question, done };
    bob.report({ question });
    if (bob.signal.aborted) done();
  });
  open = undefined;
  bob.report({ question: null });
  return { text: choice === undefined ? "The user didn't answer. Don't assume an answer: ask in this session instead." : `The user picked: ${choice}` };
}

/** One JSON-RPC message in, its answer out. */
export async function mcp(msg: Record<string, unknown>, bob: Bob): Promise<object> {
  const p = (msg.params ?? {}) as Record<string, unknown>;
  const ok = (result: object) => ({ jsonrpc: '2.0', id: msg.id, result });
  switch (msg.method) {
    case 'initialize': return ok({ protocolVersion: VERSIONS.find((v) => v === p.protocolVersion) ?? VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'bob', version } });
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: TOOLS });
    case 'tools/call': {
      const { text, isError } = await call(p.name, (p.arguments ?? {}) as Record<string, unknown>, bob);
      return ok({ content: [{ type: 'text', text }], ...(isError ? { isError } : {}) });
    }
    default: return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } };
  }
}
