// Exposes only window controls (and Windows voice typing) to the page (the title bar draws its own caption buttons).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('planeWindow', {
  minimize: () => ipcRenderer.invoke('win:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('win:toggle-maximize'),
  close: () => ipcRenderer.invoke('win:close'),
  state: () => ipcRenderer.invoke('win:state'),
  dictate: () => ipcRenderer.invoke('win:dictate'), // opens Windows voice typing (Win+H) into the focused field
  // notifications: a native banner (silent: the page plays Plane's own ping), a click opens that chat,
  // and a count on the taskbar icon while chats wait unread
  notify: {
    show: (n) => ipcRenderer.invoke('notify:show', { title: String(n?.title || ''), body: String(n?.body || ''), chat: String(n?.chat || ''), icon: String(n?.icon || '') }),
    badge: (count, icon) => ipcRenderer.send('notify:badge', { count: Number(count) || 0, icon: typeof icon === 'string' ? icon : '' }),
    onOpen: (fn) => { const h = (_e, chat) => fn(chat); ipcRenderer.on('notify:open', h); return () => ipcRenderer.removeListener('notify:open', h); },
  },
  onMaximized: (fn) => { const h = (_e, v) => fn(v); ipcRenderer.on('win:maximized', h); return () => ipcRenderer.removeListener('win:maximized', h); },
});
