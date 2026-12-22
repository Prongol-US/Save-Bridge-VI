import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  File,
  Folder,
  FolderOutput,
  AlertTriangle,
} from 'lucide-react';
import type {
  ExportOptions,
  FreshBlobsMode,
  OutputTreeNode,
} from '../types/save';
import { formatBytes } from '../lib/format';
import { supportsDirectoryPicker } from '../lib/fileIngress';

interface OutputTreeViewProps {
  tree: OutputTreeNode[];
  options: ExportOptions;
  onChangeOptions: (next: Partial<ExportOptions>) => void;
  includedSlotCount: number;
  errorCount: number;
  onExportZip: () => void;
  onWriteDirect: () => void;
  activeProfileName?: string | null;
  onPortToActiveProfile?: () => void;
  isExporting: boolean;
}

function TreeBranch({
  node,
  depth,
}: {
  node: OutputTreeNode;
  depth: number;
}) {
  const [expanded, setExpanded] = useState(true);
  const isFolder = node.kind === 'folder';

  return (
    <div>
      <div
        className="flex items-center justify-between gap-4 rounded px-2 py-1.5 text-xs hover:bg-[#171d27]"
        style={{ paddingLeft: `${depth * 18 + 8}px` }}
      >
        <div className="flex items-center gap-2 min-w-0">
          {isFolder ? (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="flex items-center gap-1.5 text-left font-mono font-medium text-[#f0f4f8] cursor-pointer min-w-0"
            >
              {expanded ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#6f7b8e]" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#6f7b8e]" aria-hidden="true" />
              )}
              <Folder className="h-3.5 w-3.5 shrink-0 text-emerald-400/90" aria-hidden="true" />
              <span className="truncate">{node.name}/</span>
            </button>
          ) : (
            <div className="flex items-center gap-2 pl-5 font-mono text-[#e6edf3] min-w-0">
              <File className="h-3.5 w-3.5 shrink-0 text-[#7c889b]" aria-hidden="true" />
              <span className="truncate font-semibold">{node.name}</span>
              {node.warning && (
                <span className="inline-flex items-center gap-1 text-[11px] font-sans text-amber-300 shrink-0">
                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                  {node.warning}
                </span>
              )}
            </div>
          )}
        </div>

        {!isFolder && (
          <div className="flex items-center gap-3 shrink-0 text-[11px]">
            <span className="hidden sm:inline text-[#7c889b] truncate max-w-md">
              {node.originLabel}
            </span>
            <span className="font-mono tabular-nums text-[#b7c2d0] w-[76px] text-right">
              {formatBytes(node.size ?? 0)}
            </span>
          </div>
        )}
      </div>

      {isFolder && expanded && node.children?.length ? (
        <div>
          {node.children.map((child) => (
            <TreeBranch key={child.path} node={child} depth={depth + 1} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function OutputTreeView({
  tree,
  options,
  onChangeOptions,
  includedSlotCount,
  errorCount,
  onExportZip,
  onWriteDirect,
  activeProfileName,
  onPortToActiveProfile,
  isExporting,
}: OutputTreeViewProps) {
  const canUseDirectWrite = supportsDirectoryPicker();

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_340px] items-start">
      {/* Live Output Directory Tree */}
      <section className="rounded-lg border border-[#232a36] bg-[#12161d] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232a36] px-5 py-3.5">
          <div>
            <h2 className="font-display text-base font-semibold text-[#f0f4f8]">
              Compatible Output Hierarchy
            </h2>
            <p className="mt-0.5 text-xs text-[#8b96a7]">
              Files <span className="font-mono text-[#c6d0dd]">0</span> and{' '}
              <span className="font-mono text-[#c6d0dd]">1</span> are exported with zero file extensions.
            </p>
          </div>
          <div className="font-mono text-xs text-[#9fb0c7] tabular-nums">
            {includedSlotCount} slot{includedSlotCount === 1 ? '' : 's'} included
          </div>
        </div>

        <div className="p-3 min-h-[260px] max-h-[540px] overflow-auto">
          {tree.length === 0 ? (
            <div className="px-4 py-12 text-center text-sm text-[#8b96a7]">
              No included save slots to preview. Upload a Save Garage folder and check at least one slot in the Mapping tab.
            </div>
          ) : (
            tree.map((node) => <TreeBranch key={node.path} node={node} depth={0} />)
          )}
        </div>
      </section>

      {/* Export Settings & Actions */}
      <aside className="rounded-lg border border-[#232a36] bg-[#12161d] p-5 space-y-5">
        <div>
          <h3 className="font-display text-sm font-semibold text-[#f0f4f8]">
            Export Options
          </h3>
          <p className="mt-1 text-xs text-[#8b96a7]">
            Control how the folder tree and fresh container defaults are packaged.
          </p>
        </div>

        <div className="space-y-4 text-xs">
          <div>
            <label
              htmlFor="zip-filename"
              className="block font-medium text-[#c6d0dd] mb-1.5"
            >
              ZIP archive name
            </label>
            <input
              id="zip-filename"
              type="text"
              value={options.zipFileName}
              onChange={(e) => onChangeOptions({ zipFileName: e.target.value })}
              placeholder="compatible-save-export"
              className="w-full rounded-md border border-[#2a3342] bg-[#0f131a] px-3 py-2 font-mono text-xs text-[#f0f4f8] focus:border-emerald-400 focus:outline-none"
            />
          </div>

          <div className="space-y-2 border-t border-[#1c232f] pt-4">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={options.includeRootFolder}
                onChange={(e) => onChangeOptions({ includeRootFolder: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-[#394559] bg-[#181d26] accent-emerald-500"
              />
              <span>
                <span className="block font-medium text-[#e6edf3]">Wrap inside root folder</span>
                <span className="text-[#7c889b]">
                  Optional container folder (e.g. <span className="font-mono">00000000-0000-0000-0000-...</span>)
                </span>
              </span>
            </label>

            {options.includeRootFolder && (
              <input
                type="text"
                value={options.rootFolderName}
                onChange={(e) => onChangeOptions({ rootFolderName: e.target.value })}
                aria-label="Root wrapper folder name"
                placeholder="00000000-0000-0000-0000-000000000000"
                className="w-full rounded-md border border-[#2a3342] bg-[#0f131a] px-3 py-1.5 font-mono text-[11px] text-[#f0f4f8] focus:border-emerald-400 focus:outline-none"
              />
            )}
          </div>

          <div className="border-t border-[#1c232f] pt-4">
            <label
              htmlFor="fresh-blobs-mode"
              className="block font-medium text-[#c6d0dd] mb-1.5"
            >
              Fresh container <span className="font-mono">blobs</span> (when no reference)
            </label>
            <select
              id="fresh-blobs-mode"
              value={options.freshBlobsMode}
              onChange={(e) =>
                onChangeOptions({ freshBlobsMode: e.target.value as FreshBlobsMode })
              }
              className="w-full rounded-md border border-[#2a3342] bg-[#0f131a] px-3 py-2 text-xs text-[#f0f4f8] focus:border-emerald-400 focus:outline-none"
            >
              <option value="empty-file">Create empty blobs file</option>
              <option value="empty-dir">Create empty blobs/ folder</option>
              <option value="omit">Omit blobs when unreferenced</option>
            </select>
            <p className="mt-1.5 text-[11px] text-[#7c889b]">
              Reference <span className="font-mono">blobs</span> are always preserved untouched regardless of this setting.
            </p>
          </div>

          <div className="border-t border-[#1c232f] pt-4">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={options.preserveExtraReferenceFiles}
                onChange={(e) =>
                  onChangeOptions({ preserveExtraReferenceFiles: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 rounded border-[#394559] bg-[#181d26] accent-emerald-500"
              />
              <span>
                <span className="block font-medium text-[#e6edf3]">Keep extra reference files</span>
                <span className="text-[#7c889b]">
                  Copy any other files inside the reference <span className="font-mono">v#</span> folder.
                </span>
              </span>
            </label>
          </div>
        </div>

        {errorCount > 0 && (
          <div className="flex items-start gap-2 rounded-md border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" aria-hidden="true" />
            <span>
              {errorCount} validation error{errorCount === 1 ? '' : 's'} detected. Review the Mapping tab before copying exported files over your live save.
            </span>
          </div>
        )}

        <div className="space-y-2.5 border-t border-[#1c232f] pt-4">
          {activeProfileName && onPortToActiveProfile && (
            <button
              type="button"
              disabled={includedSlotCount === 0 || isExporting}
              onClick={onPortToActiveProfile}
              className="flex w-full items-center justify-center gap-2 rounded-md bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-[#041f15] transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-[#1c232f] disabled:text-[#667184] cursor-pointer"
            >
              <FolderOutput className="h-4 w-4" aria-hidden="true" />
              Port to {activeProfileName} (Auto-Backup)
            </button>
          )}

          <button
            type="button"
            disabled={includedSlotCount === 0 || isExporting}
            onClick={onExportZip}
            className={
              activeProfileName && onPortToActiveProfile
                ? 'flex w-full items-center justify-center gap-2 rounded-md border border-[#2f3848] bg-[#181d26] px-4 py-2.5 text-xs font-medium text-[#e6edf3] transition-colors hover:border-[#435066] hover:bg-[#1f2633] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer'
                : 'flex w-full items-center justify-center gap-2 rounded-md bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-[#041f15] transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-[#1c232f] disabled:text-[#667184] cursor-pointer'
            }
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Download Compatible Folder (.ZIP)
          </button>

          <button
            type="button"
            disabled={includedSlotCount === 0 || isExporting || !canUseDirectWrite}
            onClick={onWriteDirect}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-[#2f3848] bg-[#181d26] px-4 py-2.5 text-xs font-medium text-[#e6edf3] transition-colors hover:border-[#435066] hover:bg-[#1f2633] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            <FolderOutput className="h-4 w-4 text-[#9fb0c7]" aria-hidden="true" />
            Write Directly to Folder
          </button>

          <p className="text-[11px] leading-relaxed text-[#7c889b]">
            {canUseDirectWrite
              ? 'Direct folder writing requires Chromium permissions and may be restricted inside embedded frames. If blocked, download the .ZIP archive, extract it, and copy the folders into your port save directory.'
              : 'Your browser does not support direct folder writing (File System Access API). Use Download Compatible Folder (.ZIP), then extract before copying over your save folder.'}
          </p>
        </div>
      </aside>
    </div>
  );
}
