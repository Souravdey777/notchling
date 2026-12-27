// The only bridge from the page to the desktop shell: whether the pointer is over the island, and a focus
// request when you click it to type.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bobDesktop', {
  hover: (over) => ipcRenderer.send('hover', !!over),
  focus: () => ipcRenderer.send('focus'),
  brain: (id) => ipcRenderer.send('brain', String(id)),   // picked on the island: remember it
  // While his hands ask "may I?", Return and Esc answer it from any app.
  keys: (on) => ipcRenderer.send('keys', !!on),
  onKey: (cb) => ipcRenderer.on('key', (_e, k) => cb(String(k))),
});
