import { contextBridge, ipcRenderer } from 'electron';
import type { Command } from '../shared/contracts.js';
contextBridge.exposeInMainWorld('iamaster', {
  command: (command: Command) => ipcRenderer.invoke('iamaster:command', command),
  onChange: (listener: () => void) => {
    const callback = () => listener();
    ipcRenderer.on('iamaster:change', callback);
    return () => ipcRenderer.removeListener('iamaster:change', callback);
  },
});
