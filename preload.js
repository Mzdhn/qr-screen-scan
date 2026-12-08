const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('qr', {
  // Panel
  scan: () => ipcRenderer.invoke('scan'),
  selectArea: () => ipcRenderer.invoke('select-area'),
  open: (text) => ipcRenderer.invoke('open', text),
  copy: (text) => ipcRenderer.invoke('copy', text),
  hide: () => ipcRenderer.invoke('hide'),
  getTheme: () => ipcRenderer.invoke('get-theme'),
  toggleTheme: () => ipcRenderer.invoke('toggle-theme'),
  onTheme: (cb) => ipcRenderer.on('theme', (_e, t) => cb(t)),
  getLang: () => ipcRenderer.invoke('get-lang'),
  toggleLang: () => ipcRenderer.invoke('toggle-lang'),
  onLang: (cb) => ipcRenderer.on('lang', (_e, l) => cb(l)),
  onResult: (cb) => ipcRenderer.on('scan-result', (_e, res) => cb(res)),
  getHistory: () => ipcRenderer.invoke('get-history'),
  clearHistory: () => ipcRenderer.invoke('clear-history'),
  onHistory: (cb) => ipcRenderer.on('history', (_e, h) => cb(h)),

  // On-screen picker
  onPickerData: (cb) => ipcRenderer.on('picker-data', (_e, d) => cb(d)),
  onPickerUpdate: (cb) => ipcRenderer.on('picker-update', (_e, d) => cb(d)),
  pickerChoose: (index) => ipcRenderer.invoke('picker-choose', index),
  pickerArea: (capture, rect) => ipcRenderer.invoke('picker-area', capture, rect),
  pickerCancel: () => ipcRenderer.invoke('picker-cancel'),
  pickerAct: (index, action) => ipcRenderer.invoke('picker-act', index, action),
  pickerClose: () => ipcRenderer.invoke('picker-close'),

  // Floating scan button
  onBubbleData: (cb) => ipcRenderer.on('bubble-data', (_e, d) => cb(d)),
  bubbleDragStart: () => ipcRenderer.send('bubble-drag-start'),
  bubbleDrag: () => ipcRenderer.send('bubble-drag'),
  bubbleDragEnd: () => ipcRenderer.send('bubble-drag-end'),
  bubbleMenu: () => ipcRenderer.send('bubble-menu'),
});
