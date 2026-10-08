const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('converterApi', {
  formats: () => ipcRenderer.invoke('prototype:formats'),
  open: format => ipcRenderer.invoke('prototype:open', format)
});
