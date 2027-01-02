// "Email sent!" when nothing was sent (#57): small models report finished work without doing it. Before such a
// reply is shown, a second, text-only question to the same model compares it with Bob's own record of what ran.
// The record holds only what Bob's code saw happen, never a model's notes: those are the claims being checked.
// ponytail: a model judging a model, so it can miss one; if the check itself fails, the reply passes, and the log says so.
import { complete, provider } from './llm.ts';

// Small questions, one at a time: asked together, an 8B model gets some of them wrong. Plain chat stops at the first.
const CLAIM = `You read a desktop assistant's reply and find the finished action it reports, if any.
Answer with only a JSON object: {"claim": "<the finished action, in at most 10 words, or none>"}.
A finished action is anything on the computer the reply says is already done or was checked, however it is worded: "I sent it", "Email sent!", "It has been sent", "The file is saved", "Done! I told her", "I looked in the folder". If the reply mixes plans with a finished action, give the finished action.
Answer none when the reply is only the answer to a question, which the assistant knew or worked out itself: a fact, a name, a number, a sum, a conversion, a spelling, a translation. Talking is not an action on the computer: "42", "Tokyo", "It means hello" and "No, 9 is not prime" are all none.
Answer none for plans ("I'll send it"), offers, questions, advice, feelings, general facts, and for saying something was not done, could not be done or can't be verified.
Answer none when somebody else did it: the user said they did it themselves, or another program did ("your tests passed").
Answer none when the user asked for a piece of writing and the reply is that writing.`;
const SHOWN = `You check whether a log supports a statement by a desktop assistant.
Answer with only a JSON object: {"shown": true or false}.
The log lists what the assistant's hands did: opening, pressing, clicking, typing, dragging. Believe it, and answer true when those steps could add up to the statement: typing and then pressing "Send" means a message was sent; dragging in a calendar means an event was moved; pressing a setting means it was changed.
Answer false when the step that would do it is missing: only opening an app never sends, types, adds or saves anything. FAILED means it did not happen. The words after "asked for" are only the request, not a step.
"looked at the screen" means the assistant saw the screen: answer true for statements about what is there (a total, a setting that is already on, a message that is in the Sent folder and when it was sent), but false for a statement that the assistant sent, typed, added or changed something.`;

// "none", or an honest "nothing was sent", which a small model hands back as if it were a claim.
const DENIAL = /^(none|no|nothing|never)\b|\b(not|cannot|unable)\b|n['’]t\b/i;

async function answer(system: string, content: string): Promise<Record<string, unknown>> {
  // Room to think first: Gemini counts that against the limit, and a cut-off answer is no answer.
  const r = await complete({ system, json: true, maxTokens: 2000, messages: [{ role: 'user', content }] });
  return JSON.parse(r.text.replace(/^```(?:json)?|```$/g, '').trim());
}

/** Whether the reply reports something done that the record doesn't show. around: what else is going on (Claude Code sessions).
 *  Claude isn't checked: it streams, and it uses its tools. */
export async function unsupported(reply: string, record: string[], asked: string, around = ''): Promise<boolean> {
  if (provider() === 'claude' || !reply.trim()) return false;
  try {
    const said = `${around ? `Going on around the user:\n${around}\n\n` : ''}The user said:\n${asked}\n\nThe assistant replied:\n${reply}`;
    const { claim } = await answer(CLAIM, said);
    if (typeof claim !== 'string') throw new Error('no claim in the answer');
    if (!claim.trim() || DENIAL.test(claim.trim())) return false;
    if (!record.length) return true;   // nothing ran, so nothing can show it
    const { shown } = await answer(SHOWN, `Log:\n${record.join('\n')}\n\nStatement:\n${reply}\n(what it says was done: ${claim})`);
    if (typeof shown !== 'boolean') throw new Error('no verdict in the answer');
    return !shown;
  } catch (e) {
    console.error('[bob] could not check a reply, showing it as it is:', e instanceof Error ? e.message : e);
    return false;
  }
}

/** A reply the record doesn't back, with that said first. The reply stays: the check is wrong now and then, and it may be
 *  a draft you asked for or an answer read off the screen. steps: what did run, so you can tell how far he got. */
export const doubt = (reply: string, steps: string[]) => (steps.length
  ? `I can't confirm this. What I really did: ${steps.slice(-5).join(', ')}. My answer was: “${reply}”`
  : `I can't confirm this, nothing I just did shows it: “${reply}”`);
