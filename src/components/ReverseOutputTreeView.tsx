import { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  File,
  Folder,
  FolderOutput,
} from 'lucide-react';
import type { OutputTreeNode, ReverseExportOptions } from '../types/save';
import { formatBytes } from '../lib/format';
import { supportsDirectoryPicker } from '../lib/fileIngress';

interface ReverseOutputTreeViewProps {
  tree: OutputTreeNode[];
  options: ReverseExportOptions;
  onChangeOptions: (next: Partial<ReverseExportOptions>) => void;
  includedSlotCount: number;
  errorCount: number;
  onExportZip: () => void;
  onWriteDirect: () => void;
  isExporting: boolean;
}

function ReverseTreeBranch({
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
            <ReverseTreeBranch key={child.path} node={child} depth={depth + 1} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ReverseOutputTreeView({
  tree,
  options,
  onChangeOptions,
  includedSlotCount,
  errorCount,
  onExportZip,
  onWriteDirect,
  isExporting,
}: ReverseOutputTreeViewProps) {
  const canUseDirectWrite = supportsDirectoryPicker();

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_340px] items-start">
      {/* Live Save Garage Output Tree */}
      <section className="rounded-lg border border-[#232a36] bg-[#12161d] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232a36] px-5 py-3.5">
          <div>
            <h2 className="font-display text-base font-semibold text-[#f0f4f8]">
              Save Garage Output Hierarchy
            </h2>
            <p className="mt-0.5 text-xs text-[#8b96a7]">
              Strips <span className="font-mono text-[#c6d0dd]">~hash</span> and{' '}
              <span className="font-mono text-[#c6d0dd]">v#</span> wrappers, renames{' '}
              <span className="font-mono text-[#c6d0dd]">0</span>/<span className="font-mono text-[#c6d0dd]">1</span>, and excludes <span className="font-mono text-[#c6d0dd]">manifest</span> and <span className="font-mono text-[#c6d0dd]">blobs</span>.
            </p>
          </div>
          <div className="font-mono text-xs text-[#9fb0c7] tabular-nums">
            {includedSlotCount} slot{includedSlotCount === 1 ? '' : 's'} included
          </div>
        </div>

        <div className="p-3 min-h-[260px] max-h-[540px] overflow-auto">
          {tree.length === 0 ? (
            <div className="px-4 py-12 text-center text-sm text-[#8b96a7]">
              No included port containers to preview. Drop a port save folder and check at least one slot in the Mapping tab.
            </div>
          ) : (
            tree.map((node) => <ReverseTreeBranch key={node.path} node={node} depth={0} />)
          )}
        </div>
      </section>

      {/* Reverse Export Options */}
      <aside className="rounded-lg border border-[#232a36] bg-[#12161d] p-5 space-y-5">
        <div>
          <h3 className="font-display text-sm font-semibold text-[#f0f4f8]">
            Save Garage Export Options
          </h3>
          <p className="mt-1 text-xs text-[#8b96a7]">
            Configure how the exported <span className="font-mono text-[#c6d0dd]">editable</span> structure is packaged.
          </p>
        </div>

        <div className="space-y-4 text-xs">
          <div>
            <label
              htmlFor="reverse-zip-filename"
              className="block font-medium text-[#c6d0dd] mb-1.5"
            >
              ZIP archive name
            </label>
            <input
              id="reverse-zip-filename"
              type="text"
              value={options.zipFileName}
              onChange={(e) => onChangeOptions({ zipFileName: e.target.value })}
              placeholder="savegarage-editable-export"
              className="w-full rounded-md border border-[#2a3342] bg-[#0f131a] px-3 py-2 font-mono text-xs text-[#f0f4f8] focus:border-emerald-400 focus:outline-none"
            />
          </div>

          <div className="space-y-2 border-t border-[#1c232f] pt-4">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={options.wrapInEditableFolder}
                onChange={(e) => onChangeOptions({ wrapInEditableFolder: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-[#394559] bg-[#181d26] accent-emerald-500"
              />
              <span>
                <span className="block font-medium text-[#e6edf3]">
                  Wrap inside <span className="font-mono">editable/</span> root folder
                </span>
                <span className="text-[#7c889b]">
                  Uncheck to export <span className="font-mono">000X-Name/</span> folders directly at the ZIP root.
                </span>
              </span>
            </label>
          </div>
        </div>

        {errorCount > 0 && (
          <div className="flex items-start gap-2 rounded-md border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" aria-hidden="true" />
            <span>
              {errorCount} validation error{errorCount === 1 ? '' : 's'} detected. Check the Mapping tab for missing <span className="font-mono">v#</span>, <span className="font-mono">0</span>, or <span className="font-mono">1</span> files.
            </span>
          </div>
        )}

        <div className="space-y-2.5 border-t border-[#1c232f] pt-4">
          <button
            type="button"
            disabled={includedSlotCount === 0 || isExporting}
            onClick={onExportZip}
            className="flex w-full items-center justify-center gap-2 rounded-md bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-[#041f15] transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-[#1c232f] disabled:text-[#667184] cursor-pointer"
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
              ? 'Direct folder writing requires Chromium permissions and may be restricted inside embedded frames. If blocked, download savegarage-editable-export.zip and extract it.'
              : 'Your browser does not support direct folder writing (File System Access API). Download savegarage-editable-export.zip and extract it.'}
          </p>
        </div>
      </aside>
    </div>
  );
}
