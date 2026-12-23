import {
  AlertTriangle,
  CheckCircle2,
  CloudDownload,
  ExternalLink,
  FolderOpen,
  Gamepad2,
  Info,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { SupportedGame } from '../lib/gameRegistry';
import type {
  PortFolderInspection,
  PortProfile,
  XboxAccountInfo,
  XboxPipelineResult,
  XboxPipelineStatusPayload,
} from '../types/desktop';
import { formatBytes } from '../lib/format';

interface XboxCloudImportPanelProps {
  isDesktop: boolean;
  games: SupportedGame[];
  selectedGameId: string;
  accounts: XboxAccountInfo[];
  selectedAccountId: string | null;
  xboxAppDetected: boolean;
  isScanningAccounts: boolean;
  saveGarageDetected: boolean;
  saveGaragePath: string | null;
  activeProfile: PortProfile | null;
  portFolderInspection: PortFolderInspection | null;
  autoRefLabel: string | null;
  manualSourcePath: string | null;
  pipelineStatus: XboxPipelineStatusPayload | null;
  isRunningPipeline: boolean;
  pipelineError: string | null;
  pipelineResult: XboxPipelineResult | null;
  onSelectGame: (gameId: string) => void;
  onSelectAccount: (accountId: string) => void;
  onRefreshAccounts: () => void;
  onSelectManualSource: (mode: 'folder' | 'file') => void;
  onClearManualSource: () => void;
  onOpenSaveGarage: (action: 'open' | 'browse') => void;
  onRunPipeline: () => void;
}

const PIPELINE_STEPS = [
  { step: 1, label: 'Pulling / locating Xbox save' },
  { step: 2, label: 'Backing up raw save' },
  { step: 3, label: 'Converting with reference save' },
  { step: 4, label: 'Placing into PC port folder' },
] as const;

export function XboxCloudImportPanel({
  isDesktop,
  games,
  selectedGameId,
  accounts,
  selectedAccountId,
  xboxAppDetected,
  isScanningAccounts,
  saveGarageDetected,
  saveGaragePath,
  activeProfile,
  portFolderInspection,
  autoRefLabel,
  manualSourcePath,
  pipelineStatus,
  isRunningPipeline,
  pipelineError,
  pipelineResult,
  onSelectGame,
  onSelectAccount,
  onRefreshAccounts,
  onSelectManualSource,
  onClearManualSource,
  onOpenSaveGarage,
  onRunPipeline,
}: XboxCloudImportPanelProps) {
  const canRun =
    isDesktop &&
    !isRunningPipeline &&
    Boolean(activeProfile) &&
    Boolean(portFolderInspection?.exists);

  const recommendedRef =
    portFolderInspection?.recommendedReference?.name || autoRefLabel || null;

  const activeStep = pipelineStatus?.step ?? 0;

  return (
    <section
      aria-label="Xbox Cloud Import"
      className="rounded-lg border border-[#232a36] bg-[#12161d] px-5 py-4 space-y-3"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <CloudDownload className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-[#f0f4f8]">
              Xbox Cloud Import
            </h2>
            <p className="text-[11px] text-[#8b96a7]">
              Read-only pull from synced Xbox app saves or Save Garage into your active PC port folder.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!isDesktop || isScanningAccounts || isRunningPipeline}
            onClick={onRefreshAccounts}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#2a3342] bg-[#181d26] px-2.5 py-1.5 text-xs font-medium text-[#c6d0dd] transition-colors hover:border-[#435066] hover:text-[#f0f4f8] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isScanningAccounts ? 'animate-spin text-emerald-400' : ''}`}
              aria-hidden="true"
            />
            Refresh Accounts
          </button>

          <button
            type="button"
            disabled={!isDesktop || isRunningPipeline}
            onClick={() => onSelectManualSource('folder')}
            title="Manually select a synced Xbox save container folder"
            className="inline-flex items-center gap-1.5 rounded-md border border-[#2a3342] bg-[#181d26] px-2.5 py-1.5 text-xs font-medium text-[#c6d0dd] transition-colors hover:border-[#435066] hover:text-[#f0f4f8] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderOpen className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            Select Save Manually
          </button>

          <button
            type="button"
            disabled={!isDesktop || isRunningPipeline}
            onClick={() => onOpenSaveGarage('open')}
            title={
              saveGarageDetected && saveGaragePath
                ? `Launch Save Garage (${saveGaragePath})`
                : 'Open Save Garage releases page (NotHGM/save-garage)'
            }
            className="inline-flex items-center gap-1.5 rounded-md border border-[#2a3342] bg-[#181d26] px-2.5 py-1.5 text-xs font-medium text-[#c6d0dd] transition-colors hover:border-[#435066] hover:text-[#f0f4f8] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ExternalLink className="h-3.5 w-3.5 text-[#9fb0c7]" aria-hidden="true" />
            {saveGarageDetected ? 'Open Save Garage' : 'Get Save Garage'}
          </button>
        </div>
      </div>

      {/* Sync Reminder */}
      <div className="flex items-start gap-2 rounded-md border border-amber-500/25 bg-amber-500/10 px-3.5 py-2 text-[11px] text-amber-100">
        <Info className="h-3.5 w-3.5 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
        <span>
          Before pulling: close the game on your Xbox console, wait for the cloud save to sync via the Xbox app on this PC, and use a <span className="font-semibold text-white">manual save</span> rather than relying on autosave. SaveBridge only reads from Xbox cache and never asks for Microsoft passwords or tokens.
        </span>
      </div>

      {/* Controls Grid: Game Selector, Account Selector, Destination Readout */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3 border-t border-[#1c232f] pt-3">
        {/* Game Selector */}
        <div className="space-y-1">
          <label
            htmlFor="xbox-game-selector"
            className="flex items-center gap-1.5 text-[11px] font-medium text-[#9fb0c7]"
          >
            <Gamepad2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            Game
          </label>
          <select
            id="xbox-game-selector"
            value={selectedGameId}
            disabled={isRunningPipeline}
            onChange={(e) => onSelectGame(e.target.value)}
            className="w-full rounded-md border border-[#2a3342] bg-[#0f131a] px-3 py-2 text-xs font-medium text-[#f0f4f8] focus:border-emerald-400 focus:outline-none disabled:opacity-60"
          >
            {games.map((g) => (
              <option key={g.id} value={g.id} disabled={!g.enabled}>
                {g.title}
                {g.badge ? ` — ${g.badge}` : ''}
              </option>
            ))}
          </select>
        </div>

        {/* Xbox Account Selector */}
        <div className="space-y-1">
          <label
            htmlFor="xbox-account-selector"
            className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#9fb0c7]"
          >
            <span>Signed-in Xbox Account</span>
            {isDesktop && (
              <span className="text-[10px] text-[#6f7b8e]">
                {xboxAppDetected ? 'Xbox app detected' : 'Xbox app not detected'}
              </span>
            )}
          </label>
          <select
            id="xbox-account-selector"
            value={selectedAccountId ?? ''}
            disabled={!isDesktop || isScanningAccounts || isRunningPipeline || accounts.length === 0}
            onChange={(e) => onSelectAccount(e.target.value)}
            className="w-full rounded-md border border-[#2a3342] bg-[#0f131a] px-3 py-2 text-xs font-medium text-[#f0f4f8] focus:border-emerald-400 focus:outline-none disabled:opacity-60"
          >
            {!isDesktop ? (
              <option value="">Available in desktop app</option>
            ) : accounts.length === 0 ? (
              <option value="">No signed-in Xbox accounts detected</option>
            ) : (
              accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.gamertag} · {acc.source}
                </option>
              ))
            )}
          </select>
        </div>

        {/* Active Destination Profile Readout */}
        <div className="space-y-1">
          <div className="text-[11px] font-medium text-[#9fb0c7]">
            Destination Profile
          </div>
          <div className="rounded-md border border-[#2a3342] bg-[#0f131a] px-3 py-2 text-xs min-h-[34px] flex flex-col justify-center">
            {activeProfile ? (
              <>
                <span className="font-semibold text-[#e6edf3] truncate">
                  {activeProfile.name}
                </span>
                <span className="text-[10px] text-[#8b96a7] truncate">
                  Ref:{' '}
                  <span className="font-mono text-[#c6d0dd]">
                    {recommendedRef || 'None detected yet'}
                  </span>
                </span>
              </>
            ) : (
              <span className="text-[#6f7b8e]">
                Select or add a PC Port Destination above
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Manual Source Override Readout */}
      {manualSourcePath && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#2a3342] bg-[#0f131a] px-3.5 py-2 text-[11px]">
          <div className="min-w-0 text-[#c6d0dd]">
            <span className="font-medium text-emerald-300">Manual source selected:</span>{' '}
            <span className="font-mono break-all">{manualSourcePath}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isRunningPipeline}
              onClick={() => onSelectManualSource('file')}
              className="text-[#9fb0c7] hover:text-[#f0f4f8] underline underline-offset-2 cursor-pointer"
            >
              Pick archive instead
            </button>
            <button
              type="button"
              disabled={isRunningPipeline}
              onClick={onClearManualSource}
              className="text-rose-300 hover:text-rose-200 cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Primary Action & Safety Note */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2 text-[11px] text-[#7c889b]">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
          <span>
            Creates raw &amp; pre-overwrite backups in{' '}
            <span className="font-mono text-[#c6d0dd]">%LOCALAPPDATA%\SaveBridgeVI\backups\</span>{' '}
            before atomic write.
          </span>
        </div>

        <button
          type="button"
          disabled={!canRun}
          onClick={onRunPipeline}
          title={
            !isDesktop
              ? 'Available in the SaveBridgeVI Windows desktop app'
              : !activeProfile
                ? 'Select or add a PC Port Destination folder first'
                : undefined
          }
          className="inline-flex items-center gap-2 rounded-md bg-emerald-500 px-4 py-2 text-xs font-semibold text-[#041f15] transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {isRunningPipeline ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <CloudDownload className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {isRunningPipeline ? 'Running Pipeline...' : 'Pull, Convert & Place Save'}
        </button>
      </div>

      {/* Live 4-Step Progress Strip */}
      {(isRunningPipeline || pipelineStatus) && (
        <div className="rounded-md border border-[#232a36] bg-[#0f131a] p-3 space-y-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {PIPELINE_STEPS.map(({ step, label }) => {
              const isDone =
                pipelineStatus?.phase === 'done' || activeStep > step;
              const isCurrent =
                isRunningPipeline && activeStep === step;
              return (
                <div
                  key={step}
                  className={`flex items-center gap-2 rounded border px-2.5 py-1.5 text-[11px] ${
                    isDone
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                      : isCurrent
                        ? 'border-emerald-400/60 bg-[#14221d] text-white font-medium'
                        : 'border-[#1f2633] bg-[#12161d] text-[#6f7b8e]'
                  }`}
                >
                  {isDone ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
                  ) : isCurrent ? (
                    <RefreshCw className="h-3.5 w-3.5 shrink-0 text-emerald-400 animate-spin" aria-hidden="true" />
                  ) : (
                    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-[#323c4d] font-mono text-[10px]">
                      {step}
                    </span>
                  )}
                  <span className="truncate">{label}</span>
                </div>
              );
            })}
          </div>
          {pipelineStatus?.message && (
            <div className="text-[11px] text-[#9fb0c7]">{pipelineStatus.message}</div>
          )}
        </div>
      )}

      {/* Pipeline Error */}
      {pipelineError && (
        <div
          role="alert"
          className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-100"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" aria-hidden="true" />
            <span>{pipelineError}</span>
          </div>
          {isDesktop && (
            <button
              type="button"
              onClick={() => onSelectManualSource('file')}
              className="text-xs font-medium text-rose-200 underline underline-offset-4 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              Select archive manually
            </button>
          )}
        </div>
      )}

      {/* Pipeline Success Summary */}
      {pipelineResult && pipelineResult.success && !pipelineError && (
        <div className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-100 space-y-1">
          <div className="flex items-center gap-2 font-semibold text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            <span>
              Placed {pipelineResult.fileCount} file{pipelineResult.fileCount === 1 ? '' : 's'} ({formatBytes(pipelineResult.totalBytes)}) into &ldquo;{pipelineResult.profileName}&rdquo;
            </span>
          </div>
          <div className="grid grid-cols-1 gap-0.5 text-[11px] text-emerald-100/85 font-mono break-all pl-6">
            <div>Destination: {pipelineResult.destinationPath}</div>
            <div>Reference used: {pipelineResult.referenceUsed}</div>
            {pipelineResult.rawBackupPath && (
              <div>Raw backup: {pipelineResult.rawBackupPath}</div>
            )}
            {pipelineResult.backupName && (
              <div>Pre-overwrite backup: {pipelineResult.backupPath}</div>
            )}
            <div>Completed: {new Date(pipelineResult.timestamp).toLocaleString()}</div>
          </div>
        </div>
      )}
    </section>
  );
}
