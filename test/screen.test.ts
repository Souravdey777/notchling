import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { qrCodes } from '../server/screen';

describe('reading QR codes off the screen', () => {
  it('finds both codes when two are on screen', async () => {
    const codes = await qrCodes(fs.readFileSync(new URL('./fixtures/two-qr.png', import.meta.url)));
    expect(codes.sort()).toEqual(['WIFI:T:WPA;S:home;P:secret;;', 'https://example.com/bob'].sort());
  });
});
