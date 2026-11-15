const { contextBridge, ipcRenderer } = require('electron');
// Pont `window.launcher` : seules ces actions existent côté interface ; chacune est revérifiée par le processus principal (trusted()).
const call = channel => (...args) => ipcRenderer.invoke(channel, ...args);
contextBridge.exposeInMainWorld('launcher', {
  state: call('launcher:state'),
  detect: call('launcher:detect'),
  chooseGame: call('launcher:chooseGame'),
  selectServer: call('launcher:selectServer'),
  launch: call('launcher:launch'),
  update: call('launcher:update'),
  windowControl: call('launcher:window'),
  signIn: call('launcher:signIn'),
  me: call('launcher:me'),
  players: call('launcher:players'),
  signOut: call('launcher:signOut'),
  cancelLogin: call('launcher:cancelLogin'),
  openExternal: call('launcher:openExternal'),
  getSettings: call('launcher:settings:get'),
  saveSettings: call('launcher:settings:save'),
  directServers: call('launcher:directServers'),
  onState: callback => { const listener = (_event, state) => callback(state); ipcRenderer.on('launcher:status', listener); return () => ipcRenderer.removeListener('launcher:status', listener); },
  onNavigate: callback => { const listener = (_event, route) => callback(route); ipcRenderer.on('launcher:navigate', listener); return () => ipcRenderer.removeListener('launcher:navigate', listener); },
});
