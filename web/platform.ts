// Mac or PC: the island's words and key caps follow the computer it runs on (Bob started Mac-only).
export const WINDOWS = /Windows/i.test(navigator.userAgent), MAC = /Macintosh/i.test(navigator.userAgent);
export const LINUX = !WINDOWS && /Linux/i.test(navigator.userAgent);
/** "Mac", "PC": what the computer is called in the island's lines ("On your PC"). */
export const COMPUTER = MAC ? 'Mac' : 'PC';

/** Rewrites the Mac key caps and titles in the page for Windows and Linux: ⇧⌘Space -> Ctrl Shift Space, ↩ -> Enter. */
export function localizeKeys(root: ParentNode = document) {
  if (!WINDOWS && !LINUX) return;
  root.querySelectorAll('.talk, .stop').forEach((el) => {
    const caps = [...el.querySelectorAll('kbd')];
    if (caps.map((k) => k.textContent).join('') !== '⇧⌘Space') return;
    caps[0].textContent = 'Ctrl'; caps[1].textContent = 'Shift';
  });
  root.querySelectorAll('kbd').forEach((k) => { if (k.textContent === 'fn') k.replaceWith(...(LINUX ? ['Ctrl', 'Super', 'Space'] : ['Ctrl', 'Win']).map((c) => Object.assign(document.createElement('kbd'), { textContent: c }))); });   // hold to dictate
  root.querySelectorAll<HTMLElement>('[title*="⇧⌘Space"]').forEach((el) => { el.title = el.title.replace('⇧⌘Space', 'Ctrl+Shift+Space'); });
}
/** A key cap's text for this computer ("↩" is "Enter" on a PC). */
export const keyCap = (mac: string) => (WINDOWS || LINUX ? ({ '↩': 'Enter', '⌘': 'Ctrl', '⇧': 'Shift', '⌥': 'Alt' } as Record<string, string>)[mac] ?? mac : mac);
