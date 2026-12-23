import { AlertTriangle, CheckCircle2, Eye, XCircle } from 'lucide-react';
import type {
  ReferenceGarageSlot,
  ReverseSlotMapping,
  ValidationIssue,
} from '../types/save';
import { formatBytes } from '../lib/format';
import { getReverseVersionContent } from '../lib/reverse';

interface ReverseSlotMappingTableProps {
  slots: ReverseSlotMapping[];
  refGarageSlots: Record<string, ReferenceGarageSlot>;
  issues: ValidationIssue[];
  onToggleInclude: (slotId: string) => void;
  onToggleAllIncluded: (includeAll: boolean) => void;
  onUpdateVersion: (slotId: string, version: string) => void;
  onUpdateTargetFolder: (slotId: string, folderName: string) => void;
  onSelectRefGarageMatch: (slotId: string, refKey: string | null) => void;
  onInspectSlot: (slotId: string) => void;
}

export function ReverseSlotMappingTable({
  slots,
  refGarageSlots,
  issues,
  onToggleInclude,
  onToggleAllIncluded,
  onUpdateVersion,
  onUpdateTargetFolder,
  onSelectRefGarageMatch,
  onInspectSlot,
}: ReverseSlotMappingTableProps) {
  const refKeys = Object.keys(refGarageSlots).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );
  const allIncluded = slots.length > 0 && slots.every((s) => s.included);

  if (slots.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-[#26421a] bg-[#10141b] px-6 py-14 text-center">
        <h3 className="font-display text-base font-semibold text-[#edf4e9]">
          No port save containers loaded yet
        </h3>
        <p className="mx-auto mt-2 max-w-2xl text-sm text-[#8aa081]">
          Drop a port save root folder (such as{' '}
          <span className="font-mono text-[#c7d6bf]">00000000-0000-0000-0000-00007952987a</span>) or individual{' '}
          <span className="font-mono text-[#c7d6bf]">Name~hash</span> slot folders above to strip hashes/version wrappers and export a clean Save Garage{' '}
          <span className="font-mono text-[#c7d6bf]">editable/</span> folder.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-[#1e3315] bg-[#080e06] overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[#1e3315] bg-[#040803] text-xs font-medium text-[#8aa081]">
              <th className="w-10 px-4 py-3 text-center">
                <input
                  type="checkbox"
                  checked={allIncluded}
                  onChange={(e) => onToggleAllIncluded(e.target.checked)}
                  aria-label="Include all slots in Save Garage export"
                  className="h-4 w-4 rounded border-[#394559] bg-[#0e180a] accent-[#7be300] cursor-pointer"
                />
              </th>
              <th className="px-3 py-3">Port container</th>
              <th className="w-28 px-3 py-3">Source v#</th>
              <th className="px-3 py-3">Target Save Garage folder</th>
              <th className="px-3 py-3">0 → Save Game Data</th>
              <th className="px-3 py-3">1 → Save Game Header</th>
              <th className="px-3 py-3">Manifest &amp; blobs</th>
              <th className="px-3 py-3">Check</th>
              <th className="px-4 py-3 text-right">Inspect</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#14220e]">
            {slots.map((slot) => {
              const vc = getReverseVersionContent(slot);
              const slotIssues = issues.filter((i) => i.slotId === slot.id);
              const hasError = slotIssues.some((i) => i.severity === 'error');
              const hasWarning = slotIssues.some((i) => i.severity === 'warning');

              const blobsSummary =
                vc && vc.blobsType !== 'none'
                  ? vc.blobsType === 'directory'
                    ? `blobs/ (${vc.blobsFiles.length} files)`
                    : `blobs (${formatBytes(vc.blobsFiles[0]?.size ?? 0)})`
                  : 'no blobs';

              const manifestSummary = vc?.manifestFile
                ? `manifest (${formatBytes(vc.manifestFile.size)})`
                : 'no manifest';

              return (
                <tr
                  key={slot.id}
                  className={`transition-colors duration-100 ${
                    slot.included ? 'hover:bg-[#0d1709]' : 'opacity-50 hover:bg-[#0a1207]'
                  }`}
                >
                  <td className="px-4 py-3.5 text-center align-top">
                    <input
                      type="checkbox"
                      checked={slot.included}
                      onChange={() => onToggleInclude(slot.id)}
                      aria-label={`Include ${slot.sourceFolderName}`}
                      className="mt-1 h-4 w-4 rounded border-[#394559] bg-[#0e180a] accent-[#7be300] cursor-pointer"
                    />
                  </td>

                  {/* Port Container */}
                  <td className="px-3 py-3 align-top">
                    <div className="font-mono text-xs font-semibold text-[#f2f7ef]">
                      {slot.sourceFolderName}
                    </div>
                    <div className="mt-1 text-[11px] text-[#768a6e] font-mono truncate max-w-[300px] xl:max-w-none" title={slot.sourceFolderPath}>
                      {slot.hash ? `stripped ~${slot.hash.slice(0, 8)}…` : 'no ~hash suffix'}
                    </div>
                    {refKeys.length > 0 && (
                      <div className="mt-1.5">
                        <select
                          aria-label={`Match reference Save Garage slot for ${slot.sourceFolderName}`}
                          value={slot.matchedGarageRefKey ?? ''}
                          onChange={(e) =>
                            onSelectRefGarageMatch(slot.id, e.target.value || null)
                          }
                          className="w-full min-w-[180px] rounded border border-[#26421a] bg-[#040803] px-2 py-1 text-[11px] font-mono text-[#c7d6bf] focus:border-[#84ee12] focus:outline-none"
                        >
                          <option value="">Default prefix</option>
                          {refKeys.map((rk) => (
                            <option key={rk} value={rk}>
                              Ref: {rk}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </td>

                  {/* Version Folder */}
                  <td className="px-3 py-3 align-top">
                    {slot.missingVersionFolder ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-300 font-mono">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
                        No v#
                      </span>
                    ) : slot.versions.length > 1 ? (
                      <select
                        value={slot.selectedVersion}
                        onChange={(e) => onUpdateVersion(slot.id, e.target.value)}
                        aria-label={`Source version folder for ${slot.sourceFolderName}`}
                        className="w-full rounded border border-[#26421a] bg-[#040803] px-2 py-1.5 font-mono text-xs text-[#f2f7ef] focus:border-[#84ee12] focus:outline-none"
                      >
                        {slot.versions.map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="font-mono text-xs font-semibold text-[#9bf731] pt-1">
                        {slot.selectedVersion}
                      </div>
                    )}
                    <div className="mt-1 text-[11px] text-[#768a6e]">
                      {slot.missingVersionFolder
                        ? 'Missing v# dir'
                        : slot.versions.length > 1
                        ? `${slot.versions.length} versions`
                        : 'highest v#'}
                    </div>
                  </td>

                  {/* Target Save Garage Folder */}
                  <td className="px-3 py-3 align-top">
                    <input
                      type="text"
                      value={slot.targetFolderName}
                      onChange={(e) => onUpdateTargetFolder(slot.id, e.target.value)}
                      aria-label={`Target Save Garage folder name for ${slot.sourceFolderName}`}
                      placeholder="0000-Player"
                      className="w-full min-w-[200px] rounded border border-[#26421a] bg-[#040803] px-2.5 py-1.5 font-mono text-xs text-[#f2f7ef] focus:border-[#84ee12] focus:outline-none"
                    />
                    <div className="mt-1 text-[11px] text-[#768a6e]">
                      {slot.matchedGarageRefKey
                        ? 'Matched from reference editable/'
                        : 'Auto-assigned Save Garage prefix'}
                    </div>
                  </td>

                  {/* 0 -> Save Game Data */}
                  <td className="px-3 py-3 align-top">
                    <div className="font-mono text-xs text-[#edf4e9]">
                      {vc?.dataFile0 ? slot.targetDataFileName : 'Missing file 0'}
                    </div>
                    <div className={`mt-1 font-mono text-[11px] tabular-nums ${vc?.dataFile0 ? 'text-[#b7c2d0]' : 'text-rose-400'}`}>
                      {vc?.dataFile0 ? formatBytes(vc.dataFile0.size) : 'Not found in ' + (slot.selectedVersion || 'folder')}
                    </div>
                  </td>

                  {/* 1 -> Save Game Header */}
                  <td className="px-3 py-3 align-top">
                    <div className="font-mono text-xs text-[#edf4e9]">
                      {vc?.headerFile1 ? slot.targetHeaderFileName : 'Missing file 1'}
                    </div>
                    <div className={`mt-1 font-mono text-[11px] tabular-nums ${vc?.headerFile1 ? 'text-[#b7c2d0]' : 'text-amber-300'}`}>
                      {vc?.headerFile1 ? formatBytes(vc.headerFile1.size) : 'Not found in ' + (slot.selectedVersion || 'folder')}
                    </div>
                  </td>

                  {/* Manifest & Blobs (Inspector only) */}
                  <td className="px-3 py-3 align-top">
                    <div className="text-[11px] font-mono text-[#9bb092]">
                      {manifestSummary} · {blobsSummary}
                    </div>
                    <div className="mt-1 text-[11px] text-[#768a6e]">
                      Excluded from export · inspect only
                    </div>
                  </td>

                  {/* Validation Status */}
                  <td className="px-3 py-3 align-top">
                    {!slot.included ? (
                      <span className="text-xs text-[#6b7e63]">Excluded</span>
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
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9bf731]">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#84ee12]" aria-hidden="true" />
                        Ready
                      </span>
                    )}
                    {slotIssues.length > 0 && slot.included && (
                      <div className="mt-1 max-w-[260px] xl:max-w-none text-[11px] leading-snug text-[#8aa081]">
                        {slotIssues[0].code === 'MISSING_VERSION_DIR'
                          ? 'Missing v# subfolder'
                          : slotIssues[0].code === 'MISSING_PORT_0'
                          ? 'Missing inner "0" file'
                          : slotIssues[0].code === 'MISSING_PORT_1'
                          ? 'Missing inner "1" file'
                          : slotIssues[0].code === 'EMPTY_PORT_0'
                          ? '0-byte data file'
                          : slotIssues[0].code === 'UNUSUAL_SIZE_RATIO'
                          ? 'Header larger than data'
                          : `${slotIssues.length} note${slotIssues.length === 1 ? '' : 's'}`}
                      </div>
                    )}
                  </td>

                  {/* Inspect */}
                  <td className="px-4 py-3 align-top text-right">
                    <button
                      type="button"
                      onClick={() => onInspectSlot(slot.id)}
                      className="inline-flex items-center gap-1.5 rounded border border-[#2c3647] bg-[#0e180a] px-2.5 py-1.5 text-xs font-medium text-[#edf4e9] transition-colors hover:border-[#84ee12]/60 hover:text-[#c2fb7c] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84ee12]"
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
