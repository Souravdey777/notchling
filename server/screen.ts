// Reading the screen: its text and any QR codes, on this computer. macOS: Apple's Vision in his hands helper.
// Windows: Windows' own OCR in his hands helper (Windows.Media.Ocr), and QR codes found here with jsQR on the
// lossless screenshot it returns. Nothing leaves the machine; the screenshot is never written anywhere that stays.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import jsQR from 'jsqr';
import sharp from 'sharp';
import { act } from './hands.ts';

const run = promisify(execFile);
export interface ScreenText { text: string; codes: string[]; lines?: { text: string; x: number; y: number; w: number; h: number }[] }

/** Every QR code in a picture. jsQR reads one code and is thrown by two side by side (six finder squares), so it
 *  also looks at overlapping halves and quarters. */
export async function qrCodes(picture: Buffer): Promise<string[]> {
  const { data, info } = await sharp(picture).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, codes: string[] = [];
  const look = (fx: number, fy: number, fw: number, fh: number) => {
    const x0 = Math.floor(fx * W), y0 = Math.floor(fy * H), w = Math.min(W - x0, Math.ceil(fw * W)), h = Math.min(H - y0, Math.ceil(fh * H));
    const px = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) px.set(data.subarray(((y0 + y) * W + x0) * 4, ((y0 + y) * W + x0 + w) * 4), y * w * 4);
    const code = jsQR(px, w, h, { inversionAttempts: 'attemptBoth' });
    if (code?.data && !codes.includes(code.data)) codes.push(code.data);
  };
  look(0, 0, 1, 1);
  for (const [x, y, w, h] of [[0, 0, 0.6, 1], [0.4, 0, 0.6, 1], [0, 0, 1, 0.6], [0, 0.4, 1, 0.6],
    [0, 0, 0.6, 0.6], [0.4, 0, 0.6, 0.6], [0, 0.4, 0.6, 0.6], [0.4, 0.4, 0.6, 0.6]]) look(x, y, w, h);
  return codes;
}

/** The screen's text and QR codes. */
export async function readScreen(): Promise<ScreenText> {
  if (process.platform === 'win32' || process.platform === 'linux') {   // Linux: tesseract, in the helper
    const r = await act<{ text: string; png?: string; lines: ScreenText['lines'] }>('read', { png: true });
    const codes = r.png ? await qrCodes(Buffer.from(r.png, 'base64')).catch(() => []) : [];
    return { text: r.text ?? '', codes, lines: r.lines };
  }
  const file = path.join(os.tmpdir(), `bob-read-${process.pid}.png`);
  try {
    await run('screencapture', ['-x', '-t', 'png', '-m', file]);
    return await act<ScreenText>('read', { file });
  } finally { fs.rmSync(file, { force: true }); }
}
