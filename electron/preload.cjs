// The only bridge from the page to the desktop shell: whether the pointer is over the island, and a focus
// request when you click it to type, and the update tile's restart.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bobDesktop', {
  hover: (over) => ipcRenderer.send('hover', !!over),
  focus: () => ipcRenderer.send('focus'),
  update: () => ipcRenderer.send('update'),   // the update tile: restart into the new version
  // While his hands ask "may I?", Return and Esc answer it from any app.
  keys: (on) => ipcRenderer.send('keys', !!on),
  onKey: (cb) => ipcRenderer.on('key', (_e, k) => cb(String(k))),
});
