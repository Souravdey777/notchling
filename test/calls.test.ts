import { describe, expect, it } from 'vitest';
import { CALL_APPS, meetingIn } from '../server/calls';

describe('calls', () => {
  it('recognises a meeting tab by its address, nothing else', () => {
    expect(meetingIn('https://meet.google.com/abc-defg-hij')).toBe('Google Meet');
    expect(meetingIn('https://meet.google.com/')).toBeUndefined();
    expect(meetingIn('https://meet.google.com/landing')).toBeUndefined();
    expect(meetingIn('http://meet.google.com/abc-defg-hij')).toBeUndefined();
    expect(meetingIn('https://meet.google.com.evil.net/abc-defg-hij')).toBeUndefined();
    expect(meetingIn('https://teams.microsoft.com/l/meetup-join/19%3ameeting')).toBe('Microsoft Teams');
    expect(meetingIn('https://teams.microsoft.com/_#/conversations')).toBeUndefined();
    expect(meetingIn('not a url')).toBeUndefined();
  });
  it('knows the call apps by bundle id', () => {
    expect(CALL_APPS['us.zoom.xos']).toBe('Zoom');
    expect(CALL_APPS['net.whatsapp.WhatsApp']).toBe('WhatsApp');
    expect(CALL_APPS['com.apple.FaceTime']).toBe('FaceTime');
  });
});
