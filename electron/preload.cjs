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
  getPortProfiles: () => ipcRenderer.invoke('sb:get-port-profiles'),
  addPortProfile: (payload) => ipcRenderer.invoke('sb:add-port-profile', payload),
  renamePortProfile: (payload) => ipcRenderer.invoke('sb:rename-port-profile', payload),
  removePortProfile: (payload) => ipcRenderer.invoke('sb:remove-port-profile', payload),
  setActivePortProfile: (payload) => ipcRenderer.invoke('sb:set-active-port-profile', payload),
  inspectPortFolder: (payload) => ipcRenderer.invoke('sb:inspect-port-folder', payload),
  browsePortFolder: () => ipcRenderer.invoke('sb:browse-port-folder'),
  readPortFolderFiles: (payload) => ipcRenderer.invoke('sb:read-port-folder-files', payload),
  exportToPortProfile: (payload) => ipcRenderer.invoke('sb:export-to-port-profile', payload),
  openPortFolder: (payload) => ipcRenderer.invoke('sb:open-port-folder', payload),
  getSupportedGames: () => ipcRenderer.invoke('sb:get-supported-games'),
  getXboxAccounts: () => ipcRenderer.invoke('sb:get-xbox-accounts'),
  selectXboxAccount: (payload) => ipcRenderer.invoke('sb:select-xbox-account', payload),
  saveXboxAccountLabel: (payload) => ipcRenderer.invoke('sb:save-xbox-account-label', payload),
  browseXboxSaveSource: (payload) => ipcRenderer.invoke('sb:browse-xbox-save-source', payload),
  locateOrOpenSaveGarage: (payload) => ipcRenderer.invoke('sb:locate-or-open-save-garage', payload),
  listXboxContainerSaves: (payload) => ipcRenderer.invoke('sb:list-xbox-container-saves', payload),
  pullXboxCloudSave: (payload) => ipcRenderer.invoke('sb:pull-xbox-cloud-save', payload),
  runXboxToPortPipeline: (payload) => ipcRenderer.invoke('sb:run-xbox-to-port-pipeline', payload),
  onXboxPipelineStatus: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('sb:xbox-pipeline-status', handler);
    return () => ipcRenderer.removeListener('sb:xbox-pipeline-status', handler);
  },
  checkForUpdates: () => ipcRenderer.invoke('sb:check-for-updates'),
  downloadAndApplyUpdate: (downloadUrl, assetName, targetTag) =>
    ipcRenderer.invoke('sb:download-and-apply-update', { downloadUrl, assetName, targetTag }),
  onUpdateStatus: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('sb:update-status', handler);
    return () => ipcRenderer.removeListener('sb:update-status', handler);
  },
});
