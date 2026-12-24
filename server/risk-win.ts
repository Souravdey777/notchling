// What `open` opens on Windows, and when that needs your yes: the Windows half of risk.ts. Windows has no
// executable bit. The extension decides what runs, and any program can claim one, so only known documents pass.
// path.win32 throughout, so the rules are tested on every computer.
import fs from 'node:fs';
import { win32 as path } from 'node:path';
import { fileURLToPath } from 'node:url';

const FOLDERS: Record<string, string> = { desktop: 'Desktop', documents: 'Documents', downloads: 'Downloads', pictures: 'Pictures', music: 'Music', videos: 'Videos', movies: 'Videos' };
const set = (exts: string) => new Set(exts.split(' ').map((e) => `.${e}`));
// Programs, scripts, installers, settings and disk images, and Office files that can carry macros.
const RUNS = set('exe com scr pif bat cmd ps1 psm1 psd1 ps1xml psc1 vbs vbe vb js jse ws wsf wsh wsc sct hta msi msp mst msix msixbundle appx appxbundle appinstaller '
  + 'application appref-ms gadget cpl msc dll ocx sys drv inf reg jar jnlp py pyw pyz pyzw rb pl php sh bash chm hlp diagcab diagcfg diagpkg settingcontent-ms theme themepack '
  + 'deskthemepack rdp iso img vhd vhdx wsb xll xla xlam doc dot docm dotm xls xlt xlsm xltm xlsb ppt pot pps pptm potm ppsm ppam ppa sldm mdb accdb accde ade adp one iqy slk '
  + 'app command tool terminal workflow pkg mpkg dmg');   // the Mac's own: they do nothing here, but get the same question
const LINKS = set('lnk url website library-ms search-ms searchconnector-ms scf');
const DOCUMENTS = set('pdf txt md log csv tsv json xml yaml yml ini rtf docx dotx xlsx xltx pptx potx ppsx odt ods odp epub html htm '
  + 'png jpg jpeg jfif gif bmp webp tif tiff heic heif avif svg ico psd mp3 m4a wav flac ogg opus aac wma mp4 m4v mov mkv webm avi wmv srt vtt ics vcf eml zip 7z rar tar gz');

const REMOTE = /^[\\/]{2}/;
const LINK = /^[a-z][a-z0-9+.-]+:/i;   // two letters or more: C: is a drive
/** Every link, `..` and short name (SETUP~1) followed. Never for another computer: only looking there signs you in to it. */
const real = (p: string) => { if (REMOTE.test(p)) return p; try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };

/** openTarget() for Windows. Other links (ms-settings:, search-ms:) come back as a path, unchanged, so checkPath() asks. */
export function winTarget(target: string, home: string): { url: string } | { path: string } | { app: string } {
  const t = target.trim().replace(/^["']|["']$/g, '');
  if (/^(https?|mailto):/i.test(t)) return { url: t };
  if (/^www\./i.test(t)) return { url: `https://${t}` };
  if (/^file:/i.test(t)) try { return { path: real(fileURLToPath(t, { windows: true })) }; } catch { return { path: t }; }
  if (LINK.test(t)) return { path: t };
  const folder = Object.hasOwn(FOLDERS, t.toLowerCase()) && FOLDERS[t.toLowerCase()];
  if (folder) return { path: real(path.join(home, folder)) };
  if (t === '~' || /[\\/]|^[a-z]:/i.test(t)) return { path: real(t.replace(/^~(?=[\\/]|$)/, () => home)) };
  return { app: t };
}

/** openRisk() for Windows: why opening this needs your yes, or nothing for an ordinary document, folder or installed app. */
export function winOpenRisk(p: string, home: string): string | undefined {
  if (LINK.test(p)) return "It's a link that another program opens.";
  if (/^[\\/]{2}[?.][\\/]/.test(p)) return 'Its name can hide what it is.';
  if (REMOTE.test(p)) return "It's on another computer.";
  // Windows drops dots and spaces at the end (x.bat. runs x.bat), and a colon names a hidden part of a file.
  if (p.slice(2).includes(':') || p.split(/[\\/]/).some((part) => /[. ]$/.test(part))) return 'Its name can hide what it is.';

  const inside = (dirs: string[]) => dirs.some((d) => `${p}\\`.toLowerCase().startsWith(`${real(d)}\\`.toLowerCase()));
  const ext = path.extname(p).toLowerCase();
  // An installed app is a shortcut in the Start menu, where its uninstaller often is too.
  if (ext === '.lnk' && !/install|setup|remove/i.test(path.basename(p)) && inside([
    path.join(home, 'AppData\\Roaming\\Microsoft\\Windows\\Start Menu'), path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'Microsoft\\Windows\\Start Menu')])) return;
  if (RUNS.has(ext)) return 'It can run or install something.';
  if (LINKS.has(ext)) return "It's a shortcut, so it can open something else.";
  // Asked for "tool", Windows runs tool.exe or tool.bat beside it, even when "tool" is a folder.
  if (['.com', '.exe', '.bat', '.cmd', '.pif', '.lnk'].some((e) => fs.existsSync(p + e))) return 'It can run or install something.';
  let folder = false;
  try { folder = fs.statSync(p).isDirectory(); }
  catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return "I can't read it to check what it is."; }
  if (!folder && !DOCUMENTS.has(ext)) return "I don't know what opening that kind of file does.";
  if (p.toLowerCase() === real(home).toLowerCase() || inside([...Object.values(FOLDERS), 'OneDrive', 'Public'].map((n) => path.join(home, n)))) return;
  return "It's outside your usual folders.";
}
