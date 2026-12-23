import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileArchive,
  Folder,
  FolderOpen,
  Pencil,
  RefreshCw,
  X,
} from 'lucide-react';
import type { SupportedGame } from '../lib/gameRegistry';
import type {
  PortFolderInspection,
  PortProfile,
  XboxAccountInfo,
  XboxPipelineResult,
  XboxPipelineStatusPayload,
  XboxSaveItem,
} from '../types/desktop';
import { formatBytes } from '../lib/format';

interface XboxCloudImportPanelProps {
  isDesktop: boolean;
  games: SupportedGame[];
  selectedGameId: string;
  accounts: XboxAccountInfo[];
  selectedAccountId: string | null;
  xboxAccountLabels: Record<string, string>;
  xboxAppDetected: boolean;
  isScanningAccounts: boolean;
  saveGarageDetected: boolean;
  saveGaragePath: string | null;
  activeProfile: PortProfile | null;
  portFolderInspection: PortFolderInspection | null;
  manualSourcePath: string | null;
  availableSaves: XboxSaveItem[];
  searchedPaths: string[];
  selectedSaveIds: string[];
  isLoadingSaves: boolean;
  savesError: string | null;
  isDownloadingZip: boolean;
  activeActionSaveId: string | null;
  downloadNotice: string | null;
  pipelineStatus: XboxPipelineStatusPayload | null;
  isRunningPipeline: boolean;
  pipelineError: string | null;
  pipelineResult: XboxPipelineResult | null;
  onSelectGame: (gameId: string) => void;
  onSelectAccount: (accountId: string) => void;
  onSaveAccountLabel: (accountId: string, label: string) => Promise<void>;
  onRefreshAll: () => void;
  onToggleSave: (saveId: string) => void;
  onClearSelectedSaves: () => void;
  onSelectManualSource: (mode: 'folder' | 'file') => void;
  onClearManualSource: () => void;
  onOpenSaveGarage: (action: 'open' | 'browse') => void;
  onDownloadSave: (save: XboxSaveItem) => void;
  onDownloadAndPortSave: (save: XboxSaveItem) => void;
  onDownloadSelectedZip: () => void;
  onRunPipelineSelected: () => void;
}

const PIPELINE_STEPS = [
  { step: 1, label: 'Pull' },
  { step: 2, label: 'Backup' },
  { step: 3, label: 'Convert' },
  { step: 4, label: 'Port' },
] as const;

export function XboxCloudImportPanel({
  isDesktop,
  games,
  selectedGameId,
  accounts,
  selectedAccountId,
  xboxAccountLabels,
  xboxAppDetected,
  isScanningAccounts,
  saveGarageDetected,
  saveGaragePath,
  activeProfile,
  portFolderInspection,
  manualSourcePath,
  availableSaves,
  searchedPaths,
  selectedSaveIds,
  isLoadingSaves,
  savesError,
  isDownloadingZip,
  activeActionSaveId,
  downloadNotice,
  pipelineStatus,
  isRunningPipeline,
  pipelineError,
  pipelineResult,
  onSelectGame,
  onSelectAccount,
  onSaveAccountLabel,
  onRefreshAll,
  onToggleSave,
  onClearSelectedSaves,
  onSelectManualSource,
  onClearManualSource,
  onOpenSaveGarage,
  onDownloadSave,
  onDownloadAndPortSave,
  onDownloadSelectedZip,
  onRunPipelineSelected,
}: XboxCloudImportPanelProps) {
  const [editingLabel, setEditingLabel] = useState(false);
  const [labelDraft, setLabelDraft] = useState('');
  const [isSavingLabel, setIsSavingLabel] = useState(false);

  const selectedSet = new Set(selectedSaveIds);
  const checkedSaves = availableSaves.filter((s) => selectedSet.has(s.id));
  const checkedCount = checkedSaves.length;
  const busy = isRunningPipeline || isDownloadingZip;
  const canPort = Boolean(activeProfile && portFolderInspection?.exists);
  const activeStep = pipelineStatus?.step ?? 0;

  const labelTargetId = selectedAccountId || null;

  const startEditingLabel = () => {
    if (!labelTargetId) return;
    setEditingLabel(true);
    setLabelDraft(xboxAccountLabels[labelTargetId] || '');
  };

  const submitLabel = async () => {
    if (!labelTargetId) return;
    setIsSavingLabel(true);
    try {
      await onSaveAccountLabel(labelTargetId, labelDraft.trim());
      setEditingLabel(false);
      setLabelDraft('');
    } finally {
      setIsSavingLabel(false);
    }
  };

  return (
    <section
      aria-label="Xbox Saves"
      className="relative overflow-hidden rounded-xl border border-[#244116] bg-[#060b04] shadow-[0_0_40px_-20px_rgba(123,227,0,0.45)]"
    >
      {/* Subtle Xbox green ambient floor glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-44 w-2/3 -translate-x-1/2 rounded-full bg-[#6cd900]/12 blur-3xl"
      />

      {/* Header with user's glowing Xbox Wire emblem */}
      <div className="relative flex flex-wrap items-center justify-between gap-4 border-b border-[#182b10] px-5 py-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#294d18] bg-black p-1.5 shadow-[inset_0_0_14px_rgba(123,227,0,0.22)]">
            <svg
              viewBox="0 0 64 64"
              className="h-full w-full"
              role="img"
              aria-label="Xbox"
              fill="none"
            >
              <defs>
                <radialGradient id="xbGlow" cx="50%" cy="62%" r="58%">
                  <stop offset="0%" stopColor="#9cff2e" stopOpacity="0.95" />
                  <stop offset="52%" stopColor="#3c8a00" stopOpacity="0.55" />
                  <stop offset="100%" stopColor="#091a03" stopOpacity="0.95" />
                </radialGradient>
                <linearGradient id="xbRim" x1="12" y1="8" x2="52" y2="56" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#c6ff6b" />
                  <stop offset="45%" stopColor="#7be300" />
                  <stop offset="100%" stopColor="#2e6b00" />
                </linearGradient>
                <clipPath id="xbSphere">
                  <circle cx="32" cy="32" r="24" />
                </clipPath>
              </defs>
              <circle cx="32" cy="32" r="24" fill="url(#xbGlow)" stroke="url(#xbRim)" strokeWidth="2.2" />
              <g clipPath="url(#xbSphere)">
                <path
                  d="M17 11.5C22.5 14 27.6 17.6 32 22.1C36.4 17.6 41.5 14 47 11.5"
                  stroke="#040803"
                  strokeWidth="6.2"
                  strokeLinecap="round"
                />
                <path
                  d="M11 49.5C16.2 38.2 22.7 28.8 32 22.1C41.3 28.8 47.8 38.2 53 49.5"
                  stroke="#040803"
                  strokeWidth="6.4"
                  strokeLinecap="round"
                />
                <path
                  d="M17 11.5C22.5 14 27.6 17.6 32 22.1C36.4 17.6 41.5 14 47 11.5"
                  stroke="#b6ff4f"
                  strokeWidth="0.9"
                  strokeOpacity="0.55"
                  strokeLinecap="round"
                />
                <path
                  d="M19.5 14.5C24.5 16.5 28.6 19.6 32 23.6C35.4 19.6 39.5 16.5 44.5 14.5"
                  stroke="#d5ff8f"
                  strokeWidth="0.8"
                  strokeOpacity="0.35"
                  fill="none"
                />
              </g>
              <circle cx="32" cy="32" r="24" stroke="#b9ff59" strokeOpacity="0.45" strokeWidth="1" />
            </svg>
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold tracking-tight text-[#f2f7ef]">
              Xbox Saves
            </h2>
            <p className="text-xs text-[#8aa081]">
              Save manually, quit the game, wait 1 min.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!isDesktop || isScanningAccounts || isLoadingSaves || busy}
            onClick={onRefreshAll}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#26421a] bg-[#0d1709] px-3 py-1.5 text-xs font-medium text-[#dce8d5] transition-colors hover:border-[#84ee12]/70 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-[#84ee12] ${isScanningAccounts || isLoadingSaves ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh
          </button>

          <button
            type="button"
            disabled={!isDesktop || busy}
            onClick={() => onSelectManualSource('folder')}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#26421a] bg-[#0d1709] px-3 py-1.5 text-xs font-medium text-[#dce8d5] transition-colors hover:border-[#84ee12]/70 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderOpen className="h-3.5 w-3.5 text-[#84ee12]" aria-hidden="true" />
            Browse Folder
          </button>

          <button
            type="button"
            disabled={!isDesktop || busy}
            onClick={() => onSelectManualSource('file')}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#26421a] bg-[#0d1709] px-3 py-1.5 text-xs font-medium text-[#dce8d5] transition-colors hover:border-[#84ee12]/70 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileArchive className="h-3.5 w-3.5 text-[#84ee12]" aria-hidden="true" />
            Browse ZIP
          </button>

          <button
            type="button"
            disabled={!isDesktop || busy}
            onClick={() => onOpenSaveGarage('open')}
            title={
              saveGarageDetected && saveGaragePath
                ? saveGaragePath
                : 'Open NotHGM/save-garage'
            }
            className="inline-flex items-center gap-1.5 rounded-md border border-[#26421a] bg-[#0d1709] px-3 py-1.5 text-xs font-medium text-[#9bb092] transition-colors hover:border-[#44782d] hover:text-[#f2f7ef] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            Save Garage
          </button>
        </div>
      </div>

      {/* Compact Controls Row */}
      <div className="grid grid-cols-1 gap-3 border-b border-[#14230e] px-5 py-3 md:grid-cols-3">
        {/* Game */}
        <label className="block space-y-1.5">
          <span className="flex h-4 items-center text-[11px] leading-none font-medium text-[#8aa081]">
            Game
          </span>
          <select
            value={selectedGameId}
            disabled={busy}
            onChange={(e) => onSelectGame(e.target.value)}
            className="h-[34px] w-full rounded-md border border-[#223a18] bg-[#030602] px-3 text-xs font-medium text-[#f2f7ef] focus:border-[#84ee12] focus:outline-none disabled:opacity-60"
          >
            {games.map((g) => (
              <option key={g.id} value={g.id} disabled={!g.enabled}>
                {g.title}
                {g.badge ? ` (${g.badge})` : ''}
              </option>
            ))}
          </select>
        </label>

        {/* Account */}
        <div className="space-y-1.5">
          <div className="flex h-4 items-center justify-between text-[11px] leading-none font-medium text-[#8aa081]">
            <span>Account</span>
            {isDesktop && (
              <span className="text-[10px] text-[#6b7e63]">
                {xboxAppDetected ? 'Xbox app ready' : 'Auto-scan'}
              </span>
            )}
          </div>
          {editingLabel ? (
            <div className="flex h-[34px] items-center gap-1.5">
              <input
                type="text"
                value={labelDraft}
                maxLength={80}
                placeholder="Profile name"
                disabled={isSavingLabel}
                onChange={(e) => setLabelDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submitLabel();
                  if (e.key === 'Escape') setEditingLabel(false);
                }}
                className="h-[34px] min-w-0 flex-1 rounded-md border border-[#84ee12] bg-[#030602] px-2.5 text-xs text-[#f2f7ef] focus:outline-none"
              />
              <button
                type="button"
                disabled={isSavingLabel}
                onClick={() => void submitLabel()}
                className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-md bg-[#7be300] text-[#030a01] hover:bg-[#95f522] cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setEditingLabel(false)}
                className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-md border border-[#26421a] bg-[#0d1709] text-[#9bb092] hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : accounts.length > 0 ? (
            <div className="flex h-[34px] items-center gap-1.5">
              <select
                value={selectedAccountId ?? ''}
                disabled={busy}
                onChange={(e) => onSelectAccount(e.target.value)}
                className="h-[34px] min-w-0 flex-1 rounded-md border border-[#223a18] bg-[#030602] px-3 text-xs font-medium text-[#f2f7ef] focus:border-[#84ee12] focus:outline-none disabled:opacity-60"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.gamertag}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy}
                onClick={startEditingLabel}
                title="Rename profile"
                className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-md border border-[#223a18] bg-[#0d1709] text-[#9bb092] hover:border-[#84ee12]/60 hover:text-white cursor-pointer"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="flex h-[34px] items-center rounded-md border border-[#1d3114] bg-[#030602] px-3 text-xs text-[#768a6e]">
              {isDesktop ? 'All local Xbox saves' : 'Desktop app only'}
            </div>
          )}
        </div>

        {/* Port To */}
        <div className="space-y-1.5">
          <span className="flex h-4 items-center text-[11px] leading-none font-medium text-[#8aa081]">
            Port To
          </span>
          <div className="flex h-[34px] items-center rounded-md border border-[#1d3114] bg-[#030602] px-3 text-xs">
            {activeProfile ? (
              <span className="truncate font-semibold text-[#edf4e9]">
                {activeProfile.name}
              </span>
            ) : (
              <span className="truncate text-[#6b7e63]">
                Pick a PC Port folder above
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Active Manual Folder/ZIP Chip Line */}
      {manualSourcePath && (
        <div className="flex items-center justify-between gap-2 border-b border-[#14230e] bg-[#0b1507] px-5 py-2 text-xs">
          <span className="truncate font-mono text-[#c2fb7c]">
            {manualSourcePath}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={onClearManualSource}
            className="shrink-0 text-[#9bb092] hover:text-white underline underline-offset-2 cursor-pointer"
          >
            Back to Auto-Scan
          </button>
        </div>
      )}

      {/* Found Saves Direct List */}
      <div className="px-5 py-3">
        {!isDesktop ? (
          <div className="rounded-lg border border-[#1e3315] bg-[#040803] px-4 py-8 text-center text-sm text-[#8aa081]">
            Open the Windows desktop app to browse and download Xbox saves automatically.
          </div>
        ) : isLoadingSaves ? (
          <div className="flex items-center justify-center gap-2.5 rounded-lg border border-[#1e3315] bg-[#040803] px-4 py-8 text-sm text-[#9bb092]">
            <RefreshCw className="h-4 w-4 animate-spin text-[#84ee12]" aria-hidden="true" />
            Scanning for saves...
          </div>
        ) : savesError ? (
          <div
            role="alert"
            className="flex items-center gap-2.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-100"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
            <span>{savesError}</span>
          </div>
        ) : availableSaves.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-[#26421a] bg-[#030602] px-4 py-8 text-center">
            <p className="text-sm text-[#c7d6bf]">No Xbox saves found yet.</p>
            {searchedPaths.length > 0 && (
              <p className="max-w-2xl truncate font-mono text-[11px] text-[#6b7e63]" title={searchedPaths.join('\n')}>
                Searched: {searchedPaths.join(' · ')}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => onSelectManualSource('folder')}
                className="inline-flex items-center gap-2 rounded-md bg-[#7be300] px-4 py-2 text-xs font-bold text-[#030a01] hover:bg-[#95f522] cursor-pointer"
              >
                <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Browse Folder
              </button>
              <button
                type="button"
                onClick={() => onSelectManualSource('file')}
                className="inline-flex items-center gap-2 rounded-md border border-[#2a491c] bg-[#0d1709] px-4 py-2 text-xs font-medium text-[#dce8d5] hover:border-[#84ee12]/70 hover:text-white cursor-pointer"
              >
                <FileArchive className="h-3.5 w-3.5 text-[#84ee12]" aria-hidden="true" />
                Browse ZIP
              </button>
              <button
                type="button"
                onClick={() => onOpenSaveGarage('open')}
                className="inline-flex items-center gap-2 rounded-md border border-[#2a491c] bg-[#0d1709] px-4 py-2 text-xs font-medium text-[#9bb092] hover:border-[#44782d] hover:text-white cursor-pointer"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                Open Save Garage
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[#8aa081] px-1">
              <span>
                {availableSaves.length} save{availableSaves.length === 1 ? '' : 's'} found
              </span>
              {checkedCount > 0 && (
                <button
                  type="button"
                  onClick={onClearSelectedSaves}
                  className="text-[#9bb092] hover:text-white cursor-pointer"
                >
                  Clear {checkedCount} selected
                </button>
              )}
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-[#16270f] rounded-lg border border-[#1e3315] bg-[#030602]">
              {availableSaves.map((save) => {
                const isChecked = selectedSet.has(save.id);
                const isWorkingThis = busy && activeActionSaveId === save.id;
                return (
                  <div
                    key={save.id}
                    className={`flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 transition-colors ${
                      isChecked ? 'bg-[#102407]' : 'hover:bg-[#0b1507]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={busy}
                        aria-label={`Select ${save.name}`}
                        onChange={() => onToggleSave(save.id)}
                        className="h-4 w-4 shrink-0 rounded border-[#2f5220] accent-[#7be300] cursor-pointer"
                      />
                      {save.kind === 'folder' ? (
                        <Folder className="h-4 w-4 shrink-0 text-[#84ee12]" aria-hidden="true" />
                      ) : (
                        <FileArchive className="h-4 w-4 shrink-0 text-[#84ee12]" aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-[#f2f7ef]">
                          {save.name}
                        </div>
                        <div className="truncate text-[11px] font-mono text-[#768a6e] tabular-nums">
                          {save.fileCount} file{save.fileCount === 1 ? '' : 's'} · {formatBytes(save.totalBytes)}
                          {save.modifiedAt ? ` · ${new Date(save.modifiedAt).toLocaleString()}` : ''}
                          {save.sourceLabel ? ` · ${save.sourceLabel}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onDownloadSave(save)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#2a491c] bg-[#0e1a09] px-3 py-1.5 text-xs font-medium text-[#e3fcc3] transition-colors hover:border-[#84ee12] hover:bg-[#14290b] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        {isWorkingThis && isDownloadingZip ? (
                          <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#84ee12]" aria-hidden="true" />
                        ) : (
                          <Download className="h-3.5 w-3.5 text-[#84ee12]" aria-hidden="true" />
                        )}
                        Download
                      </button>

                      <button
                        type="button"
                        disabled={busy || !canPort}
                        title={
                          canPort
                            ? `Download & port to ${activeProfile?.name}`
                            : 'Select a PC Port folder above first'
                        }
                        onClick={() => onDownloadAndPortSave(save)}
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#7be300] px-3 py-1.5 text-xs font-bold text-[#030a01] transition-colors hover:bg-[#95f522] disabled:cursor-not-allowed disabled:bg-[#1a2b12] disabled:text-[#6b7e63] whitespace-nowrap cursor-pointer"
                      >
                        {isWorkingThis && isRunningPipeline ? (
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Download &amp; Port
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Selected Save Action Bar */}
            {checkedCount >= 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#35611a] bg-[#0e1f07] px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-medium text-[#e3fcc3] tabular-nums">
                    {checkedCount === 1
                      ? checkedSaves[0].name
                      : `${checkedCount} saves selected`}
                  </span>
                  {!canPort && (
                    <span className="text-[#8aa081]">
                      · Pick a PC Port folder above to port
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onDownloadSelectedZip}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#35611a] bg-[#13290a] px-3 py-1.5 text-xs font-medium text-[#e3fcc3] hover:border-[#84ee12] cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5 text-[#84ee12]" aria-hidden="true" />
                    {checkedCount === 1 ? 'Download' : `Download (${checkedCount})`}
                  </button>
                  <button
                    type="button"
                    disabled={busy || !canPort}
                    onClick={onRunPipelineSelected}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#7be300] px-3 py-1.5 text-xs font-bold text-[#030a01] hover:bg-[#95f522] cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    {checkedCount === 1
                      ? 'Download & Port'
                      : `Download & Port (${checkedCount})`}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Live Progress */}
        {(isRunningPipeline || pipelineStatus) && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#244116] bg-[#0a1406] px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-3">
              {PIPELINE_STEPS.map(({ step, label }) => {
                const done = pipelineStatus?.phase === 'done' || activeStep > step;
                const current = isRunningPipeline && activeStep === step;
                return (
                  <span
                    key={step}
                    className={`inline-flex items-center gap-1.5 ${
                      done
                        ? 'text-[#9bf731]'
                        : current
                          ? 'text-white font-semibold'
                          : 'text-[#5f7058]'
                    }`}
                  >
                    {done ? (
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : current ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#84ee12]" aria-hidden="true" />
                    ) : (
                      <span className="font-mono text-[10px]">{step}.</span>
                    )}
                    {label}
                  </span>
                );
              })}
            </div>
            {pipelineStatus?.message && (
              <span className="text-[11px] text-[#9bb092]">{pipelineStatus.message}</span>
            )}
          </div>
        )}

        {/* Feedback banners */}
        {downloadNotice && !pipelineError && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-[#64c100]/40 bg-[#7be300]/10 px-3.5 py-2 text-xs text-[#e3fcc3]">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#84ee12]" aria-hidden="true" />
            <span>{downloadNotice}</span>
          </div>
        )}

        {pipelineResult && pipelineResult.success && !pipelineError && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#64c100]/40 bg-[#7be300]/10 px-3.5 py-2 text-xs text-[#e3fcc3]">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#84ee12]" aria-hidden="true" />
              <span>
                Ported {pipelineResult.fileCount} file{pipelineResult.fileCount === 1 ? '' : 's'} ({formatBytes(pipelineResult.totalBytes)}) to <strong>{pipelineResult.profileName}</strong>
              </span>
            </div>
            <span className="font-mono text-[11px] text-[#b5c7ac]">
              Backup saved
            </span>
          </div>
        )}

        {pipelineError && (
          <div
            role="alert"
            className="mt-3 flex items-center gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-100"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
            <span>{pipelineError}</span>
          </div>
        )}
      </div>
    </section>
  );
}
