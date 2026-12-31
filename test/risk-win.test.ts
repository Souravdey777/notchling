import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { check } from '../server/risk';
import { winOpenRisk, winTarget } from '../server/risk-win';

// A made-up PC, so these run on every computer: nothing here is on the disk but what the two lists say.
const home = 'C:\\Users\\bob-test';
const folders = [home, `${home}\\Documents`, `${home}\\Downloads`, `${home}\\Downloads\\tool`, `${home}\\OneDrive\\Work`, 'C:\\Windows'];
const files = [`${home}\\Downloads\\tool.bat`, `${home}\\Downloads\\report.exe`];

describe('opening things on Windows', () => {
  const missing = () => Object.assign(new Error('not there'), { code: 'ENOENT' });
  beforeAll(() => {
    vi.spyOn(fs.realpathSync, 'native').mockImplementation(() => { throw missing(); });
    vi.spyOn(fs, 'existsSync').mockImplementation((p) => files.includes(String(p)));
    vi.spyOn(fs, 'statSync').mockImplementation(((p: string) => {
      if (folders.some((f) => f.toLowerCase() === p.toLowerCase())) return { isDirectory: () => true };
      throw p.endsWith('locked.pdf') ? Object.assign(new Error('no'), { code: 'EPERM' }) : missing();
    }) as unknown as typeof fs.statSync);
  });
  afterAll(() => { vi.restoreAllMocks(); });
  const why = (target: string) => { const t = winTarget(target, home); return 'path' in t ? winOpenRisk(t.path, home) : undefined; };

  it.each([
    'notepad', 'Google Chrome', 'https://example.com/setup.exe', 'www.example.com/a.bat', 'mailto:ana@x.com',
    'Downloads', 'documents', '~', '~\\', '~/Documents', `"${home}\\Downloads"`, home.toUpperCase(), '~\\OneDrive\\Work',
    '~\\Documents\\cv.pdf', '~/Downloads/a b.DOCX', '~\\Downloads\\..\\Documents\\cv.pdf', '~\\Downloads\\version-1.2.zip',
    'file:///C:/Users/bob-test/Downloads/a%20b.pdf',
    '~\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Spotify.lnk',
  ])('opens %s without a question', (target) => expect(why(target)).toBeUndefined());

  it.each([
    '~\\Downloads\\setup.exe', '~/Downloads/SETUP.EXE', '~\\Downloads\\cv.pdf.exe', '~\\Documents\\x.bat', '~\\Documents\\x.ps1', '~\\Documents\\x.js',
    '~\\Downloads\\x.msi', '~\\Downloads\\x.reg', '~\\Downloads\\x.iso', '~\\Documents\\macros.xlsm', 'C:\\Windows\\System32\\cmd.exe',
    'file:///C:/Users/bob-test/Downloads/x%2Ebat',
    '~\\Downloads\\tool',     // a folder, but Windows runs tool.bat beside it
    '~\\Downloads\\report',   // report.exe
  ])('asks before %s, which can run something', (target) => expect(why(target)).toBe('It can run or install something.'));

  it.each([
    ['~\\Downloads\\x.lnk', "It's a shortcut, so it can open something else."],
    ['~\\Downloads\\x.url', "It's a shortcut, so it can open something else."],
    ['~\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Uninstall Spotify.lnk', "It's a shortcut, so it can open something else."],
    ['~\\Downloads\\x.bat.', 'Its name can hide what it is.'],
    ['~\\Downloads\\x.bat "', 'Its name can hide what it is.'],
    ['~\\Documents\\cv.pdf:x.exe', 'Its name can hide what it is.'],
    ['\\\\?\\C:\\Users\\bob-test\\Documents\\cv.pdf', 'Its name can hide what it is.'],
    ['\\\\server\\share\\cv.pdf', "It's on another computer."],
    ['//server/share/cv.pdf', "It's on another computer."],
    ['file://server/share/cv.pdf', "It's on another computer."],
    ['ms-settings:privacy', "It's a link that another program opens."],
    ['search-ms:query=x', "It's a link that another program opens."],
    ['shell:startup', "It's a link that another program opens."],
    ['~\\Documents\\x.unheard-of', "I don't know what opening that kind of file does."],
    ['~\\Documents\\noextension', "I don't know what opening that kind of file does."],
    ['~\\Documents\\locked.pdf', "I can't read it to check what it is."],
    ['C:\\Windows', "It's outside your usual folders."],
    ['~\\Documents Old\\cv.pdf', "It's outside your usual folders."],
    ['~\\Downloads\\..\\.ssh\\config.txt', "It's outside your usual folders."],
  ])('asks before %s', (target, reason) => expect(why(target)).toBe(reason));

  it('never looks at another computer, which would sign you in to it', () => {
    const calls = () => [fs.statSync, fs.existsSync, fs.realpathSync.native].flatMap((f) => vi.mocked(f as typeof fs.existsSync).mock.calls.map(([p]) => String(p)));
    why('\\\\server\\share\\cv.pdf');
    why('file://server/share/cv.pdf');
    expect(calls().filter((p) => p.includes('server'))).toEqual([]);
  });

  it('reads each kind of target', () => {
    expect(winTarget('movies', home)).toEqual({ path: `${home}\\Videos` });
    expect(winTarget('www.example.com', home)).toEqual({ url: 'https://www.example.com' });
    expect(winTarget(' "Paint" ', home)).toEqual({ app: 'Paint' });
    expect(winTarget('constructor', home)).toEqual({ app: 'constructor' });
  });
});

describe('the risk check with Windows apps', () => {
  it.each(['Windows PowerShell', 'pwsh', 'Command Prompt', 'Windows Command Processor', 'Git Bash'])('asks before Return in %s', (app) =>
    expect(check('key', { text: 'Return' }, { app }, 'del x')).toEqual({ ask: `Press Return in ${app}? I typed "del x".` }));

  it.runIf(process.platform === 'win32')('uses these rules on Windows', () => {
    expect(check('open', { target: '~\\Downloads\\bob-test-setup.exe' })).toEqual({ ask: 'Open ~\\Downloads\\bob-test-setup.exe? It can run or install something.' });
    expect(check('open', { target: 'Downloads' })).toEqual({ allow: true });
  });
});
