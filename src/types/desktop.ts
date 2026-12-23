export interface DesktopAppInfo {
  name: string;
  version: string;
  rawVersion?: string;
  versionSource?: 'build-meta.json' | 'package.json';
  builtAt?: string | null;
  executablePath?: string;
  execProcessPath?: string;
  lastInstalledTag?: string | null;
  lastSwapFailed?: boolean;
  lastSwapError?: string | null;
  dataDir: string;
  backupsDir: string;
  configFile: string;
  logFile: string;
  githubRepo: string;
  releasesUrl: string;
  isPackaged: boolean;
}

export interface PortProfile {
  id: string;
  name: string;
  folderPath: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface DetectedPortSave {
  id: string;
  name: string;
  relativePath: string;
  fullPath: string;
  kind: 'container' | 'file' | 'archive';
  size: number;
  modifiedAt: string;
  modifiedMs: number;
  version?: string;
  fileCount?: number;
  slotCount?: number;
}

export interface PortFolderInspection {
  exists: boolean;
  folderPath: string;
  foundSaves: DetectedPortSave[];
  recommendedReference: DetectedPortSave | null;
  containerRootName: string | null;
  containerSlotCount: number;
  containerFileCount: number;
  hasExistingFiles: boolean;
  error: string | null;
}

export interface PortFolderReadResult {
  ok: boolean;
  mode: 'container' | 'archive' | 'none';
  rootName: string | null;
  files: Array<{
    relativePath: string;
    name: string;
    size: number;
    modifiedMs: number;
    data: Uint8Array;
  }>;
  archiveName: string | null;
  archiveData: Uint8Array | null;
  error: string | null;
}

export interface PortExportEntry {
  relativePath: string;
  kind: 'file' | 'empty-dir';
  data?: Uint8Array;
}

export interface PortProfileExportResult {
  ok: boolean;
  profile: PortProfile;
  profiles: PortProfile[];
  fileCount: number;
  totalBytes: number;
  backupName: string | null;
  backupKind: 'zip' | 'folder' | null;
}

export interface DesktopConfig {
  last_backup: string | null;
  auto_backup: boolean;
  lastInstalledTag?: string | null;
  portProfiles?: PortProfile[];
  activePortProfileId?: string | null;
  selectedXboxAccountId?: string | null;
  xboxAccountLabels?: Record<string, string>;
  selectedGameId?: string;
  saveGaragePath?: string | null;
}

export interface XboxAccountInfo {
  id: string;
  gamertag: string;
  xuid: string;
  source: string;
  wgsPaths: string[];
  packageCount: number;
}

export interface XboxDetectedContainer {
  id: string;
  label: string;
  packageName: string;
  folderName: string;
  path: string;
  fileCount: number;
  newestMs: number;
  modifiedAt: string | null;
  hasContainersIndex: boolean;
  isHintMatch: boolean;
  accountId: string | null;
}

export interface XboxSaveItem {
  id: string;
  name: string;
  relativePath: string;
  kind: 'folder' | 'file';
  fileCount: number;
  totalBytes: number;
  modifiedMs: number;
  modifiedAt: string | null;
  containerPath?: string;
  sourceLabel?: string;
  isMetadata?: boolean;
}

export interface XboxContainerSavesResult {
  ok: boolean;
  sourcePath: string | null;
  sourceKind: 'wgs-container' | 'manual-folder' | 'manual-zip' | 'manual-file' | 'none';
  hasContainersIndex: boolean;
  saves: XboxSaveItem[];
  archiveName?: string | null;
  archiveData?: Uint8Array | null;
  error?: string | null;
}

export interface XboxAccountsResult {
  accounts: XboxAccountInfo[];
  containers: XboxDetectedContainer[];
  xboxAccountLabels?: Record<string, string>;
  xboxAppDetected: boolean;
  selectedAccountId: string | null;
  selectedGameId: string;
  saveGarageDetected: boolean;
  saveGaragePath: string | null;
}

export interface XboxPulledFile {
  relativePath: string;
  name: string;
  size: number;
  modifiedMs: number;
  data: Uint8Array;
}

export interface XboxPullResult {
  ok: boolean;
  gameId: string;
  gameTitle: string;
  accountId: string | null;
  sourcePath: string;
  sourceKind: 'wgs-container' | 'manual-folder' | 'manual-file';
  bridgeUsed: string;
  files: XboxPulledFile[];
  archiveData: Uint8Array | null;
  archiveName: string | null;
  totalBytes: number;
  backupName: string;
  backupPath: string;
  backupKind: 'zip' | 'folder' | 'file';
  timestamp: string;
}

export interface XboxPipelineStatusPayload {
  step: number;
  totalSteps: number;
  phase: 'pulling' | 'backing-up-raw' | 'converting' | 'placing' | 'done';
  message: string;
}

export interface XboxPipelineResult {
  success: boolean;
  backupPath: string | null;
  backupName: string | null;
  backupKind: 'zip' | 'folder' | null;
  rawBackupPath: string | null;
  rawBackupName: string | null;
  destinationPath: string;
  profileName: string;
  profiles: PortProfile[];
  referenceUsed: string;
  fileCount: number;
  totalBytes: number;
  sourcePath: string | null;
  timestamp: string;
}

export interface DesktopBackupEntry {
  name: string;
  size: number;
  createdAt: string;
}

export interface UpdateAssetInfo {
  name: string;
  size: number;
  downloadUrl: string;
}

export interface UpdateCheckResult {
  ok: boolean;
  currentVersion: string;
  latestVersion?: string;
  hasUpdate?: boolean;
  versionSource?: 'build-meta.json' | 'package.json';
  executablePath?: string;
  lastInstalledTag?: string | null;
  lastSwapFailed?: boolean;
  lastSwapError?: string | null;
  assetWarning?: string | null;
  releaseName?: string;
  releaseUrl?: string;
  releasesUrl?: string;
  publishedAt?: string;
  asset?: UpdateAssetInfo | null;
  error?: string;
}

export interface UpdateProgressPayload {
  phase: 'downloading' | 'extracting' | 'installing' | 'done';
  message: string;
  progress: number;
}

export interface SaveBridgeDesktopAPI {
  isDesktop: true;
  getAppInfo: () => Promise<DesktopAppInfo>;
  getConfig: () => Promise<DesktopConfig>;
  updateConfig: (patch: Partial<DesktopConfig>) => Promise<DesktopConfig>;
  openBackupsFolder: () => Promise<{ ok: boolean; error: string | null }>;
  openDataFolder: () => Promise<{ ok: boolean; error: string | null }>;
  listBackups: () => Promise<DesktopBackupEntry[]>;
  saveBackupZip: (
    label: string,
    bytes: Uint8Array
  ) => Promise<{ fileName: string; path: string; size: number; config: DesktopConfig }>;
  getPortProfiles: () => Promise<{ profiles: PortProfile[]; activeProfileId: string | null }>;
  addPortProfile: (payload: { name: string; folderPath: string }) => Promise<{
    profile: PortProfile;
    profiles: PortProfile[];
    activeProfileId: string | null;
    inspection: PortFolderInspection;
  }>;
  renamePortProfile: (payload: { id: string; name: string }) => Promise<{
    profiles: PortProfile[];
    activeProfileId: string | null;
  }>;
  removePortProfile: (payload: { id: string }) => Promise<{
    profiles: PortProfile[];
    activeProfileId: string | null;
  }>;
  setActivePortProfile: (payload: { id: string | null }) => Promise<{
    profiles: PortProfile[];
    activeProfileId: string | null;
    inspection: PortFolderInspection | null;
  }>;
  inspectPortFolder: (payload: { folderPath: string }) => Promise<PortFolderInspection>;
  browsePortFolder: () => Promise<{
    cancelled: boolean;
    folderPath: string | null;
    inspection: PortFolderInspection | null;
  }>;
  readPortFolderFiles: (payload: { folderPath: string }) => Promise<PortFolderReadResult>;
  exportToPortProfile: (payload: {
    profileId: string;
    entries: PortExportEntry[];
    referenceLabel?: string;
    backupZipBytes?: Uint8Array | null;
  }) => Promise<PortProfileExportResult>;
  openPortFolder: (payload: { folderPath: string }) => Promise<{ ok: boolean; error: string | null }>;
  getSupportedGames: () => Promise<import('../lib/gameRegistry').SupportedGame[]>;
  getXboxAccounts: () => Promise<XboxAccountsResult>;
  selectXboxAccount: (payload: {
    accountId: string | null;
    gameId?: string;
  }) => Promise<{ selectedAccountId: string | null; selectedGameId: string }>;
  saveXboxAccountLabel: (payload: {
    accountId: string;
    label: string;
  }) => Promise<XboxAccountsResult>;
  browseXboxSaveSource: (payload?: { mode?: 'folder' | 'file' }) => Promise<{
    cancelled: boolean;
    sourcePath: string | null;
    kind: 'folder' | 'file' | null;
  }>;
  locateOrOpenSaveGarage: (payload?: { action?: 'open' | 'browse' }) => Promise<{
    ok: boolean;
    cancelled: boolean;
    path: string | null;
    opened: boolean;
    openedReleasesPage?: boolean;
    releasesUrl?: string;
    error?: string | null;
  }>;
  listXboxContainerSaves: (payload: {
    accountId?: string | null;
    gameId?: string;
    containerPath?: string | null;
    manualSourcePath?: string | null;
  }) => Promise<XboxContainerSavesResult>;
  pullXboxCloudSave: (payload: {
    accountId?: string | null;
    gameId?: string;
    containerPath?: string | null;
    manualSourcePath?: string | null;
    selectedSavePaths?: string[];
  }) => Promise<XboxPullResult>;
  runXboxToPortPipeline: (payload: {
    accountId?: string | null;
    gameId?: string;
    portProfileId: string;
    containerPath?: string | null;
    manualSourcePath?: string | null;
    selectedSavePaths?: string[];
    convertedEntries?: PortExportEntry[];
    rawBackupPath?: string | null;
    rawBackupName?: string | null;
    sourcePathUsed?: string | null;
    referenceUsed?: string | null;
    backupZipBytes?: Uint8Array | null;
  }) => Promise<XboxPipelineResult>;
  onXboxPipelineStatus: (callback: (payload: XboxPipelineStatusPayload) => void) => () => void;
  checkForUpdates: () => Promise<UpdateCheckResult>;
  downloadAndApplyUpdate: (
    downloadUrl: string,
    assetName: string,
    targetTag?: string
  ) => Promise<{
    ok: boolean;
    mode: 'dev' | 'installer';
    path?: string;
    targetExe?: string;
  }>;
  onUpdateStatus: (callback: (payload: UpdateProgressPayload) => void) => () => void;
}

declare global {
  interface Window {
    saveBridgeDesktop?: SaveBridgeDesktopAPI;
  }
  const __APP_VERSION__: string;
}

export const GITHUB_REPO = 'Prongol-US/Save-Bridge-VI';
export const RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
export const RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO}/releases/latest`;
