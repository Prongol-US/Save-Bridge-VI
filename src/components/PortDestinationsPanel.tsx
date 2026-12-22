import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  FolderOutput,
  FolderPlus,
  HardDrive,
  Info,
  Pencil,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DetectedPortSave,
  PortFolderInspection,
  PortProfile,
} from '../types/desktop';
import { formatBytes } from '../lib/format';

interface PortDestinationsPanelProps {
  isDesktop: boolean;
  profiles: PortProfile[];
  activeProfileId: string | null;
  inspection: PortFolderInspection | null;
  isScanning: boolean;
  autoRefStatus: {
    loaded: boolean;
    label: string | null;
    note: string | null;
  };
  includedSlotCount: number;
  isExporting: boolean;
  onSelectProfile: (profileId: string) => void;
  onAddProfile: (name: string, folderPath: string) => Promise<void>;
  onRenameProfile: (id: string, name: string) => Promise<void>;
  onRemoveProfile: (id: string) => Promise<void>;
  onRescan: () => void;
  onOpenFolder: (folderPath: string) => void;
  onBrowseFolder: () => Promise<{
    cancelled: boolean;
    folderPath: string | null;
    inspection: PortFolderInspection | null;
  }>;
  onPortToActiveProfile: () => void;
}

function formatModifiedDate(iso: string | undefined): string {
  if (!iso) return 'Unknown date';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown date';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatSaveLabel(save: DetectedPortSave): string {
  if (save.kind === 'container' && save.slotCount && save.slotCount > 1) {
    return `${save.name} (+${save.slotCount - 1} slot${save.slotCount - 1 === 1 ? '' : 's'})`;
  }
  return save.name;
}

function extractFolderBasename(folderPath: string): string {
  const cleaned = folderPath.replace(/[\\/]+$/, '');
  const parts = cleaned.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || '';
}

export function PortDestinationsPanel({
  isDesktop,
  profiles,
  activeProfileId,
  inspection,
  isScanning,
  autoRefStatus,
  includedSlotCount,
  isExporting,
  onSelectProfile,
  onAddProfile,
  onRenameProfile,
  onRemoveProfile,
  onRescan,
  onOpenFolder,
  onBrowseFolder,
  onPortToActiveProfile,
}: PortDestinationsPanelProps) {
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const [showAllDetected, setShowAllDetected] = useState(false);

  // Add modal form state
  const [newName, setNewName] = useState('');
  const [newFolderPath, setNewFolderPath] = useState('');
  const [newFolderInspection, setNewFolderInspection] = useState<PortFolderInspection | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isBrowsing, setIsBrowsing] = useState(false);

  // Rename modal form state
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);

  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? null;

  useEffect(() => {
    setConfirmRemoveOpen(false);
    setShowAllDetected(false);
  }, [activeProfileId]);

  const openAddModal = () => {
    setNewName('');
    setNewFolderPath('');
    setNewFolderInspection(null);
    setFormError(null);
    setAddModalOpen(true);
  };

  const handleBrowseClick = async () => {
    setFormError(null);
    setIsBrowsing(true);
    try {
      const result = await onBrowseFolder();
      if (!result.cancelled && result.folderPath) {
        setNewFolderPath(result.folderPath);
        setNewFolderInspection(result.inspection);
        if (!newName.trim()) {
          setNewName(extractFolderBasename(result.folderPath));
        }
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to open folder picker.');
    } finally {
      setIsBrowsing(false);
    }
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedName = newName.trim();
    const trimmedPath = newFolderPath.trim();
    if (!trimmedName) {
      setFormError('Enter a name for this PC port folder (for example, "VIctory").');
      return;
    }
    if (!trimmedPath) {
      setFormError('Select or enter the PC port save folder path.');
      return;
    }
    setIsSaving(true);
    try {
      await onAddProfile(trimmedName, trimmedPath);
      setAddModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save port profile.');
    } finally {
      setIsSaving(false);
    }
  };

  const openRenameModal = () => {
    if (!activeProfile) return;
    setRenameValue(activeProfile.name);
    setRenameError(null);
    setRenameModalOpen(true);
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProfile) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenameError('Profile name cannot be empty.');
      return;
    }
    setIsSaving(true);
    try {
      await onRenameProfile(activeProfile.id, trimmed);
      setRenameModalOpen(false);
    } catch (err) {
      setRenameError(err instanceof Error ? err.message : 'Could not rename profile.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (!activeProfile) return;
    setIsSaving(true);
    try {
      await onRemoveProfile(activeProfile.id);
      setConfirmRemoveOpen(false);
    } finally {
      setIsSaving(false);
    }
  };

  const recommended = inspection?.recommendedReference ?? null;
  const foundSaves = inspection?.foundSaves ?? [];

  return (
    <section
      aria-label="PC Port Destinations"
      className="rounded-lg border border-[#232a36] bg-[#12161d] px-5 py-4 space-y-3"
    >
      {/* Top Row: Heading, Selector Dropdown & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <HardDrive className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-[#f0f4f8]">
              PC Port Destinations
            </h2>
            <p className="text-[11px] text-[#8b96a7]">
              Save named port folders and auto-detect the newest reference save on switch.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {profiles.length > 0 && (
            <select
              aria-label="Active PC port destination"
              value={activeProfileId ?? ''}
              onChange={(e) => onSelectProfile(e.target.value)}
              disabled={isScanning || isExporting}
              className="rounded-md border border-[#2a3342] bg-[#0f131a] px-3 py-1.5 text-xs font-medium text-[#f0f4f8] focus:border-emerald-400 focus:outline-none min-w-[200px] max-w-[340px]"
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}

          {activeProfile && isDesktop && (
            <>
              <button
                type="button"
                onClick={onRescan}
                disabled={isScanning || isExporting}
                title="Rescan folder for existing saves"
                className="inline-flex items-center gap-1.5 rounded-md border border-[#2a3342] bg-[#181d26] px-2.5 py-1.5 text-xs font-medium text-[#c6d0dd] transition-colors hover:border-[#435066] hover:text-[#f0f4f8] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin text-emerald-400' : ''}`}
                  aria-hidden="true"
                />
                Rescan
              </button>
              <button
                type="button"
                onClick={() => onOpenFolder(activeProfile.folderPath)}
                title="Open port folder in Explorer"
                aria-label="Open port folder"
                className="inline-flex items-center justify-center rounded-md border border-[#2a3342] bg-[#181d26] p-1.5 text-[#9fb0c7] transition-colors hover:border-[#435066] hover:text-[#f0f4f8] cursor-pointer"
              >
                <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={openRenameModal}
                disabled={isSaving}
                title="Rename active port profile"
                aria-label="Rename port profile"
                className="inline-flex items-center justify-center rounded-md border border-[#2a3342] bg-[#181d26] p-1.5 text-[#9fb0c7] transition-colors hover:border-[#435066] hover:text-[#f0f4f8] disabled:opacity-50 cursor-pointer"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setConfirmRemoveOpen((v) => !v)}
                disabled={isSaving}
                title="Remove profile from list (files on disk are untouched)"
                aria-label="Remove port profile"
                className="inline-flex items-center justify-center rounded-md border border-[#2a3342] bg-[#181d26] p-1.5 text-[#9fb0c7] transition-colors hover:border-rose-500/50 hover:text-rose-300 disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={openAddModal}
            disabled={!isDesktop}
            title={
              isDesktop
                ? 'Add a named PC port save folder'
                : 'Available in the SaveBridgeVI Windows desktop app'
            }
            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 transition-colors hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:border-[#2a3342] disabled:bg-[#181d26] disabled:text-[#6f7b8e] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
            + Add Port Folder
          </button>
        </div>
      </div>

      {/* Inline Remove Confirmation (never uses window.confirm) */}
      {confirmRemoveOpen && activeProfile && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-100"
        >
          <span>
            Remove profile <span className="font-semibold text-white">{activeProfile.name}</span> from your list? Files in <span className="font-mono">{activeProfile.folderPath}</span> will never be deleted.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmRemoveOpen(false)}
              className="rounded px-2.5 py-1 text-xs font-medium text-[#e6edf3] hover:bg-[#1f2633] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleConfirmRemove()}
              className="rounded bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
            >
              Remove Profile
            </button>
          </div>
        </div>
      )}

      {/* Body: Browser Notice, Empty State, or Active Profile Status */}
      {!isDesktop ? (
        <div className="flex items-center gap-2 border-t border-[#1c232f] pt-3 text-xs text-[#8b96a7]">
          <Info className="h-3.5 w-3.5 shrink-0 text-[#6f7b8e]" aria-hidden="true" />
          <span>
            Saved PC port folders, automatic folder scanning, and pre-port backups into <span className="font-mono text-[#c6d0dd]">%LOCALAPPDATA%\SaveBridgeVI\</span> are active in the Windows desktop app. You can still load a reference folder manually below.
          </span>
        </div>
      ) : !activeProfile ? (
        <div className="flex items-center gap-2 border-t border-[#1c232f] pt-3 text-xs text-[#8b96a7]">
          <Info className="h-3.5 w-3.5 shrink-0 text-[#6f7b8e]" aria-hidden="true" />
          <span>
            No saved PC port folders yet. Click <span className="font-medium text-[#e6edf3]">+ Add Port Folder</span> to save destinations like <span className="font-mono text-[#c6d0dd]">VIctory</span> or <span className="font-mono text-[#c6d0dd]">LarpCity Test</span>.
          </span>
        </div>
      ) : (
        <div className="border-t border-[#1c232f] pt-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1.5 min-w-0">
              <div className="font-mono text-[11px] text-[#8b96a7] break-all">
                {activeProfile.folderPath}
              </div>

              {/* Auto-Detected Reference Save Badge */}
              {isScanning ? (
                <div className="inline-flex items-center gap-2 text-xs text-[#b7c2d0]">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin text-emerald-400" aria-hidden="true" />
                  <span>Scanning folder for existing saves...</span>
                </div>
              ) : inspection && !inspection.exists ? (
                <div className="inline-flex items-start gap-2 rounded border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-200">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400 mt-0.5" aria-hidden="true" />
                  <span>Folder not found on disk — verify the path or remove this profile.</span>
                </div>
              ) : recommended ? (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 rounded border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-emerald-200">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
                    <span className="font-semibold text-emerald-300">Auto-Detected Reference Save:</span>
                    <span className="font-mono text-[#e6edf3]">{formatSaveLabel(recommended)}</span>
                    <span aria-hidden="true" className="text-emerald-500/60">·</span>
                    <span className="text-emerald-100/80">{formatModifiedDate(recommended.modifiedAt)}</span>
                  </span>

                  {autoRefStatus.loaded && (
                    <span className="text-[11px] text-emerald-300/90">
                      Loaded into 02. Reference Port Folder
                    </span>
                  )}
                  {!autoRefStatus.loaded && autoRefStatus.note && (
                    <span className="text-[11px] text-amber-200/90">{autoRefStatus.note}</span>
                  )}

                  {foundSaves.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setShowAllDetected((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] text-[#9fb0c7] hover:text-[#f0f4f8] cursor-pointer"
                    >
                      {showAllDetected ? (
                        <>
                          <ChevronUp className="h-3 w-3" aria-hidden="true" />
                          Hide list
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-3 w-3" aria-hidden="true" />
                          {foundSaves.length} saves found
                        </>
                      )}
                    </button>
                  )}
                </div>
              ) : (
                <div className="inline-flex items-center gap-2 rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-100">
                  <Info className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
                  <span>No existing save found — select a reference manually or proceed without one</span>
                </div>
              )}
            </div>

            {includedSlotCount > 0 && inspection?.exists && (
              <button
                type="button"
                disabled={isExporting || isScanning}
                onClick={onPortToActiveProfile}
                className="inline-flex items-center gap-2 rounded-md bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-[#041f15] transition-colors hover:bg-emerald-400 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FolderOutput className="h-3.5 w-3.5" aria-hidden="true" />
                Port to {activeProfile.name}
              </button>
            )}
          </div>

          {showAllDetected && foundSaves.length > 1 && (
            <div className="rounded-md border border-[#232a36] bg-[#0f131a] overflow-hidden">
              <div className="border-b border-[#1c232f] px-3 py-1.5 text-[11px] font-medium text-[#8b96a7]">
                Detected saves (sorted by most recently modified)
              </div>
              <ul className="max-h-40 overflow-y-auto divide-y divide-[#1c232f] text-[11px]">
                {foundSaves.map((save) => {
                  const isRec = recommended?.id === save.id;
                  return (
                    <li
                      key={save.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-[#e6edf3] truncate">{save.relativePath}</span>
                        {isRec && (
                          <span className="text-[10px] font-medium text-emerald-300 shrink-0">
                            Recommended
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-[#8b96a7] shrink-0">
                        <span className="font-mono tabular-nums">{formatBytes(save.size)}</span>
                        <span>{formatModifiedDate(save.modifiedAt)}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Add Port Folder Modal */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 py-6 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-port-profile-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAddModalOpen(false);
          }}
        >
          <div className="w-full max-w-lg rounded-lg border border-[#232a36] bg-[#12161d] text-[#e6edf3] overflow-hidden">
            <div className="flex items-start justify-between gap-4 border-b border-[#232a36] px-5 py-4">
              <div>
                <h3 id="add-port-profile-title" className="font-display text-base font-semibold text-[#f0f4f8]">
                  Add PC Port Folder
                </h3>
                <p className="mt-0.5 text-xs text-[#8b96a7]">
                  Saved in <span className="font-mono text-[#c6d0dd]">%LOCALAPPDATA%\SaveBridgeVI\config.json</span>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                aria-label="Close add port folder dialog"
                className="rounded p-1.5 text-[#8b96a7] hover:bg-[#1e2531] hover:text-[#f0f4f8] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={(e) => void handleAddSubmit(e)} className="space-y-4 p-5">
              <div>
                <label htmlFor="port-folder-path" className="block text-xs font-medium text-[#c6d0dd] mb-1.5">
                  Save folder location
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="port-folder-path"
                    type="text"
                    value={newFolderPath}
                    onChange={(e) => {
                      setNewFolderPath(e.target.value);
                      setNewFolderInspection(null);
                    }}
                    placeholder="C:\Users\...\PortSaves\00000000-0000-0000-0000-..."
                    className="flex-1 rounded-md border border-[#2a3342] bg-[#0f131a] px-3 py-2 font-mono text-xs text-[#f0f4f8] focus:border-emerald-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isBrowsing}
                    onClick={() => void handleBrowseClick()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#2f3848] bg-[#181d26] px-3 py-2 text-xs font-medium text-[#e6edf3] hover:border-[#435066] hover:bg-[#1f2633] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    {isBrowsing ? 'Opening...' : 'Browse...'}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="port-profile-name" className="block text-xs font-medium text-[#c6d0dd] mb-1.5">
                  Display name
                </label>
                <input
                  id="port-profile-name"
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. VIctory, LarpCity Test"
                  className="w-full rounded-md border border-[#2a3342] bg-[#0f131a] px-3 py-2 text-xs text-[#f0f4f8] focus:border-emerald-400 focus:outline-none"
                />
              </div>

              {newFolderInspection && (
                <div className="rounded-md border border-[#232a36] bg-[#0f131a] px-3.5 py-2.5 text-xs">
                  {newFolderInspection.recommendedReference ? (
                    <div className="flex items-start gap-2 text-emerald-200">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400 mt-0.5" aria-hidden="true" />
                      <span>
                        Detected save: <span className="font-mono text-[#e6edf3]">{formatSaveLabel(newFolderInspection.recommendedReference)}</span>{' '}
                        <span className="text-[#8b96a7]">
                          ({formatModifiedDate(newFolderInspection.recommendedReference.modifiedAt)})
                        </span>
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2 text-amber-100">
                      <Info className="h-3.5 w-3.5 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
                      <span>No existing save found — select a reference manually or proceed without one</span>
                    </div>
                  )}
                </div>
              )}

              {formError && (
                <div className="flex items-start gap-2 rounded-md border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400 mt-0.5" aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#1c232f]">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="rounded-md border border-[#2a3342] px-3.5 py-2 text-xs font-medium text-[#c6d0dd] hover:text-[#f0f4f8] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="rounded-md bg-emerald-500 px-4 py-2 text-xs font-semibold text-[#041f15] hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
                >
                  {isSaving ? 'Saving...' : 'Save Port Folder'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Rename Port Profile Modal */}
      {renameModalOpen && activeProfile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 py-6 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="rename-port-profile-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRenameModalOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-lg border border-[#232a36] bg-[#12161d] text-[#e6edf3] overflow-hidden">
            <div className="flex items-start justify-between gap-4 border-b border-[#232a36] px-5 py-4">
              <h3 id="rename-port-profile-title" className="font-display text-base font-semibold text-[#f0f4f8]">
                Rename Port Profile
              </h3>
              <button
                type="button"
                onClick={() => setRenameModalOpen(false)}
                aria-label="Close rename dialog"
                className="rounded p-1.5 text-[#8b96a7] hover:bg-[#1e2531] hover:text-[#f0f4f8] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={(e) => void handleRenameSubmit(e)} className="space-y-4 p-5">
              <div>
                <label htmlFor="rename-profile-input" className="block text-xs font-medium text-[#c6d0dd] mb-1.5">
                  New display name
                </label>
                <input
                  id="rename-profile-input"
                  type="text"
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  className="w-full rounded-md border border-[#2a3342] bg-[#0f131a] px-3 py-2 text-xs text-[#f0f4f8] focus:border-emerald-400 focus:outline-none"
                />
              </div>

              {renameError && (
                <div className="flex items-start gap-2 rounded-md border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400 mt-0.5" aria-hidden="true" />
                  <span>{renameError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#1c232f]">
                <button
                  type="button"
                  onClick={() => setRenameModalOpen(false)}
                  className="rounded-md border border-[#2a3342] px-3.5 py-2 text-xs font-medium text-[#c6d0dd] hover:text-[#f0f4f8] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="rounded-md bg-emerald-500 px-4 py-2 text-xs font-semibold text-[#041f15] hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
                >
                  Save Name
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
