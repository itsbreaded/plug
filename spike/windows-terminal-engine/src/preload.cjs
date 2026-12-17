'use strict';
const { contextBridge, ipcRenderer } = require('electron');

function on(channel, cb) {
  const listener = (_event, payload) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('spike', {
  info: () => ipcRenderer.invoke('spike:info'),
  startTerminal: (opts) => ipcRenderer.invoke('spike:start-terminal', opts),
  createTerminalOnly: (opts) => ipcRenderer.invoke('spike:create-terminal', opts),
  attachTerminal: (opts) => ipcRenderer.invoke('spike:attach-terminal', opts),
  sendInput: (bytes) => ipcRenderer.invoke('spike:send-input', bytes),
  sendReply: (bytes) => ipcRenderer.invoke('spike:send-reply', bytes),
  sendResize: (cols, rows) => ipcRenderer.invoke('spike:send-resize', { cols, rows }),
  sendFocus: (focused) => ipcRenderer.invoke('spike:send-focus', focused),
  sendFacts: (facts) => ipcRenderer.invoke('spike:send-facts', facts),
  credit: (n) => ipcRenderer.invoke('spike:credit', n),
  pasteClipboard: () => ipcRenderer.invoke('spike:paste-clipboard'),
  setPastePath: (p) => ipcRenderer.invoke('spike:set-paste-path', p),
  setOsClipboardImageFile: (file) => ipcRenderer.invoke('spike:set-os-clipboard-image-file', file),
  setOsClipboardText: (text) => ipcRenderer.invoke('spike:set-os-clipboard-text', text),
  restoreOsClipboard: () => ipcRenderer.invoke('spike:restore-os-clipboard'),
  setClipboardImageFile: (file) => ipcRenderer.invoke('spike:set-clipboard-image-file', file),
  setClipboardText: (text) => ipcRenderer.invoke('spike:set-clipboard-text', text),
  clipboardSummary: () => ipcRenderer.invoke('spike:clipboard-summary'),
  hostLog: (entry) => ipcRenderer.invoke('spike:log', entry),
  getLogs: () => ipcRenderer.invoke('spike:logs'),
  metrics: () => ipcRenderer.invoke('spike:metrics'),
  writeClipboardImage: (file) => ipcRenderer.invoke('spike:write-clipboard-image', file),
  reattach: (opts) => ipcRenderer.invoke('spike:reattach', opts),
  detach: () => ipcRenderer.invoke('spike:detach'),
  noteFocus: (focused) => ipcRenderer.invoke('spike:note-focus', focused),
  onCoreData: (cb) => on('spike:core-data', cb),
  onCoreClose: (cb) => on('spike:core-close', cb),
  onCoreResize: (cb) => on('spike:core-resize', cb),
  onCoreSizeControl: (cb) => on('spike:core-size-control', cb),
});
