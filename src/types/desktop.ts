export interface DesktopAppInfo {
  name: string;
  version: string;
  rawVersion?: string;
  dataDir: string;
  backupsDir: string;
  configFile: string;
  logFile: string;
  githubRepo: string;
  releasesUrl: string;
  isPackaged: boolean;
}

export interface DesktopConfig {
  last_backup: string | null;
  auto_backup: boolean;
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
  checkForUpdates: () => Promise<UpdateCheckResult>;
  downloadAndApplyUpdate: (
    downloadUrl: string,
    assetName: string
  ) => Promise<{ ok: boolean; mode: 'dev' | 'installer' | 'portable'; path?: string }>;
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
