// Hook JSON -> the small, redacted event the page sees. Raw tool_input never leaves this file.

export type State =
  | 'idle' | 'listening' | 'working' | 'needs_attention' | 'done' | 'failed' | 'dance'
  | 'sleep';                   // page-only: the controller dozes off on its own, the server never sends it

export interface BuddyEvent {
  state?: State;              // absent = no state change
  bubble?: string;
  session?: string;
  project?: string;           // basename of the session's working folder, for the hover card
  title?: string;             // what you asked the session (UserPromptSubmit), redacted: names its card
  reply?: { text?: string; done?: boolean };   // chat (brain.ts): streamed text, then done
  confirm?: string;           // hands.ts: id of a pending "may I?" the island can answer (Allow / Cancel)
  work?: { task: string; step: number; doing: string } | null;   // hands.ts: what he's doing now; null = finished
  meta?: string;              // small grey text after the status line ("6 steps")
  icon?: 'bolt' | 'clock' | 'glass' | 'figure' | 'moon';   // status line icon instead of the state's: bolt = done instantly, no model
  ended?: true;               // with failed: the turn (or hands task) is over, not just one tool that failed
  setup?: { accessibility: boolean; screen: boolean };   // hands.ts: the permissions checklist, ticking as you allow them
  badge?: { kind: 'pr' | 'fail' | 'build'; text: string; url?: string } | null;   // a session's PR, failing tests or build; null clears
  merged?: number | true;     // gh pr merge ran: that PR's "ready" tile is done (true: no number given, the project's PR)
  card?: Card;                // a tile that isn't a Claude Code session: a meeting, the focus timer (ambient.ts)
  uncard?: string;            // that tile's id: gone
  mirror?: boolean;          // before a meeting: the page shows your camera for a few seconds
  talk?: boolean;            // Linux: the desktop's talk shortcut fired (it reaches the helper, not the window)
  overlay?: Record<string, unknown>;   // Linux: his glow, drop and bubble, drawn by overlay.html
  snap?: string;             // look_at_camera: the page takes one photo and posts it to /snap with this id
  dictate?: 'start' | 'stop' | 'cancel';   // hold-Fn dictation: the page records while it's held
}

/** A non-session tile. at: the meeting's start, when focus ends, or when news goes stale (ms since 1970). */
export interface Card {
  id: string; kind: 'meeting' | 'focus' | 'update' | 'music' | 'news'; title: string;
  at?: number; url?: string; held?: string[];   // url: the call link (update: the DMG; news: its page; music: the player app); held: what focus kept quiet
  note?: string;                                // update: the release's headline; music: the artist; news: what a click does
  playing?: boolean;                            // music: false while paused
}

/** Bob's own release downloads (the DMG or its release page), the only links an update tile may open. */
// A release of Bob on GitHub, from the repo his updates come from (package.json "bob.updateRepo": upstream, or your
// fork; index.ts passes it): its page, or its installer for this system. Links anywhere else are refused.
const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const releaseUrl = (repo = 'Souravdey777/notchling') =>
  new RegExp(`^https://github\\.com/${esc(/^[\w.-]+\/[\w.-]+$/.test(repo) ? repo : 'Souravdey777/notchling')}/releases/(download/v[\\d.]+/[\\w.-]+\\.(dmg|exe|AppImage|deb)|tag/v[\\d.]+)$`);
export const RELEASE_URL = releaseUrl();
/** The update tile's link once the new version is downloaded in the app: the click restarts into it. */
export const INSTALL_URL = 'bob:install';

/** The tray's update news (POST /update) -> the update tile, or null if anything in it looks wrong. */
export function updateCard(body: unknown, release = RELEASE_URL): Card | null {
  const { version, url, headline } = (body ?? {}) as Record<string, unknown>;
  if (typeof version !== 'string' || !/^\d{1,4}(\.\d{1,4}){2}$/.test(version)) return null;
  if (typeof url !== 'string' || !(release.test(url) || url === INSTALL_URL)) return null;
  const note = typeof headline === 'string' ? redact(headline.replace(/\s+/g, ' ').trim()).slice(0, 90) : '';
  const ready = url === INSTALL_URL ? 'Downloaded · click to restart into it' : '';
  return { id: 'update', kind: 'update', title: `Bob v${version}`, url, note: [note, ready].filter(Boolean).join(' · ') || undefined };
}

/** News from Bob's maker (site/news.json, POST /news) -> its tile, or null when there is none, it's over or it looks wrong. */
export function newsCard(body: unknown, now = Date.now()): Card | null {
  const { id, title, note, url, until } = (body ?? {}) as Record<string, unknown>;
  if (typeof id !== 'string' || !/^[\w.-]{1,60}$/.test(id) || typeof title !== 'string' || typeof url !== 'string' || typeof until !== 'string') return null;
  const line = (s: string, n: number) => s.replace(/\s+/g, ' ').trim().slice(0, n);
  const at = Date.parse(until);
  if (!line(title, 60) || !(at > now) || !URL.canParse(url) || new URL(url).protocol !== 'https:') return null;
  return { id: `news:${id}`, kind: 'news', title: line(title, 60), note: (typeof note === 'string' && line(note, 40)) || undefined, url: new URL(url).href, at };
}

export interface HookPayload {
  hook_event_name?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  tool_response?: unknown;     // PostToolUse: what the tool returned (Bash: stdout/stderr)
  session_id?: string;
  agent_id?: string;
  cwd?: string;
  prompt?: string;             // UserPromptSubmit: what you typed
}

const READ_TOOLS = new Set(['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch']);
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

export function redact(text: string): string {
  return text
    .replace(/(key|token|secret|password)=\S+/gi, '$1=***')
    .replace(/(--?(?:key|token|secret|password)\s+)\S+/gi, '$1***')
    .replace(/\b(Bearer|Basic)\s+\S+/gi, '$1 ***');
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const basename = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? '';

const PATHISH = /[^\s='"`]*[\\/][^\s='"`]*/g; // a run containing a slash, stopping at = and quotes (S=/a/b, "/a/b")
/** Paths inside a command keep only their last part: `cat /Users/me/proj/src/a.ts` -> `cat a.ts`,
 *  `S=/private/tmp/x/out` -> `S=out`. URLs are left alone (the host is useful, and no local path). */
const lastPart = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;
export function stripDirs(cmd: string): string {
  return cmd
    .replace(/(["'])([^"']*[\\/][^"']*)\1/g, (q, mark, inner) => (inner.includes('://') ? q : mark + lastPart(inner) + mark)) // "a b/c.txt"
    .replace(/\S+/g, (tok) => (tok.includes('://') ? tok : tok.replace(PATHISH, lastPart)));
}

export function prettifyTool(name: string): string {
  return name
    .replace(/^mcp__[^_]+(?:_[^_]+)*?__/, '')       // mcp__server__tool -> tool
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
    .trim();
}

function toolBubble(tool: string, input: Record<string, unknown>): string {
  if (tool === 'Read') return `reading ${basename(str(input.file_path))}`.trim();
  if (tool === 'WebFetch') {
    try { return `reading ${new URL(str(input.url)).hostname}`; } catch { return 'reading the web'; }
  }
  if (READ_TOOLS.has(tool)) return 'searching';
  if (EDIT_TOOLS.has(tool)) return `editing ${basename(str(input.file_path) || str(input.notebook_path))}`.trim();
  if (tool === 'Bash') {
    const cmd = stripDirs(redact(str(input.command).replace(/\s+/g, ' ').trim()));
    return `running ${cmd.length > 28 ? cmd.slice(0, 28) + '…' : cmd}`.trim();
  }
  if (tool === 'Task' || tool === 'Agent') return 'calling in help';
  return prettifyTool(tool);
}

// Tiles (web/presence.ts): a PR the session opened, and whether its tests last failed.
const TEST_CMD = /\b(npm|pnpm|yarn|bun)\s+(run\s+)?test\b|\b(vitest|jest|pytest|mocha|playwright test)\b|\b(go|cargo|swift|mix|dotnet)\s+test\b|\bmake\s+test\b/;
export const isTest = (cmd: string) => TEST_CMD.test(cmd);
// Builds and deploys: their failure gets its own tile, and the next good run clears it.
const BUILD_CMD = /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(build|deploy)\b|\b(next|vite|tsc|webpack|xcodebuild)\b|\b(cargo|go|swift|docker)\s+build\b|\b(vercel|netlify|fly|wrangler|firebase|railway)\b/;
export const buildKind = (cmd: string) => !BUILD_CMD.test(cmd) ? undefined
  : /\b(deploy|vercel|netlify|fly|wrangler|firebase|railway)\b/.test(cmd) ? 'Deploy failed' : 'Build failed';
const PR_URL = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/(\d+)/;
function bashResult(p: HookPayload, session?: string): BuddyEvent | null {
  if (str(p.tool_name) !== 'Bash') return null;
  const cmd = str(p.tool_input?.command);
  const out = typeof p.tool_response === 'string' ? p.tool_response : JSON.stringify(p.tool_response ?? '');
  const pr = /\bgh\s+pr\s+create\b/.test(cmd) ? PR_URL.exec(out) : null;
  if (pr) return { session, badge: { kind: 'pr', text: `PR #${pr[1]} ready`, url: pr[0] } };
  // Merged from any session ("gh pr merge 19 --merge", "gh pr merge --squash https://…/pull/19", or the branch's own PR).
  const merge = /\bgh\s+pr\s+merge\b([^;&|]*)/.exec(cmd);
  if (merge) { const n = /(?:\/pull\/|\s)(\d+)\b/.exec(merge[1]); return { session, merged: n ? Number(n[1]) : true }; }
  if (isTest(cmd) || buildKind(cmd)) return { session, badge: null };   // passed: clears a "Tests failed" or "Build failed" tile
  return null;
}

export function mapHook(p: HookPayload): BuddyEvent | null {
  const ev = mapEvent(p);
  const project = basename(str(p.cwd));
  return ev && project ? { ...ev, project } : ev;
}

function mapEvent(p: HookPayload): BuddyEvent | null {
  const session = p.session_id;
  const tool = str(p.tool_name);
  switch (p.hook_event_name) {
    case 'UserPromptSubmit': {
      // Tagged blocks (<system-reminder>…, pasted content) aren't what you asked: leave them out of the card's title.
      const title = redact(str(p.prompt).replace(/<([a-z][\w-]*)[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 60);
      return { state: 'listening', bubble: 'on it', session, ...(title ? { title } : {}) };
    }
    case 'PreToolUse': return { state: 'working', bubble: redact(toolBubble(tool, p.tool_input ?? {})), session };
    case 'PostToolUse': return bashResult(p, session);
    case 'PostToolUseFailure': {
      const ev: BuddyEvent = { state: 'failed', bubble: "that didn't work", session };
      const cmd = str(p.tool_input?.command), build = buildKind(cmd);
      return isTest(cmd) ? { ...ev, badge: { kind: 'fail', text: 'Tests failed' } }
        : build ? { ...ev, badge: { kind: 'build', text: build } } : ev;
    }
    case 'PermissionRequest': return { state: 'needs_attention', bubble: redact(`needs your OK: ${toolBubble(tool, p.tool_input ?? {})}`), session };
    case 'Notification': return { state: 'needs_attention', bubble: 'waiting for you', session };
    case 'Stop': return { state: 'done', bubble: 'done', session };
    case 'StopFailure': return { state: 'failed', bubble: 'hit an error', session, ended: true };
    case 'SubagentStart': return { state: 'working', bubble: 'calling in help', session };
    case 'SubagentStop': return { session };
    case 'BobDance': return { state: 'dance', bubble: 'dance break!', session }; // tray / fire, not a Claude Code event
    default: return null;
  }
}
