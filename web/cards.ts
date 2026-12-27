// Two cards in the island that aren't his hands' Allow / Cancel: the first-run choice of what thinks for him, and
// a question from Claude Code (server/mcp.ts). Neither can allow anything: they have their own routes.
import type { BuddyEvent } from '../server/events';

type Desktop = { focus(): void; brain(id: string): void } | undefined;
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...kids);
  return e;
};
const post = (path: string, body: object) => fetch(path, { method: 'POST', body: JSON.stringify(body) });
const LATER = 'bob.brain-later';

/** "What should I think with?": ChatGPT, a pasted key or this Mac. Shown once at launch, and again when you try without one. */
export class BrainCard {
  open = false;
  private run = 0;   // a newer choice makes an older one's answer stale (a sign-in tab you closed)
  constructor(private readonly box: HTMLElement, private readonly desktop: Desktop, private readonly done: () => void) {}

  show(pick: BuddyEvent['pick']) {
    if (!pick) { this.open = false; this.run++; return; }
    if (this.open || (pick === 'launch' && localStorage.getItem(LATER))) return;
    this.open = true;
    this.menu();
  }
  private later = () => { this.open = false; this.run++; localStorage.setItem(LATER, '1'); };

  private menu(note = '') {
    this.run++;
    const row = (label: string, detail: string, click: () => void) => make('button', { className: 'row', onclick: click }, make('b', { textContent: label }), make('small', { textContent: detail }));
    this.box.replaceChildren(
      make('div', { className: 'title', textContent: 'Set up Bob' }),
      make('div', { className: 'text', textContent: 'What should I think with?' }),
      row('Continue with ChatGPT', 'Your Plus or Pro plan. What you ask, and your screen when I use it, go to OpenAI', () => this.choose({ pick: 'chatgpt' }, 'Sign in and approve Bob in your browser…')),
      row('Paste an API key', 'Claude or Gemini', () => this.key()),
      row('Keep it on this Mac', 'Ollama or LM Studio. Nothing leaves your Mac', () => this.choose({ pick: 'local' }, 'Looking for it…')),
      make('div', { className: 'note', role: 'status', textContent: note }),
      make('button', { className: 'quiet', textContent: 'Not now', onclick: this.later }));
  }

  private key(note = '') {
    this.run++;
    const input = make('input', { type: 'password', placeholder: 'Paste your key', autocomplete: 'off', spellcheck: false, maxLength: 400, ariaLabel: 'API key' });
    const save = () => { if (input.value.trim()) this.choose({ key: input.value }, 'Saving…', (e) => this.key(e)); };
    input.onkeydown = (e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') this.menu(); };
    this.box.replaceChildren(
      make('div', { className: 'title', textContent: 'Set up Bob' }),
      make('div', { className: 'text', textContent: 'Paste a Claude or Gemini key' }),
      input,
      make('div', { className: 'note', role: 'status', textContent: note || 'It stays in ~/.bob/.env on this Mac, readable only by you.' }),
      make('div', { className: 'actions' }, make('button', { textContent: 'Back', onclick: () => this.menu() }), make('button', { className: 'primary', textContent: 'Save', onclick: save })));
    this.desktop?.focus();   // no Dock icon: typing needs the shell to bring the window forward
    input.focus();
  }

  private async choose(body: object, wait: string, fail = (e: string) => this.menu(e)) {
    this.menu(wait);
    const run = this.run;
    const r: { provider?: string; error?: string } = await post('/brain', body).then((x) => x.json()).catch(() => ({ error: "I can't reach my server." }));
    if (r.provider) { this.desktop?.brain(r.provider); this.open = false; return this.done(); }
    if (this.open && run === this.run) fail(r.error ?? "That didn't work.");
  }
}

/** Claude Code's question, or a line from it. Click only: no Return, no Esc, no spoken yes, so it can't be mixed up with an Allow. */
export class QuestionCard {
  current: NonNullable<BuddyEvent['question']> | null = null;
  private line = 0;   // the timer that takes a line down again
  private shownAt = 0;
  constructor(private readonly box: HTMLElement) {}
  /** Something to show: a question, or a line for as long as it takes to read. */
  get open() { return !!this.current || !!this.line; }
  private endLine = () => { clearTimeout(this.line); this.line = 0; };
  /** A line never covers a question: false when one is up. */
  say(text: string): boolean {
    if (this.current) return false;
    this.endLine();
    this.box.replaceChildren(make('div', { className: 'title', textContent: 'Claude Code says' }), make('div', { className: 'text', textContent: text, onclick: this.endLine }));
    this.line = window.setTimeout(this.endLine, Math.max(6000, text.length * 80));
    return true;
  }
  /** Called every frame: when it comes into view, and out of it. */
  set visible(on: boolean) { if (on && this.box.hidden) this.shownAt = performance.now(); this.box.hidden = !on; }

  show(q: BuddyEvent['question']) {
    this.current = q ?? null;
    if (!q) return;
    this.endLine();
    this.shownAt = performance.now();
    const answer = (choice: number) => {
      if (performance.now() - this.shownAt < 500) return;   // it just slid under a click meant for something else
      this.current = null;
      post('/answer', { id: q.id, choice }).catch(() => {});
    };
    const bar = make('div', { className: 'timer' }, make('i'));
    this.box.replaceChildren(
      make('div', { className: 'title', textContent: 'Claude Code asks' }),
      make('div', { className: 'text', textContent: q.text }),
      make('div', { className: 'options' }, ...q.options.map((o, i) => make('button', { textContent: o, onclick: () => answer(i) }))),
      make('button', { className: 'quiet', textContent: "Don't answer", onclick: () => answer(-1) }), bar);
  }
}
