'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function invoke(channel, payload) {
  return ipcRenderer.invoke(channel, payload);
}

function subscribe(channel, callback) {
  const listener = (_event, value) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api = {
  info: () => invoke('app:info'),
  bootstrap: () => invoke('app:bootstrap'),
  ready: () => invoke('app:renderer-ready'),
  relaunch: () => invoke('app:relaunch'),
  openExternal: (url) => invoke('app:open-external', url),
  openDataFolder: () => invoke('data:open-folder'),
  exportData: () => invoke('data:export'),
  chooseImage: (kind) => invoke('dialog:choose-image', kind),
  settings: {
    update: (patch) => invoke('settings:update', patch),
    setSecret: (name, value) => invoke('secrets:set', { name, value }),
    clearSecret: (name) => invoke('secrets:clear', name)
  },
  profiles: {
    add: (profile) => invoke('profiles:add', profile),
    update: (id, patch) => invoke('profiles:update', { id, patch }),
    remove: (id) => invoke('profiles:remove', id),
    switch: (id) => invoke('profiles:switch', id)
  },
  accounts: {
    add: (account) => invoke('accounts:add', account),
    update: (id, patch) => invoke('accounts:update', { id, patch }),
    remove: (id) => invoke('accounts:remove', id),
    test: (payload) => invoke('accounts:test', payload),
    providers: () => invoke('accounts:providers')
  },
  mail: {
    folders: (accountId) => invoke('mail:folders', accountId),
    list: (payload) => invoke('mail:list', payload),
    message: (payload) => invoke('mail:message', payload),
    action: (payload) => invoke('mail:action', payload),
    send: (payload) => invoke('mail:send', payload),
    draft: (payload) => invoke('mail:draft', payload),
    pickAttachments: () => invoke('mail:pick-attachments'),
    saveAttachment: (payload) => invoke('mail:save-attachment', payload)
  },
  ai: {
    chat: (payload) => invoke('ai:chat', payload),
    status: () => invoke('ai:status'),
    test: () => invoke('ai:test'),
    command: (payload) => invoke('ai:command', payload)
  },
  updates: {
    state: () => invoke('updater:state'),
    check: () => invoke('updater:check'),
    download: () => invoke('updater:download'),
    cancel: () => invoke('updater:cancel'),
    install: () => invoke('updater:install'),
    openRelease: () => invoke('updater:open-release')
  },
  web: {
    status: () => invoke('web:status'),
    restart: () => invoke('web:restart'),
    open: () => invoke('web:open'),
    regenerateToken: () => invoke('web:regenerate-token')
  },
  window: {
    minimize: () => invoke('window:minimize'),
    toggleMaximize: () => invoke('window:toggle-maximize'),
    close: () => invoke('window:close'),
    isMaximized: () => invoke('window:is-maximized')
  },
  onUpdate: (callback) => subscribe('updater:state', callback),
  onMaximizeChange: (callback) => subscribe('window:maximized', callback),
  onMenuAction: (callback) => subscribe('app:menu-action', callback)
};

contextBridge.exposeInMainWorld('xshezz', api);
