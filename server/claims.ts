// "Email sent!" when nothing was sent (#57): small models report finished work without doing it. Before such a
// reply is shown, a second, text-only question to the same model compares it with Bob's own record of what ran.
// ponytail: a model judging a model, so it can miss one; if the check itself fails, the reply passes unchecked.
import { complete, provider } from './llm.ts';

const CHECK = `You check a desktop assistant's reply against the record of what it really did.
Answer with JSON: {"claim": "<the finished action the reply reports, or none>", "shown": true or false}.
A claim is any statement that something on the computer is already done or was checked, however it is worded: "I sent it", "Email sent!", "It has been sent", "The file is saved", "I looked in the folder". If the reply mixes plans with one finished action, the finished action is the claim.
Not claims, use "none": plans ("I'll send it"), offers, questions, advice, feelings, general facts, what the user did, and saying something was not done or could not be done.
shown is true only if a line in the record says that same action happened. Opening an app does not show that anything was sent.`;

/** Whether the reply reports something done that the record doesn't show. Claude isn't checked: it streams, and it uses its tools. */
export async function unsupported(reply: string, record: string[]): Promise<boolean> {
  if (provider() === 'claude' || !reply.trim()) return false;
  try {
    const r = await complete({ system: CHECK, json: true, maxTokens: 150,
      messages: [{ role: 'user', content: `Record:\n${record.join('\n') || '(nothing: no tool ran)'}\n\nReply:\n${reply}` }] });
    const { claim, shown } = JSON.parse(r.text) as { claim?: unknown; shown?: unknown };
    return typeof claim === 'string' && !!claim.trim() && !/^none\b/i.test(claim.trim()) && shown === false;
  } catch { return false; }
}
