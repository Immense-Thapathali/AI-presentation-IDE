'use strict'

const { contextBridge, ipcRenderer } = require('electron')

function subscribe(channel, listener) {
  const receive = (_event, value) => listener(value)
  ipcRenderer.on(channel, receive)
  return () => ipcRenderer.removeListener(channel, receive)
}

contextBridge.exposeInMainWorld('paperOSDocuments', {
  open: () => ipcRenderer.invoke('documents:select-open'),
  save: () => ipcRenderer.invoke('documents:select-save'),
  onOpen: (listener) => {
    const dispose = subscribe('documents:open', listener)
    ipcRenderer.send('documents:ready')
    return dispose
  },
  onSave: (listener) => subscribe('documents:save', listener),
})
