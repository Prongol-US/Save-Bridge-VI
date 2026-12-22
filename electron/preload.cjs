'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('saveBridgeDesktop', {
  isDesktop: true,
  getAppInfo: () => ipcRenderer.invoke('sb:get-app-info'),
  getConfig: () => ipcRenderer.invoke('sb:get-config'),
  updateConfig: (patch) => ipcRenderer.invoke('sb:update-config', patch),
  openBackupsFolder: () => ipcRenderer.invoke('sb:open-backups-folder'),
  openDataFolder: () => ipcRenderer.invoke('sb:open-data-folder'),
  listBackups: () => ipcRenderer.invoke('sb:list-backups'),
  saveBackupZip: (label, bytes) => ipcRenderer.invoke('sb:save-backup-zip', { label, bytes }),
  checkForUpdates: () => ipcRenderer.invoke('sb:check-for-updates'),
  downloadAndApplyUpdate: (downloadUrl, assetName) =>
    ipcRenderer.invoke('sb:download-and-apply-update', { downloadUrl, assetName }),
  onUpdateStatus: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('sb:update-status', handler);
    return () => ipcRenderer.removeListener('sb:update-status', handler);
  },
});
