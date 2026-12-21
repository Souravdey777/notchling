// Meetings from any calendar that gives an iCal address: Google Calendar ("Secret address in iCal format"),
// Outlook.com / Microsoft 365 (Publish calendar -> ICS), iCloud (public calendar link). No sign-in, no API key:
// the private address you paste into ~/.bob/calendars.txt is the only thing Bob needs, and it stays on this PC.
// Covers what calendars actually send: time zones, all-day events, weekly/daily/monthly/yearly repeats with
// INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, EXDATE, moved or cancelled single occurrences (RECURRENCE-ID).
import fs from 'node:fs';
import path from 'node:path';

export interface CalEvent { uid: string; title: string; start: number; end: number; allDay: boolean; location?: string; notes?: string; url?: string }

interface Raw { [key: string]: { value: string; params: Record<string, string> }[] }

/** iCal text -> its VEVENTs, each a map of property -> values (unfolded, unescaped later). */
function blocks(text: string): Raw[] {
  const lines = text.replace(/\r\n[ \t]|\n[ \t]/g, '').split(/\r?\n/);
  const out: Raw[] = [];
  let cur: Raw | undefined, depth = 0;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = {}; depth = 0; continue; }
    if (!cur) continue;
    if (line.startsWith('BEGIN:')) { depth++; continue; }   // a VALARM inside the event
    if (line.startsWith('END:')) { if (depth) { depth--; continue; } if (line === 'END:VEVENT') { out.push(cur); cur = undefined; } continue; }
    if (depth) continue;
    const colon = line.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/);
    if (colon < 0) continue;
    const [name, ...params] = line.slice(0, colon).split(';');
    const p: Record<string, string> = {};
    for (const kv of params) { const i = kv.indexOf('='); if (i > 0) p[kv.slice(0, i).toUpperCase()] = kv.slice(i + 1).replace(/^"|"$/g, ''); }
    (cur[name.toUpperCase()] ??= []).push({ value: line.slice(colon + 1), params: p });
  }
  return out;
}

const unescape = (s: string) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');

/** Milliseconds the zone is ahead of UTC at that moment (Intl knows IANA zones; others fall back to local time). */
function offset(tz: string, at: number): number {
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    const p = Object.fromEntries(f.formatToParts(new Date(at)).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000;
  } catch { return -new Date(at).getTimezoneOffset() * 60_000; }
}
/** A wall-clock time in a zone -> ms since 1970. */
export function zoned(y: number, mo: number, d: number, h: number, mi: number, s: number, tz?: string): number {
  if (!tz) return new Date(y, mo, d, h, mi, s).getTime();   // floating: this computer's time
  const guess = Date.UTC(y, mo, d, h, mi, s);
  let t = guess - offset(tz, guess);
  t = guess - offset(tz, t);   // second pass lands right across a DST change
  return t;
}

/** A DTSTART/DTEND/EXDATE value -> ms, and whether it was a date with no time. */
function when(v: { value: string; params: Record<string, string> }): { t: number; allDay: boolean } | undefined {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(v.value.trim());
  if (!m) return;
  const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  if (!m[4]) return { t: new Date(y, mo, d).getTime(), allDay: true };
  const [h, mi, s] = [Number(m[4]), Number(m[5]), Number(m[6])];
  if (m[7]) return { t: Date.UTC(y, mo, d, h, mi, s), allDay: false };
  return { t: zoned(y, mo, d, h, mi, s, v.params.TZID), allDay: false };
}

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** Start times of a repeating event from its first start, up to `to` (wall-clock steps in its own zone). */
export function repeats(start: number, rule: string, tz: string | undefined, to: number, allDay = false): number[] {
  const r = Object.fromEntries(rule.split(';').map((kv) => kv.split('=')).map(([k, v]) => [k.toUpperCase(), v ?? '']));
  const freq = r.FREQ, interval = Math.max(1, Number(r.INTERVAL) || 1), count = Number(r.COUNT) || Infinity;
  const until = r.UNTIL ? when({ value: r.UNTIL, params: tz && !r.UNTIL.endsWith('Z') ? { TZID: tz } : {} })?.t ?? Infinity : Infinity;
  // Wall-clock parts of the first start, in the event's zone.
  const local = new Date(start + (tz && !allDay ? offset(tz, start) : 0));
  const get = (k: 'FullYear' | 'Month' | 'Date' | 'Hours' | 'Minutes' | 'Seconds' | 'Day') => (tz && !allDay ? (local as any)[`getUTC${k}`]() : (new Date(start) as any)[`get${k}`]());
  const [Y, M, D, h, mi, s] = [get('FullYear'), get('Month'), get('Date'), get('Hours'), get('Minutes'), get('Seconds')];
  const at = (y: number, mo: number, d: number) => (allDay ? new Date(y, mo, d).getTime() : zoned(y, mo, d, h, mi, s, tz));
  const byDay = (r.BYDAY ?? '').split(',').filter(Boolean).map((x: string) => ({ n: Number(x.slice(0, -2)) || 0, day: DAYS.indexOf(x.slice(-2)) }));
  const byMonthDay = (r.BYMONTHDAY ?? '').split(',').filter(Boolean).map(Number);
  const out: number[] = [];
  let made = 0;
  const take = (t: number) => {
    if (t < start || made >= count || t > until) return false;
    made++;
    if (t <= to) out.push(t);
    return true;
  };
  const daysIn = (y: number, mo: number) => new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  for (let i = 0; i < 5000 && made < count; i++) {
    let cands: [number, number, number][] = [];
    if (freq === 'DAILY') { const d = new Date(Date.UTC(Y, M, D + i * interval)); cands = [[d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]]; }
    else if (freq === 'WEEKLY') {
      const week0 = new Date(Date.UTC(Y, M, D - new Date(Date.UTC(Y, M, D)).getUTCDay() + i * 7 * interval));   // that week's Sunday
      const days = byDay.length ? byDay.map((b: { day: number }) => b.day) : [new Date(Date.UTC(Y, M, D)).getUTCDay()];
      cands = days.sort((a: number, b: number) => a - b).map((wd: number) => { const d = new Date(week0.getTime() + wd * 86_400_000); return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]; });
    } else if (freq === 'MONTHLY' || freq === 'YEARLY') {
      const months = freq === 'MONTHLY' ? [M + i * interval] : (r.BYMONTH ? r.BYMONTH.split(',').map((m: string) => Number(m) - 1 + (Y - Y + i * interval) * 12) : [M + i * interval * 12]);
      for (const mAbs of months) {
        const y = Y + Math.floor(mAbs / 12), mo = ((mAbs % 12) + 12) % 12, n = daysIn(y, mo);
        if (byDay.length) {
          for (const b of byDay) {
            const all = Array.from({ length: n }, (_, k) => k + 1).filter((d) => new Date(Date.UTC(y, mo, d)).getUTCDay() === b.day);
            const pick = b.n > 0 ? [all[b.n - 1]] : b.n < 0 ? [all[all.length + b.n]] : all;
            for (const d of pick) if (d) cands.push([y, mo, d]);
          }
        } else for (const md of byMonthDay.length ? byMonthDay : [D]) { const d = md < 0 ? n + md + 1 : md; if (d >= 1 && d <= n) cands.push([y, mo, d]); }
      }
      cands.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
    } else return [start].filter((t) => t <= to);
    let past = false;
    for (const [y, mo, d] of cands) { const t = at(y, mo, d); if (t > to || t > until) { past = true; continue; } take(t); }
    if (past && cands.every(([y, mo, d]) => at(y, mo, d) > to || at(y, mo, d) > until)) break;
  }
  return out;
}

/** Every occurrence starting in [from, to] (and all-day ones overlapping it), moved and cancelled ones applied. */
export function occurrences(text: string, from: number, to: number): CalEvent[] {
  const evs = blocks(text);
  const moved = new Map<string, Raw>();   // uid@original start -> the changed copy
  for (const e of evs) if (e['RECURRENCE-ID'] && e.UID) { const t = when(e['RECURRENCE-ID'][0]); if (t) moved.set(`${e.UID[0].value}@${t.t}`, e); }
  const out: CalEvent[] = [];
  const add = (e: Raw, start: number, allDay: boolean, length: number) => {
    if (e.STATUS?.[0]?.value.toUpperCase() === 'CANCELLED') return;
    const end = start + length;
    if (allDay ? end <= from || start > to : start < from || start > to) return;
    const text1 = (k: string) => (e[k]?.[0] ? unescape(e[k][0].value) : undefined);
    const conf = e['X-GOOGLE-CONFERENCE']?.[0]?.value;
    out.push({ uid: e.UID?.[0]?.value ?? '', title: text1('SUMMARY') ?? 'Meeting', start, end, allDay, location: text1('LOCATION'), notes: text1('DESCRIPTION'), url: conf ?? text1('URL') });
  };
  for (const e of evs) {
    if (!e.DTSTART) continue;
    const s = when(e.DTSTART[0]);
    if (!s) continue;
    const endAt = e.DTEND ? when(e.DTEND[0])?.t : undefined;
    const dur = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(e.DURATION?.[0]?.value ?? '');
    const length = endAt !== undefined ? endAt - s.t : dur ? ((Number(dur[1] ?? 0) * 7 + Number(dur[2] ?? 0)) * 86_400 + Number(dur[3] ?? 0) * 3600 + Number(dur[4] ?? 0) * 60 + Number(dur[5] ?? 0)) * 1000 : s.allDay ? 86_400_000 : 0;
    if (e['RECURRENCE-ID']) { add(e, s.t, s.allDay, length); continue; }   // a moved occurrence stands on its own
    if (!e.RRULE) { add(e, s.t, s.allDay, length); continue; }
    const tz = e.DTSTART[0].params.TZID;
    const ex = new Set((e.EXDATE ?? []).flatMap((x) => x.value.split(',').map((v) => when({ value: v, params: x.params })?.t)).filter((t): t is number => t !== undefined));
    for (const t of repeats(s.t, e.RRULE[0].value, tz, to, s.allDay)) {
      if (ex.has(t) || moved.has(`${e.UID?.[0]?.value}@${t}`)) continue;
      add(e, t, s.allDay, length);
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** The iCal addresses in ~/.bob/calendars.txt (one per line; # starts a comment) and BOB_CALENDARS. */
export function calendarUrls(home: string): string[] {
  let text = process.env.BOB_CALENDARS ?? '';
  try { text += '\n' + fs.readFileSync(path.join(home, 'calendars.txt'), 'utf8'); } catch { /* none yet */ }
  return [...new Set(text.split(/[\r\n,]+/).map((l) => l.replace(/#.*/, '').trim()).filter((l) => /^(https?|webcal):\/\//i.test(l)).map((l) => l.replace(/^webcal:/i, 'https:')))];
}

const cache = new Map<string, { at: number; text: string }>();
/** Events from [from, to] across every calendar. Each feed is fetched at most every 5 minutes. */
export async function upcoming(home: string, from: number, to: number): Promise<CalEvent[]> {
  const all: CalEvent[] = [];
  for (const url of calendarUrls(home)) {
    let c = cache.get(url);
    if (!c || Date.now() - c.at > 5 * 60_000) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
        if (res.ok) { c = { at: Date.now(), text: await res.text() }; cache.set(url, c); }
        else console.error(`[bob] calendar said ${res.status}`);
      } catch (e) { console.error('[bob] calendar unreachable:', e instanceof Error ? e.message : e); }
    }
    if (c) all.push(...occurrences(c.text, from, to));
  }
  return all.sort((a, b) => a.start - b.start);
}

/** An iCal address pasted into the chat ("connect my calendar https://…/basic.ics"), if the message holds one. */
export function calendarUrlIn(text: string): string | undefined {
  const m = /(?:webcal|https?):\/\/[^\s<>"']+/i.exec(text);
  if (!m) return;
  const url = m[0].replace(/[).,]+$/, '');
  return /\.ics(?:\?|$)|\/ical\/|\/calendar\/feeds?\/|caldav|icloud\.com\/published/i.test(url) ? url.replace(/^webcal:/i, 'https:') : undefined;
}

/** Saves it to ~/.bob/calendars.txt (once) and reads it, so you hear straight away whether it worked. */
export async function addCalendar(home: string, url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch(() => undefined);
  const text = res?.ok ? await res.text() : '';
  if (!/BEGIN:VCALENDAR/.test(text)) return res ? `That address didn't give me a calendar (${res.status}). Copy the "Secret address in iCal format" again?` : "I couldn't reach that calendar.";
  if (!calendarUrls(home).includes(url)) {
    fs.mkdirSync(home, { recursive: true });
    fs.appendFileSync(path.join(home, 'calendars.txt'), `${url}\n`);
  }
  cache.set(url, { at: Date.now(), text });
  const now = Date.now(), week = occurrences(text, now, now + 7 * 86_400_000).filter((e) => !e.allDay);
  const next = week[0];
  return `Calendar connected: ${week.length} meeting${week.length === 1 ? '' : 's'} in the next week.${next ? ` Next: ${next.title}, ${new Date(next.start).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}.` : ''} I'll remind you 5 minutes before each.`;
}
