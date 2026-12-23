// The only bridge from the page to the desktop shell: whether the pointer is over the island, and a focus
// request when you click it to type.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bobDesktop', {
  hover: (over) => ipcRenderer.send('hover', !!over),
  focus: () => ipcRenderer.send('focus'),
  // While his hands ask "may I?", Return and Esc answer it from any app.
  keys: (on) => ipcRenderer.send('keys', !!on),
  onKey: (cb) => ipcRenderer.on('key', (_e, k) => cb(String(k))),
  // The update tile, once the new version is downloaded (Windows, Linux): restart into it.
  installUpdate: () => ipcRenderer.send('install-update'),
  // While his hands work (Windows): the island stays out of his screenshots and lets his clicks through.
  working: (on) => ipcRenderer.send('working', !!on),
  platform: process.platform,
});
