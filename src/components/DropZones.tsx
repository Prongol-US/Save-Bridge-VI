import { useRef, useState } from 'react';
import { FolderUp, FileUp, FolderOpen, X, CheckCircle2, AlertCircle } from 'lucide-react';
import type { IngestedFile } from '../types/save';
import { readDroppedItems, readFileList } from '../lib/fileIngress';
import { formatBytes } from '../lib/format';

interface DropZonesProps {
  sourceFilesCount: number;
  sourceTotalBytes: number;
  sourceSlotCount: number;
  sourceMetaCount: number;
  refFilesCount: number;
  refSlotCount: number;
  refRootFolder: string | null;
  refTotalBytes: number;
  onSourceFilesAdded: (files: IngestedFile[], mode: 'replace' | 'append') => void;
  onReferenceFilesAdded: (files: IngestedFile[], mode: 'replace' | 'append') => void;
  onClearSource: () => void;
  onClearReference: () => void;
  isProcessing: boolean;
}

export function DropZones({
  sourceFilesCount,
  sourceTotalBytes,
  sourceSlotCount,
  sourceMetaCount,
  refFilesCount,
  refSlotCount,
  refRootFolder,
  refTotalBytes,
  onSourceFilesAdded,
  onReferenceFilesAdded,
  onClearSource,
  onClearReference,
  isProcessing,
}: DropZonesProps) {
  const [sourceDragActive, setSourceDragActive] = useState(false);
  const [refDragActive, setRefDragActive] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);

  const sourceFolderInputRef = useRef<HTMLInputElement>(null);
  const sourceFilesInputRef = useRef<HTMLInputElement>(null);
  const refFolderInputRef = useRef<HTMLInputElement>(null);

  const handleDrop = async (
    event: React.DragEvent<HTMLDivElement>,
    target: 'source' | 'reference'
  ) => {
    event.preventDefault();
    event.stopPropagation();
    setSourceDragActive(false);
    setRefDragActive(false);
    setDropError(null);

    try {
      const files = await readDroppedItems(event.dataTransfer);
      if (files.length === 0) {
        setDropError('No readable files were detected in that drop. Try the Select Folder button instead.');
        return;
      }
      if (target === 'source') {
        onSourceFilesAdded(files, sourceFilesCount > 0 ? 'append' : 'replace');
      } else {
        onReferenceFilesAdded(files, 'replace');
      }
    } catch (err) {
      setDropError(err instanceof Error ? err.message : 'Failed to read dropped files.');
    }
  };

  return (
    <section aria-label="Source and reference folders" className="space-y-3">
      {dropError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-md border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
          <span>{dropError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 items-stretch">
        {/* Source Save Garage Drop Zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setSourceDragActive(true);
          }}
          onDragLeave={() => setSourceDragActive(false)}
          onDrop={(e) => void handleDrop(e, 'source')}
          className={`flex flex-col justify-between rounded-lg border p-5 transition-colors duration-150 ${
            sourceDragActive
              ? 'border-[#84ee12] bg-[#7be300]/10'
              : 'border-[#1e3315] bg-[#080e06]'
          }`}
        >
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-[#f2f7ef]">
                  01. Save Garage Source
                </h2>
                <p className="mt-1 text-xs text-[#8aa081]">
                  Drop an <span className="font-mono text-[#c7d6bf]">editable</span> folder, individual{' '}
                  <span className="font-mono text-[#c7d6bf]">000X-Name</span> slots, or save files.
                </p>
              </div>
              {sourceFilesCount > 0 && (
                <button
                  type="button"
                  onClick={onClearSource}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-[#8aa081] transition-colors hover:bg-[#1e2531] hover:text-[#f2f7ef] cursor-pointer whitespace-nowrap shrink-0"
                  title="Clear loaded Save Garage files"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear
                </button>
              )}
            </div>

            {sourceFilesCount > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#b7c2d0]">
                <span className="inline-flex items-center gap-1.5 text-[#9bf731] font-medium">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {sourceSlotCount} {sourceSlotCount === 1 ? 'slot' : 'slots'} detected
                </span>
                <span aria-hidden="true" className="text-[#4a5568]">·</span>
                <span className="font-mono tabular-nums">{sourceFilesCount} files</span>
                <span aria-hidden="true" className="text-[#4a5568]">·</span>
                <span className="font-mono tabular-nums">{formatBytes(sourceTotalBytes)}</span>
                {sourceMetaCount > 0 && (
                  <>
                    <span aria-hidden="true" className="text-[#4a5568]">·</span>
                    <span>{sourceMetaCount} metadata JSON</span>
                  </>
                )}
              </div>
            ) : (
              <p className="pt-2 font-mono text-[11px] leading-relaxed text-[#6b7e63]">
                Expected: editable/0000-Player/0000-Save Game Data · 0001-Save Game Header
              </p>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => sourceFolderInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-md border border-[#2f3848] bg-[#0e180a] px-3.5 py-2 text-xs font-medium text-[#edf4e9] transition-colors hover:border-[#44782d] hover:bg-[#16260f] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84ee12]"
            >
              <FolderUp className="h-3.5 w-3.5 text-[#84ee12]" aria-hidden="true" />
              {sourceFilesCount > 0 ? 'Add Slot Folder' : 'Select Folder'}
            </button>
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => sourceFilesInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-md border border-[#262f3e] bg-transparent px-3.5 py-2 text-xs font-medium text-[#b7c2d0] transition-colors hover:border-[#3c485c] hover:text-[#f2f7ef] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84ee12]"
            >
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
              Select Files
            </button>

            <input
              ref={sourceFolderInputRef}
              type="file"
              multiple
              webkitdirectory=""
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  onSourceFilesAdded(readFileList(e.target.files), sourceFilesCount > 0 ? 'append' : 'replace');
                  e.target.value = '';
                }
              }}
            />
            <input
              ref={sourceFilesInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  onSourceFilesAdded(readFileList(e.target.files), sourceFilesCount > 0 ? 'append' : 'replace');
                  e.target.value = '';
                }
              }}
            />
          </div>
        </div>

        {/* Optional Reference Port Folder Drop Zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setRefDragActive(true);
          }}
          onDragLeave={() => setRefDragActive(false)}
          onDrop={(e) => void handleDrop(e, 'reference')}
          className={`flex flex-col justify-between rounded-lg border p-5 transition-colors duration-150 ${
            refDragActive
              ? 'border-[#84ee12] bg-[#7be300]/10'
              : 'border-[#1e3315] bg-[#080e06]'
          }`}
        >
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-[#f2f7ef]">
                  02. Reference Port Folder (Optional)
                </h2>
                <p className="mt-1 text-xs text-[#8aa081]">
                  Drop an existing port save root to auto-match <span className="font-mono text-[#c7d6bf]">~hash</span> names and preserve <span className="font-mono text-[#c7d6bf]">blobs</span> and <span className="font-mono text-[#c7d6bf]">manifest</span>.
                </p>
              </div>
              {refFilesCount > 0 && (
                <button
                  type="button"
                  onClick={onClearReference}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-[#8aa081] transition-colors hover:bg-[#1e2531] hover:text-[#f2f7ef] cursor-pointer whitespace-nowrap shrink-0"
                  title="Clear reference port folder"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear
                </button>
              )}
            </div>

            {refFilesCount > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#b7c2d0]">
                <span className="inline-flex items-center gap-1.5 text-[#9bf731] font-medium">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {refSlotCount} reference {refSlotCount === 1 ? 'container' : 'containers'}
                </span>
                {refRootFolder && (
                  <>
                    <span aria-hidden="true" className="text-[#4a5568]">·</span>
                    <span className="font-mono text-[#c7d6bf] truncate max-w-md" title={refRootFolder}>
                      {refRootFolder}
                    </span>
                  </>
                )}
                <span aria-hidden="true" className="text-[#4a5568]">·</span>
                <span className="font-mono tabular-nums">{formatBytes(refTotalBytes)}</span>
              </div>
            ) : (
              <p className="pt-2 font-mono text-[11px] leading-relaxed text-[#6b7e63]">
                Example: Player~333dc56ddffd8ea0/v12/ (0 · 1 · blobs · manifest)
              </p>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => refFolderInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-md border border-[#2f3848] bg-[#0e180a] px-3.5 py-2 text-xs font-medium text-[#edf4e9] transition-colors hover:border-[#44782d] hover:bg-[#16260f] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84ee12]"
            >
              <FolderOpen className="h-3.5 w-3.5 text-[#9bb092]" aria-hidden="true" />
              {refFilesCount > 0 ? 'Replace Reference Folder' : 'Select Reference Folder'}
            </button>

            <input
              ref={refFolderInputRef}
              type="file"
              multiple
              webkitdirectory=""
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  onReferenceFilesAdded(readFileList(e.target.files), 'replace');
                  e.target.value = '';
                }
              }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
