import { AlertTriangle, CheckCircle2, Eye, Info, XCircle } from 'lucide-react';
import type {
  ManifestMode,
  ReferenceSlot,
  SaveSlotMapping,
  ValidationIssue,
} from '../types/save';
import { formatBytes, formatSignedBytes } from '../lib/format';
import { getCandidateFileById, getSelectedReferenceVersion } from '../lib/parser';

interface SlotMappingTableProps {
  slots: SaveSlotMapping[];
  refSlots: Record<string, ReferenceSlot>;
  issues: ValidationIssue[];
  onToggleInclude: (slotId: string) => void;
  onToggleAllIncluded: (includeAll: boolean) => void;
  onUpdateTargetFolder: (slotId: string, value: string) => void;
  onUpdateTargetVersion: (slotId: string, value: string) => void;
  onUpdateDataFile: (slotId: string, candidateId: string | null) => void;
  onUpdateHeaderFile: (slotId: string, candidateId: string | null) => void;
  onUpdateManifestMode: (slotId: string, mode: ManifestMode) => void;
  onSelectReferenceMatch: (slotId: string, refKey: string | null) => void;
  onInspectSlot: (slotId: string) => void;
}

export function SlotMappingTable({
  slots,
  refSlots,
  issues,
  onToggleInclude,
  onToggleAllIncluded,
  onUpdateTargetFolder,
  onUpdateTargetVersion,
  onUpdateDataFile,
  onUpdateHeaderFile,
  onUpdateManifestMode,
  onSelectReferenceMatch,
  onInspectSlot,
}: SlotMappingTableProps) {
  const refKeys = Object.keys(refSlots).sort((a, b) => a.localeCompare(b));
  const allIncluded = slots.length > 0 && slots.every((s) => s.included);

  if (slots.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-[#2a3342] bg-[#10141b] px-6 py-14 text-center">
        <h3 className="font-display text-base font-semibold text-[#e6edf3]">
          No save slots loaded yet
        </h3>
        <p className="mx-auto mt-2 max-w-xl text-sm text-[#8b96a7]">
          Drop your unpacked Save Garage <span className="font-mono text-[#c6d0dd]">editable</span> folder (or individual{' '}
          <span className="font-mono text-[#c6d0dd]">0000-Player</span>,{' '}
          <span className="font-mono text-[#c6d0dd]">0001-SARC0000</span>,{' '}
          <span className="font-mono text-[#c6d0dd]">0002-SARC0015</span>,{' '}
          <span className="font-mono text-[#c6d0dd]">0003-SettingsProfileSettings</span> folders) above to review slot mappings, inspect manifests, and export.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-[#232a36] bg-[#12161d] overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[#232a36] bg-[#0f131a] text-xs font-medium text-[#8b96a7]">
              <th className="w-10 px-4 py-3 text-center">
                <input
                  type="checkbox"
                  checked={allIncluded}
                  onChange={(e) => onToggleAllIncluded(e.target.checked)}
                  aria-label="Include all slots in export"
                  className="h-4 w-4 rounded border-[#394559] bg-[#181d26] accent-emerald-500 cursor-pointer"
                />
              </th>
              <th className="px-3 py-3">Source slot</th>
              <th className="px-3 py-3">Target folder (Name~hash)</th>
              <th className="w-24 px-3 py-3">Version</th>
              <th className="px-3 py-3">File 0 (data)</th>
              <th className="px-3 py-3">File 1 (header)</th>
              <th className="px-3 py-3">Manifest &amp; blobs</th>
              <th className="px-3 py-3">Check</th>
              <th className="px-4 py-3 text-right">Inspect</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1c232f]">
            {slots.map((slot) => {
              const dataFile = getCandidateFileById(slot, slot.dataFileId);
              const headerFile = getCandidateFileById(slot, slot.headerFileId);
              const refVersion = getSelectedReferenceVersion(slot, refSlots);
              const slotIssues = issues.filter((i) => i.slotId === slot.id);
              const hasError = slotIssues.some((i) => i.severity === 'error');
              const hasWarning = slotIssues.some((i) => i.severity === 'warning');

              const refSlot = slot.matchedReferenceKey ? refSlots[slot.matchedReferenceKey] : null;
              const delta0 =
                dataFile && refVersion?.dataFile0 ? dataFile.size - refVersion.dataFile0.size : null;
              const delta1 =
                headerFile && refVersion?.headerFile1
                  ? headerFile.size - refVersion.headerFile1.size
                  : null;

              const blobsSummary =
                refVersion && refVersion.blobsType !== 'none'
                  ? refVersion.blobsType === 'directory'
                    ? `blobs/ (${refVersion.blobsFiles.length} files)`
                    : `blobs (${formatBytes(refVersion.blobsFiles[0]?.size ?? 0)})`
                  : 'fresh container';

              return (
                <tr
                  key={slot.id}
                  className={`transition-colors duration-100 ${
                    slot.included ? 'hover:bg-[#171c25]' : 'opacity-50 hover:bg-[#141921]'
                  }`}
                >
                  <td className="px-4 py-3.5 text-center align-top">
                    <input
                      type="checkbox"
                      checked={slot.included}
                      onChange={() => onToggleInclude(slot.id)}
                      aria-label={`Include ${slot.sourceFolderName}`}
                      className="mt-1 h-4 w-4 rounded border-[#394559] bg-[#181d26] accent-emerald-500 cursor-pointer"
                    />
                  </td>

                  {/* Source Slot */}
                  <td className="px-3 py-3 align-top">
                    <div className="font-mono text-xs font-semibold text-[#f0f4f8]">
                      {slot.sourceFolderName}
                    </div>
                    <div className="mt-1 text-[11px] text-[#7c889b] font-mono truncate max-w-[280px] xl:max-w-none" title={slot.sourceFolderPath}>
                      {slot.candidateFiles.length} file{slot.candidateFiles.length === 1 ? '' : 's'}
                      {slot.localMetadata.length > 0 ? ` · ${slot.localMetadata.length} json` : ''}
                    </div>
                    {refKeys.length > 0 && (
                      <div className="mt-1.5">
                        <select
                          aria-label={`Match reference container for ${slot.sourceFolderName}`}
                          value={slot.matchedReferenceKey ?? ''}
                          onChange={(e) =>
                            onSelectReferenceMatch(slot.id, e.target.value || null)
                          }
                          className="w-full min-w-[180px] rounded border border-[#2a3342] bg-[#0f131a] px-2 py-1 text-[11px] font-mono text-[#c6d0dd] focus:border-emerald-400 focus:outline-none"
                        >
                          <option value="">No reference match</option>
                          {refKeys.map((rk) => (
                            <option key={rk} value={rk}>
                              Ref: {rk}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </td>

                  {/* Target Folder */}
                  <td className="px-3 py-3 align-top">
                    <input
                      type="text"
                      value={slot.targetFolderName}
                      onChange={(e) => onUpdateTargetFolder(slot.id, e.target.value)}
                      aria-label={`Target folder name for ${slot.sourceFolderName}`}
                      placeholder="Player~hash"
                      className="w-full min-w-[200px] rounded border border-[#2a3342] bg-[#0f131a] px-2.5 py-1.5 font-mono text-xs text-[#f0f4f8] focus:border-emerald-400 focus:outline-none"
                    />
                    <div className="mt-1 text-[11px] text-[#7c889b]">
                      {slot.matchedReferenceKey
                        ? 'Matched from reference'
                        : 'Editable Name~hash target'}
                    </div>
                  </td>

                  {/* Version Folder */}
                  <td className="px-3 py-3 align-top">
                    {refSlot && refSlot.versions.length > 1 ? (
                      <select
                        value={slot.targetVersion}
                        onChange={(e) => onUpdateTargetVersion(slot.id, e.target.value)}
                        aria-label={`Version folder for ${slot.sourceFolderName}`}
                        className="w-full rounded border border-[#2a3342] bg-[#0f131a] px-2 py-1.5 font-mono text-xs text-[#f0f4f8] focus:border-emerald-400 focus:outline-none"
                      >
                        {refSlot.versions.map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={slot.targetVersion}
                        onChange={(e) => onUpdateTargetVersion(slot.id, e.target.value)}
                        aria-label={`Version folder for ${slot.sourceFolderName}`}
                        placeholder="v12"
                        className="w-full rounded border border-[#2a3342] bg-[#0f131a] px-2.5 py-1.5 font-mono text-xs text-[#f0f4f8] focus:border-emerald-400 focus:outline-none"
                      />
                    )}
                    <div className="mt-1 font-mono text-[11px] text-[#7c889b]">
                      /{slot.targetVersion}/
                    </div>
                  </td>

                  {/* File 0 */}
                  <td className="px-3 py-3 align-top">
                    <select
                      value={slot.dataFileId ?? ''}
                      onChange={(e) => onUpdateDataFile(slot.id, e.target.value || null)}
                      aria-label={`File 0 mapping for ${slot.sourceFolderName}`}
                      className="w-full min-w-[165px] rounded border border-[#2a3342] bg-[#0f131a] px-2 py-1.5 text-[11px] text-[#d7dee8] focus:border-emerald-400 focus:outline-none"
                    >
                      <option value="">Missing (0)</option>
                      {slot.candidateFiles.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.displayName}
                        </option>
                      ))}
                    </select>
                    <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                      <span className={dataFile ? 'text-[#c6d0dd]' : 'text-rose-400'}>
                        {dataFile ? formatBytes(dataFile.size) : 'Not assigned'}
                      </span>
                      {delta0 !== null && (
                        <span className={delta0 === 0 ? 'text-[#6f7b8e]' : 'text-amber-300'}>
                          ({formatSignedBytes(delta0)})
                        </span>
                      )}
                    </div>
                  </td>

                  {/* File 1 */}
                  <td className="px-3 py-3 align-top">
                    <select
                      value={slot.headerFileId ?? ''}
                      onChange={(e) => onUpdateHeaderFile(slot.id, e.target.value || null)}
                      aria-label={`File 1 mapping for ${slot.sourceFolderName}`}
                      className="w-full min-w-[165px] rounded border border-[#2a3342] bg-[#0f131a] px-2 py-1.5 text-[11px] text-[#d7dee8] focus:border-emerald-400 focus:outline-none"
                    >
                      <option value="">Missing (1)</option>
                      {slot.candidateFiles.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.displayName}
                        </option>
                      ))}
                    </select>
                    <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                      <span className={headerFile ? 'text-[#c6d0dd]' : 'text-amber-300'}>
                        {headerFile ? formatBytes(headerFile.size) : 'Not assigned'}
                      </span>
                      {delta1 !== null && (
                        <span className={delta1 === 0 ? 'text-[#6f7b8e]' : 'text-amber-300'}>
                          ({formatSignedBytes(delta1)})
                        </span>
                      )}
                    </div>
                  </td>

                  {/* Manifest & Blobs */}
                  <td className="px-3 py-3 align-top">
                    <select
                      value={slot.manifestMode}
                      onChange={(e) =>
                        onUpdateManifestMode(slot.id, e.target.value as ManifestMode)
                      }
                      aria-label={`Manifest mode for ${slot.sourceFolderName}`}
                      className="w-full min-w-[130px] rounded border border-[#2a3342] bg-[#0f131a] px-2 py-1.5 text-[11px] text-[#d7dee8] focus:border-emerald-400 focus:outline-none"
                    >
                      {refVersion?.manifestFile && (
                        <option value="preserve">Preserve ref</option>
                      )}
                      {slot.manifestAnalysis?.canAutoSync && (
                        <option value="sync">Sync 0 &amp; 1 JSON</option>
                      )}
                      <option value="generate">Generate fresh</option>
                    </select>
                    <div className="mt-1 text-[11px] text-[#7c889b] font-mono">
                      {blobsSummary}
                    </div>
                  </td>

                  {/* Validation Status */}
                  <td className="px-3 py-3 align-top">
                    {!slot.included ? (
                      <span className="text-xs text-[#6f7b8e]">Excluded</span>
                    ) : hasError ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-300">
                        <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />
                        Error
                      </span>
                    ) : hasWarning ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-200">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
                        Warning
                      </span>
                    ) : slotIssues.some((i) => i.severity === 'info') ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#b7c2d0]">
                        <Info className="h-3.5 w-3.5 shrink-0 text-[#8b96a7]" aria-hidden="true" />
                        Notice
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
                        Ready
                      </span>
                    )}
                    {slotIssues.length > 0 && slot.included && (
                      <div className="mt-1 max-w-[260px] xl:max-w-none text-[11px] leading-snug text-[#8b96a7]">
                        {slotIssues[0].code === 'MISSING_DATA_0'
                          ? 'Missing 0000 file'
                          : slotIssues[0].code === 'MISSING_HEADER_1'
                          ? 'Missing 0001 file'
                          : slotIssues[0].code === 'SIZE_DELTA_0'
                          ? 'Large 0 size change'
                          : slotIssues[0].code === 'SIZE_DELTA_1'
                          ? 'Large 1 size change'
                          : slotIssues[0].code === 'UNUSUAL_SIZE_RATIO'
                          ? 'Header larger than data'
                          : slotIssues[0].code === 'EMPTY_DATA_0'
                          ? '0-byte data file'
                          : `${slotIssues.length} note${slotIssues.length === 1 ? '' : 's'}`}
                      </div>
                    )}
                  </td>

                  {/* Inspect Action */}
                  <td className="px-4 py-3 align-top text-right">
                    <button
                      type="button"
                      onClick={() => onInspectSlot(slot.id)}
                      className="inline-flex items-center gap-1.5 rounded border border-[#2c3647] bg-[#181d26] px-2.5 py-1.5 text-xs font-medium text-[#e6edf3] transition-colors hover:border-emerald-400/60 hover:text-emerald-200 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      Inspect
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
