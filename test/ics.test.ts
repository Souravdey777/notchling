import { describe, expect, it } from 'vitest';
import { calendarUrlIn, calendarUrls, occurrences, repeats, zoned } from '../server/ics';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const cal = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flatMap((e) => ['BEGIN:VEVENT', ...e.trim().split('\n').map((l) => l.trim()), 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const utc = (s: string) => Date.parse(s);

describe('iCal meetings', () => {
  it('reads a one-off meeting in UTC, its call link and notes', () => {
    const text = cal(`UID:a
      DTSTART:20261221T093000Z
      DTEND:20261221T100000Z
      SUMMARY:Design review\\, round 2
      DESCRIPTION:Join: https://meet.google.com/abc-defg-hij
      BEGIN:VALARM
      SUMMARY:not the title
      END:VALARM`);
    const [e] = occurrences(text, utc('2026-12-21T00:00Z'), utc('2026-12-22T00:00Z'));
    expect(e).toMatchObject({ title: 'Design review, round 2', start: utc('2026-12-21T09:30Z'), end: utc('2026-12-21T10:00Z'), allDay: false });
    expect(e.notes).toContain('meet.google.com');
  });

  it('puts a time in its own zone, across a DST change', () => {
    expect(zoned(2026, 6, 1, 9, 0, 0, 'America/New_York')).toBe(utc('2026-07-01T13:00Z'));   // EDT
    expect(zoned(2026, 11, 1, 9, 0, 0, 'America/New_York')).toBe(utc('2026-12-01T14:00Z'));   // EST
    expect(zoned(2026, 11, 1, 9, 0, 0, 'Asia/Kolkata')).toBe(utc('2026-12-01T03:30Z'));
  });

  it('repeats weekly on given days, skipping EXDATE and a moved occurrence, honouring cancellation', () => {
    const text = cal(`UID:standup
      DTSTART;TZID=Asia/Kolkata:20261207T100000
      DTEND;TZID=Asia/Kolkata:20261207T101500
      RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR
      EXDATE;TZID=Asia/Kolkata:20261216T100000
      SUMMARY:Standup`, `UID:standup
      RECURRENCE-ID;TZID=Asia/Kolkata:20261218T100000
      DTSTART;TZID=Asia/Kolkata:20261218T120000
      DTEND;TZID=Asia/Kolkata:20261218T121500
      SUMMARY:Standup (moved)`, `UID:gone
      DTSTART:20261215T100000Z
      STATUS:CANCELLED
      SUMMARY:Cancelled thing`);
    const got = occurrences(text, utc('2026-12-14T00:00Z'), utc('2026-12-20T00:00Z')).map((e) => [e.title, new Date(e.start).toISOString()]);
    expect(got).toEqual([
      ['Standup', '2026-12-14T04:30:00.000Z'],          // Mon 10:00 IST
      ['Standup (moved)', '2026-12-18T06:30:00.000Z'],  // Fri moved to 12:00; Wed 16th excluded
    ]);
  });

  it('stops at COUNT and UNTIL, and finds the last Friday of a month', () => {
    const start = utc('2026-01-05T09:00Z');
    expect(repeats(start, 'FREQ=DAILY;COUNT=3', undefined, utc('2027-01-01T00:00Z')).length).toBe(3);
    expect(repeats(start, 'FREQ=DAILY;UNTIL=20260107T090000Z', 'UTC', utc('2027-01-01T00:00Z')).length).toBe(3);
    const fridays = repeats(utc('2026-01-30T15:00Z'), 'FREQ=MONTHLY;BYDAY=-1FR', 'UTC', utc('2026-04-30T00:00Z')).map((t) => new Date(t).toISOString().slice(0, 10));
    expect(fridays).toEqual(['2026-01-30', '2026-02-27', '2026-03-27', '2026-04-24']);
  });

  it('keeps all-day events apart, overlapping the window', () => {
    const text = cal(`UID:h
      DTSTART;VALUE=DATE:20261225
      DTEND;VALUE=DATE:20261226
      SUMMARY:Holiday`);
    const [e] = occurrences(text, new Date(2026, 11, 25, 12).getTime(), new Date(2026, 11, 25, 13).getTime());
    expect(e).toMatchObject({ title: 'Holiday', allDay: true });
  });

  it('spots a calendar address in a message, and reads them from calendars.txt', () => {
    expect(calendarUrlIn('connect my calendar https://calendar.google.com/calendar/ical/me%40gmail.com/private-abc/basic.ics')).toMatch(/basic\.ics$/);
    expect(calendarUrlIn('webcal://p01-caldav.icloud.com/published/2/xyz')).toMatch(/^https:/);
    expect(calendarUrlIn('open https://youtube.com')).toBeUndefined();
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-cal-'));
    fs.writeFileSync(path.join(home, 'calendars.txt'), '# comment\nhttps://a.example/x.ics\n\nhttps://a.example/x.ics  # again\nnot a url\n');
    expect(calendarUrls(home)).toEqual(['https://a.example/x.ics']);
    fs.rmSync(home, { recursive: true, force: true });
  });
});
