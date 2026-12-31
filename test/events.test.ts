import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { mapHook, newsCard, prettifyTool, redact, releaseUrl, stripDirs, updateCard } from '../server/events';

const pre = (tool_name: string, tool_input: Record<string, unknown>) =>
  mapHook({ hook_event_name: 'PreToolUse', tool_name, tool_input, session_id: 's1' });

describe('mapHook', () => {
  it('maps tools to states with basename-only bubbles', () => {
    expect(pre('Read', { file_path: '/Users/me/secret/proj/src/Header.tsx' })).toEqual({ state: 'working', bubble: 'reading Header.tsx', session: 's1' });
    expect(pre('Grep', { pattern: 'x' })?.bubble).toBe('searching');
    expect(pre('Edit', { file_path: '/a/b/Header.tsx' })).toMatchObject({ state: 'working', bubble: 'editing Header.tsx' });
    expect(pre('Bash', { command: 'npm test' })).toMatchObject({ state: 'working', bubble: 'running npm test' });
    expect(pre('Agent', {})).toMatchObject({ state: 'working', bubble: 'calling in help' });
    expect(pre('mcp__github__create_pull_request', {})).toMatchObject({ state: 'working', bubble: 'create pull request' });
    expect(pre('WebFetch', { url: 'https://example.com/a?token=x' })?.bubble).toBe('reading example.com');
  });

  it('truncates commands after redacting secrets', () => {
    const b = pre('Bash', { command: 'API_TOKEN=abc123 curl https://example.com/very/long/path' })!.bubble!;
    expect(b).not.toContain('abc123');
    expect(b).toBe('running API_TOKEN=*** curl https://e…');
  });

  it('maps lifecycle events', () => {
    expect(mapHook({ hook_event_name: 'UserPromptSubmit' })?.state).toBe('listening');
    expect(mapHook({ hook_event_name: 'PostToolUseFailure' })?.state).toBe('failed');
    expect(mapHook({ hook_event_name: 'PermissionRequest' })?.state).toBe('needs_attention');
    expect(mapHook({ hook_event_name: 'Notification' })?.state).toBe('needs_attention');
    expect(mapHook({ hook_event_name: 'Stop' })?.state).toBe('done');
    expect(mapHook({ hook_event_name: 'StopFailure' })).toMatchObject({ state: 'failed', ended: true });
    expect(mapHook({ hook_event_name: 'PostToolUseFailure' })?.ended).toBeUndefined();   // one tool failing doesn't end the turn
    expect(mapHook({ hook_event_name: 'SubagentStart', agent_id: 'a1' })).toMatchObject({ state: 'working', bubble: 'calling in help' });
    expect(mapHook({ hook_event_name: 'SubagentStop', agent_id: 'a1' })).toEqual({ session: undefined });
    expect(mapHook({ hook_event_name: 'SessionStart' })).toBeNull();
    expect(mapHook({ hook_event_name: 'BobDance' })?.state).toBe('dance');
  });

  it('says what a permission request is for, redacted', () => {
    expect(mapHook({ hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'rm -rf dist --token abc' } })?.bubble)
      .toBe('needs your OK: running rm -rf dist --token ***');
    expect(mapHook({ hook_event_name: 'Notification' })?.bubble).toBe('waiting for you');
  });

  it('adds the project folder name only, never the path', () => {
    expect(mapHook({ hook_event_name: 'Stop', cwd: '/Users/me/secret/Bob' })?.project).toBe('Bob');
    expect(mapHook({ hook_event_name: 'Stop' })).not.toHaveProperty('project');
  });
});

describe('stripDirs', () => {
  it('keeps only the last part of paths in commands', () => {
    expect(stripDirs('cat /Users/me/secret/proj/src/Header.tsx')).toBe('cat Header.tsx');
    expect(stripDirs('S=/private/tmp/claude-501/x/scratchpad; cd ~/work/app/')).toBe('S=scratchpad; cd app');
    expect(stripDirs('node scripts/demo.ts "./a b/c.txt"')).toBe('node demo.ts "c.txt"');
    expect(stripDirs('curl https://example.com/api/v1 2>&1')).toBe('curl https://example.com/api/v1 2>&1');
    expect(stripDirs('ls / && echo hi')).toBe('ls / && echo hi');
  });
  it('shows up in the running bubble', () => {
    expect(pre('Bash', { command: 'S=/private/tmp/claude-501/-Users-me/scratchpad; ls' })?.bubble).toBe('running S=scratchpad; ls');
  });
});

describe('redact', () => {
  it('strips secret-looking values', () => {
    expect(redact('password=hunter2 ok')).toBe('password=*** ok');
    expect(redact('--token abc def')).toBe('--token *** def');
    expect(redact('Authorization: Bearer xyz')).toBe('Authorization: Bearer ***');
  });
  it('prettifies tool names', () => expect(prettifyTool('TodoWrite')).toBe('todo write'));
});

describe('tiles from Bash results', () => {
  const bash = (command: string, extra: object = {}) => ({ tool_name: 'Bash', tool_input: { command }, session_id: 's', ...extra });
  it('spots a PR the session opened', () => {
    const ev = mapHook({ hook_event_name: 'PostToolUse', ...bash('gh pr create --fill'),
      tool_response: { stdout: 'https://github.com/acme/api/pull/42\n' } });
    expect(ev?.badge).toEqual({ kind: 'pr', text: 'PR #42 ready', url: 'https://github.com/acme/api/pull/42' });
    expect(ev?.state).toBeUndefined();   // a tile only: the island stays quiet
  });
  it('spots a merged PR, by number, URL or the branch', () => {
    const merged = (cmd: string) => mapHook({ hook_event_name: 'PostToolUse', ...bash(cmd) })?.merged;
    expect(merged('gh pr merge 19 --merge')).toBe(19);
    expect(merged('gh pr merge --squash 7 && gh pr view 7')).toBe(7);
    expect(merged('gh pr merge https://github.com/acme/api/pull/42 --merge')).toBe(42);
    expect(merged('gh pr merge --merge')).toBe(true);
    expect(merged('gh pr view 19')).toBeUndefined();
  });
  it('marks failing tests, and clears them when they pass', () => {
    expect(mapHook({ hook_event_name: 'PostToolUseFailure', ...bash('npm test') })?.badge).toEqual({ kind: 'fail', text: 'Tests failed' });
    expect(mapHook({ hook_event_name: 'PostToolUseFailure', ...bash('ls nope') })?.badge).toBeUndefined();
    expect(mapHook({ hook_event_name: 'PostToolUse', ...bash('npx vitest run') })?.badge).toBeNull();
    expect(mapHook({ hook_event_name: 'PostToolUse', ...bash('ls') })).toBeNull();
  });

  it('names a session by its prompt, redacted and short', () => {
    expect(mapHook({ hook_event_name: 'UserPromptSubmit', prompt: '  fix the\n login bug ' })?.title).toBe('fix the login bug');
    expect(mapHook({ hook_event_name: 'UserPromptSubmit', prompt: 'x'.repeat(200) })?.title).toHaveLength(60);
    expect(mapHook({ hook_event_name: 'UserPromptSubmit' })?.title).toBeUndefined();
  });

  it('gives a failing build or deploy its own tile, and a good run clears it', () => {
    const bash = (command: string) => ({ tool_name: 'Bash', tool_input: { command }, session_id: 's' });
    expect(mapHook({ hook_event_name: 'PostToolUseFailure', ...bash('npm run build') })?.badge).toEqual({ kind: 'build', text: 'Build failed' });
    expect(mapHook({ hook_event_name: 'PostToolUseFailure', ...bash('vercel --prod') })?.badge).toEqual({ kind: 'build', text: 'Deploy failed' });
    expect(mapHook({ hook_event_name: 'PostToolUse', ...bash('npm run build') })?.badge).toBeNull();
    expect(mapHook({ hook_event_name: 'PostToolUseFailure', ...bash('ls') })?.badge).toBeUndefined();
  });
});

describe('updateCard', () => {
  const dmg = 'https://github.com/Souravdey777/notchling/releases/download/v0.0.3/Bob-the-Notchling-0.0.3-arm64.dmg';
  it('makes the update tile from the tray news', () => {
    expect(updateCard({ version: '0.0.3', url: dmg, headline: '  Watches  Codex too ' }))
      .toEqual({ id: 'update', kind: 'update', title: 'Bob v0.0.3', url: dmg, note: 'Watches Codex too' });
    expect(updateCard({ version: '0.0.3', url: 'https://github.com/Souravdey777/notchling/releases/tag/v0.0.3' })?.note).toBeUndefined();
  });
  it('opens only Bob\'s own releases', () => {
    expect(updateCard({ version: '0.0.3', url: 'https://evil.example/Bob.dmg' })).toBeNull();
    expect(updateCard({ version: '0.0.3', url: 'https://github.com/someone/bob-the-notchling/releases/download/v1/x.dmg' })).toBeNull();
    expect(updateCard({ version: '1; rm -rf', url: dmg })).toBeNull();
    expect(updateCard(null)).toBeNull();
  });

  it('takes installers for Windows and Linux, a downloaded update, and a fork named in package.json', () => {
    const exe = 'https://github.com/Souravdey777/notchling/releases/download/v0.0.4/Bob-the-Notchling-0.0.4-Setup.exe';
    expect(updateCard({ version: '0.0.4', url: exe })?.url).toBe(exe);
    expect(updateCard({ version: '0.0.4', url: 'bob:install' })?.note).toMatch(/restart/);
    const fork = 'https://github.com/someone/notchling/releases/tag/v0.0.4';
    expect(updateCard({ version: '0.0.4', url: fork })).toBeNull();
    expect(updateCard({ version: '0.0.4', url: fork }, releaseUrl('someone/notchling'))?.url).toBe(fork);
  });
});

describe('newsCard', () => {
  const now = Date.parse('2026-12-24T00:00:00Z');
  const news = { id: 'a', title: ' Bob is  up ', note: 'Upvote', url: 'https://peerlist.io/x', until: '2026-12-25T00:00:00Z' };
  it('makes a tile until the news is over', () => {
    expect(newsCard(news, now)).toEqual({ id: 'news:a', kind: 'news', title: 'Bob is up', note: 'Upvote', url: 'https://peerlist.io/x', at: Date.parse(news.until) });
    expect(newsCard(news, now + 2 * 86_400_000)).toBeNull();
  });
  it('refuses anything but a dated https link', () => {
    for (const bad of [{ url: 'http://x.io' }, { url: 'file:///etc/passwd' }, { url: 'nope' }, { until: 'soon' }, { until: undefined }, { title: ' ' }, { id: 'a b' }]) {
      expect(newsCard({ ...news, ...bad }, now)).toBeNull();
    }
    expect(newsCard({}, now)).toBeNull();
    expect(newsCard(null, now)).toBeNull();
  });
  it('accepts the news.json on the site, or an empty one', () => {
    const live = JSON.parse(fs.readFileSync(new URL('../site/news.json', import.meta.url), 'utf8'));
    if (Object.keys(live).length) expect(newsCard(live, Date.parse(live.until) - 1)).not.toBeNull();
  });
});
