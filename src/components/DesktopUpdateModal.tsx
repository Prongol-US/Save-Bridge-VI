import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  GITHUB_REPO,
  RELEASES_API_URL,
  RELEASES_PAGE_URL,
  type DesktopAppInfo,
  type DesktopBackupEntry,
  type DesktopConfig,
  type UpdateCheckResult,
  type UpdateProgressPayload,
} from '../types/desktop';
import { formatBytes } from '../lib/format';

function formatVersionTag(raw: string): string {
  const clean = String(raw || '').replace(/^[vV]+/, '').trim();
  return clean ? `v${clean}` : '';
}

const BUILD_VERSION_TAG = formatVersionTag(typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '');

interface DesktopUpdateModalProps {
  open: boolean;
  onClose: () => void;
}

function parseVersionTuple(tag: string): number[] {
  const clean = tag.trim().replace(/^[vV]+/, '').split('-')[0].trim();
  const parts = clean
    .split('.')
    .map((p) => Number.parseInt(p, 10))
    .filter((n) => Number.isFinite(n) && n >= 0);
  return parts.length > 0 ? parts : [0];
}

function isNewer(latest: string, current: string): boolean {
  const a = parseVersionTuple(latest);
  const b = parseVersionTuple(current);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av > bv;
  }
  return false;
}

export function DesktopUpdateModal({ open, onClose }: DesktopUpdateModalProps) {
  const desktop = typeof window !== 'undefined' ? window.saveBridgeDesktop : undefined;

  const [appInfo, setAppInfo] = useState<DesktopAppInfo | null>(null);
  const [config, setConfig] = useState<DesktopConfig>({
    last_backup: null,
    auto_backup: true,
  });
  const [backups, setBackups] = useState<DesktopBackupEntry[]>([]);
  const [checkState, setCheckState] = useState<'idle' | 'checking' | 'result'>('idle');
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [installProgress, setInstallProgress] = useState<UpdateProgressPayload | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);

  const loadDesktopState = useCallback(async () => {
    if (!desktop) return;
    try {
      const [info, cfg, list] = await Promise.all([
        desktop.getAppInfo(),
        desktop.getConfig(),
        desktop.listBackups(),
      ]);
      setAppInfo(info);
      setConfig(cfg);
      setBackups(list);
    } catch {
      // Keep UI functional with defaults
    }
  }, [desktop]);

  useEffect(() => {
    if (!open) return;
    void loadDesktopState();
  }, [open, loadDesktopState]);

  useEffect(() => {
    if (!desktop || !open) return;
    return desktop.onUpdateStatus((payload) => {
      setInstallProgress(payload);
    });
  }, [desktop, open]);

  if (!open) return null;

  const handleToggleAutoBackup = async () => {
    if (!desktop) return;
    const next = await desktop.updateConfig({ auto_backup: !config.auto_backup });
    setConfig(next);
  };

  const handleOpenBackups = async () => {
    if (!desktop) return;
    await desktop.openBackupsFolder();
  };

  const handleCheckForUpdates = async () => {
    setCheckState('checking');
    setUpdateResult(null);
    setInstallError(null);
    setInstallProgress(null);

    if (desktop) {
      const res = await desktop.checkForUpdates();
      setUpdateResult(res);
      setCheckState('result');
      return;
    }

    // Browser preview fallback: query GitHub Releases API directly
    try {
      const resp = await fetch(RELEASES_API_URL, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!resp.ok) {
        throw new Error(`GitHub returned HTTP ${resp.status}.`);
      }
      const release = (await resp.json()) as {
        tag_name?: string;
        name?: string;
        html_url?: string;
        published_at?: string;
        assets?: Array<{ name?: string; size?: number; browser_download_url?: string }>;
      };
      const latestRaw = String(release.tag_name || '').trim().replace(/^[vV]+/, '').trim();
      const latestTag = latestRaw ? `v${latestRaw}` : '';
      const assets = Array.isArray(release.assets) ? release.assets : [];
      const extractVer = (name: string): string | null => {
        const m = /(?:^|[-_.\s])v?(\d+\.\d+\.\d+(?:-(?:alpha|beta|rc|pre)\.?[0-9A-Za-z]*)?)(?=$|[-_.\s])/i.exec(name);
        return m ? m[1].replace(/^[vV]+/, '').trim() : null;
      };
      const exactMatch = assets.filter((a) => {
        const n = String(a.name || '').trim();
        const v = extractVer(n);
        return Boolean(v && latestRaw && !isNewer(v, latestRaw) && !isNewer(latestRaw, v));
      });
      const unversioned = assets.filter((a) => {
        const n = String(a.name || '').trim();
        return !extractVer(n) && (n.toLowerCase().endsWith('.exe') || n.toLowerCase().endsWith('.zip'));
      });
      const pickFrom = (pool: typeof assets) =>
        pool.find((a) => {
          const n = String(a.name || '').toLowerCase();
          return n.includes('portable') && !n.includes('setup') && n.endsWith('.exe');
        }) ??
        pool.find((a) => {
          const n = String(a.name || '').toLowerCase();
          return !n.includes('setup') && n.endsWith('.exe');
        }) ??
        pool.find((a) => String(a.name || '').toLowerCase().endsWith('.zip')) ??
        pool.find((a) => {
          const n = String(a.name || '').toLowerCase();
          return n.includes('setup') && n.endsWith('.exe');
        }) ??
        null;
      const best = pickFrom(exactMatch) ?? pickFrom(unversioned);
      const hasUpdate = Boolean(latestRaw) && isNewer(latestRaw, BUILD_VERSION_TAG);

      setUpdateResult({
        ok: true,
        currentVersion: BUILD_VERSION_TAG,
        latestVersion: latestTag || BUILD_VERSION_TAG,
        hasUpdate,
        assetWarning:
          hasUpdate && !best
            ? `Release ${latestTag} has no matching ${latestTag} build asset. Refusing to download a mismatched older version.`
            : null,
        releaseName: String(release.name || latestTag || ''),
        releaseUrl: String(release.html_url || RELEASES_PAGE_URL),
        publishedAt: String(release.published_at || ''),
        asset: best
          ? {
              name: String(best.name),
              size: Number(best.size || 0),
              downloadUrl: String(best.browser_download_url || ''),
            }
          : null,
      });
    } catch (err) {
      setUpdateResult({
        ok: false,
        currentVersion: BUILD_VERSION_TAG,
        error: err instanceof Error ? err.message : 'Unable to reach GitHub releases.',
        releasesUrl: RELEASES_PAGE_URL,
      });
    } finally {
      setCheckState('result');
    }
  };

  const handleInstallUpdate = async () => {
    if (!desktop || !updateResult?.asset) return;
    setInstallError(null);
    setInstallProgress({
      phase: 'downloading',
      message: `Downloading ${updateResult.asset.name}...`,
      progress: 0,
    });
    try {
      await desktop.downloadAndApplyUpdate(
        updateResult.asset.downloadUrl,
        updateResult.asset.name,
        updateResult.latestVersion
      );
    } catch (err) {
      setInstallProgress(null);
      setInstallError(err instanceof Error ? err.message : 'Update installation failed.');
    }
  };

  const displayVersion = desktop
    ? appInfo?.version || updateResult?.currentVersion || 'Loading...'
    : BUILD_VERSION_TAG;
  const displayExecPath = desktop
    ? appInfo?.executablePath || updateResult?.executablePath || 'Unavailable'
    : 'Browser preview (no local executable)';
  const displayLatestRelease = updateResult?.latestVersion
    ? formatVersionTag(updateResult.latestVersion)
    : checkState === 'checking'
    ? 'Checking...'
    : 'Not checked yet';
  const displayDataDir = appInfo?.dataDir ?? '%LOCALAPPDATA%\\SaveBridgeVI';
  const displayBackupsDir = appInfo?.backupsDir ?? '%LOCALAPPDATA%\\SaveBridgeVI\\backups';
  const lastInstalledMismatch =
    Boolean(appInfo?.lastInstalledTag) &&
    Boolean(appInfo?.version) &&
    Boolean(appInfo?.lastSwapFailed) &&
    isNewer(appInfo!.lastInstalledTag!, appInfo!.version);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 py-6 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="updates-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-lg border border-[#232a36] bg-[#12161d] text-[#e6edf3] overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#232a36] px-5 py-4">
          <div>
            <h2 id="updates-dialog-title" className="font-display text-base font-semibold text-[#f0f4f8]">
              Updates &amp; Local Backups
            </h2>
            <p className="mt-0.5 text-xs text-[#8b96a7]">
              Save-Bridge-VI <span className="font-mono text-[#c6d0dd]">{displayVersion}</span> ·{' '}
              <span className="font-mono text-[#c6d0dd]">{GITHUB_REPO}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close updates dialog"
            className="rounded p-1.5 text-[#8b96a7] transition-colors hover:bg-[#1e2531] hover:text-[#f0f4f8] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Content */}
        <div className="space-y-5 p-5 max-h-[75vh] overflow-y-auto">
          {/* Update Check Section */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#f0f4f8]">
                  GitHub Releases Updater
                </h3>
                <p className="mt-0.5 text-xs text-[#8b96a7]">
                  Updates replace the running executable in place and keep all backups and config inside <span className="font-mono text-[#c6d0dd]">%LOCALAPPDATA%\SaveBridgeVI\</span> intact.
                </p>
              </div>
              <button
                type="button"
                disabled={checkState === 'checking' || Boolean(installProgress && installProgress.phase !== 'done')}
                onClick={() => void handleCheckForUpdates()}
                className="inline-flex items-center gap-2 rounded-md bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-[#041f15] transition-colors hover:bg-emerald-400 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${checkState === 'checking' ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {checkState === 'checking' ? 'Checking...' : 'Check for Updates'}
              </button>
            </div>

            {/* Build Badge & Diagnostic Readout */}
            <div className="rounded-md border border-[#232a36] bg-[#0f131a] px-3.5 py-2.5 text-[11px] space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[#8b96a7]">Running version:</span>
                <span className="font-mono font-semibold text-emerald-300">
                  {displayVersion}
                  {appInfo?.isPortable ? ' (portable)' : desktop && appInfo ? ' (installed)' : ''}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[#8b96a7]">Latest GitHub release:</span>
                <span className="font-mono text-[#e6edf3]">{displayLatestRelease}</span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-[#8b96a7]">Executable path:</span>
                <span className="font-mono text-[#c6d0dd] break-all">{displayExecPath}</span>
              </div>
              {lastInstalledMismatch && (
                <div className="flex items-start gap-1.5 pt-1.5 border-t border-[#1c232f] text-amber-200">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
                  <span>
                    Last update to <span className="font-mono">{appInfo?.lastInstalledTag}</span> reported a swap failure while running <span className="font-mono">{appInfo?.version}</span>
                    {appInfo?.lastSwapError ? `: ${appInfo.lastSwapError}` : '.'}
                  </span>
                </div>
              )}
            </div>

            {updateResult && !updateResult.ok && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
                  <span>Update check failed: {updateResult.error}</span>
                </div>
                <a
                  href={updateResult.releasesUrl || RELEASES_PAGE_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-amber-200 underline underline-offset-4 hover:text-white whitespace-nowrap"
                >
                  Open Releases
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
            )}

            {updateResult && updateResult.ok && !updateResult.hasUpdate && (
              <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-100">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                <span>
                  You&apos;re up to date ({updateResult.currentVersion}
                  {updateResult.latestVersion ? `, latest release: ${updateResult.latestVersion}` : ''}).
                </span>
              </div>
            )}

            {updateResult && updateResult.ok && updateResult.hasUpdate && (
              <div className="space-y-3 rounded-md border border-emerald-500/35 bg-[#0f131a] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-emerald-300">
                      Update available: {updateResult.latestVersion}
                    </div>
                    <p className="mt-1 text-xs text-[#9fb0c7]">
                      Current version: <span className="font-mono">{updateResult.currentVersion}</span>
                      {updateResult.asset && (
                        <>
                          {' '}· Asset: <span className="font-mono text-[#e6edf3]">{updateResult.asset.name}</span>{' '}
                          (<span className="font-mono tabular-nums">{formatBytes(updateResult.asset.size)}</span>)
                        </>
                      )}
                    </p>
                  </div>

                  {desktop && updateResult.asset ? (
                    <button
                      type="button"
                      disabled={Boolean(installProgress && installProgress.phase !== 'done')}
                      onClick={() => void handleInstallUpdate()}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-[#041f15] transition-colors hover:bg-emerald-400 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Download &amp; Install
                    </button>
                  ) : (
                    <a
                      href={updateResult.asset?.downloadUrl || updateResult.releaseUrl || RELEASES_PAGE_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-[#041f15] transition-colors hover:bg-emerald-400 whitespace-nowrap shrink-0"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      {updateResult.asset ? 'Download from GitHub' : 'Open Release Page'}
                    </a>
                  )}
                </div>

                {updateResult.assetWarning && (
                  <div className="flex items-start gap-2 rounded border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
                    <span>{updateResult.assetWarning}</span>
                  </div>
                )}

                <p className="text-[11px] text-[#7c889b]">
                  Backups and settings inside <span className="font-mono text-[#c6d0dd]">{displayDataDir}</span> will be preserved.
                </p>
              </div>
            )}

            {installProgress && (
              <div className="space-y-2 rounded-md border border-[#2a3342] bg-[#0f131a] p-3.5">
                <div className="flex items-center justify-between text-xs text-[#e6edf3]">
                  <span>{installProgress.message}</span>
                  <span className="font-mono tabular-nums text-emerald-300">
                    {installProgress.progress}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1e2531]">
                  <div
                    className="h-full origin-left bg-emerald-400 transition-transform duration-150"
                    style={{ transform: `scaleX(${Math.max(0.03, installProgress.progress / 100)})` }}
                  />
                </div>
              </div>
            )}

            {installError && (
              <div className="flex items-start gap-2 rounded-md border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" aria-hidden="true" />
                <span>{installError}</span>
              </div>
            )}
          </section>

          {/* LocalAppData Backups & Settings */}
          <section className="space-y-3 border-t border-[#1c232f] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#f0f4f8]">
                  Backups, Config &amp; Logs
                </h3>
                <p className="mt-0.5 font-mono text-[11px] text-[#8b96a7] break-all">
                  {displayBackupsDir}
                </p>
              </div>

              {desktop ? (
                <button
                  type="button"
                  onClick={() => void handleOpenBackups()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#2f3848] bg-[#181d26] px-3 py-1.5 text-xs font-medium text-[#e6edf3] transition-colors hover:border-[#435066] hover:bg-[#1f2633] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-[#9fb0c7]" aria-hidden="true" />
                  Open Backups Folder
                </button>
              ) : (
                <span className="text-[11px] text-[#7c889b]">
                  Desktop app only
                </span>
              )}
            </div>

            {desktop ? (
              <>
                <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.auto_backup}
                    onChange={() => void handleToggleAutoBackup()}
                    className="mt-0.5 h-4 w-4 rounded border-[#394559] bg-[#181d26] accent-emerald-500"
                  />
                  <span>
                    <span className="block font-medium text-[#e6edf3]">
                      Auto-save export backups to <span className="font-mono">%LOCALAPPDATA%\SaveBridgeVI\backups</span>
                    </span>
                    <span className="text-[#7c889b]">
                      Stores a timestamped copy of every exported ZIP archive alongside <span className="font-mono">config.json</span> and <span className="font-mono">save_bridge.log</span>.
                    </span>
                  </span>
                </label>

                {backups.length > 0 ? (
                  <div className="rounded-md border border-[#232a36] bg-[#0f131a] overflow-hidden">
                    <div className="border-b border-[#1c232f] px-3.5 py-2 text-[11px] font-medium text-[#8b96a7]">
                      Saved backups ({backups.length})
                    </div>
                    <ul className="max-h-40 overflow-y-auto divide-y divide-[#1c232f] text-[11px] font-mono">
                      {backups.map((b) => (
                        <li
                          key={b.name}
                          className="flex items-center justify-between gap-3 px-3.5 py-2"
                        >
                          <span className="text-[#e6edf3] truncate">{b.name}</span>
                          <span className="text-[#7c889b] tabular-nums shrink-0">
                            {formatBytes(b.size)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-xs text-[#7c889b]">
                    No backups saved yet. Export a ZIP archive to create your first automatic backup.
                  </p>
                )}
              </>
            ) : (
              <p className="text-xs text-[#7c889b]">
                In the installed Windows desktop app (<span className="font-mono text-[#c6d0dd]">SaveBridgeVI-Setup.exe</span>), backups, <span className="font-mono text-[#c6d0dd]">config.json</span>, and <span className="font-mono text-[#c6d0dd]">save_bridge.log</span> are stored inside <span className="font-mono text-[#c6d0dd]">%LOCALAPPDATA%\SaveBridgeVI\</span> and never wiped during updates.
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
