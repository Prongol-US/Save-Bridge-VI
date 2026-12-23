import { useRef, useState } from 'react';
import { FolderUp, FolderOpen, X, CheckCircle2, AlertCircle } from 'lucide-react';
import type { IngestedFile } from '../types/save';
import { readDroppedItems, readFileList } from '../lib/fileIngress';
import { formatBytes } from '../lib/format';

interface ReverseDropZonesProps {
  portFilesCount: number;
  portTotalBytes: number;
  portSlotCount: number;
  portRootFolder: string | null;
  refGarageFilesCount: number;
  refGarageSlotCount: number;
  refGarageRootName: string | null;
  refGarageTotalBytes: number;
  onPortFilesAdded: (files: IngestedFile[], mode: 'replace' | 'append') => void;
  onRefGarageFilesAdded: (files: IngestedFile[], mode: 'replace' | 'append') => void;
  onClearPort: () => void;
  onClearRefGarage: () => void;
  isProcessing: boolean;
}

export function ReverseDropZones({
  portFilesCount,
  portTotalBytes,
  portSlotCount,
  portRootFolder,
  refGarageFilesCount,
  refGarageSlotCount,
  refGarageRootName,
  refGarageTotalBytes,
  onPortFilesAdded,
  onRefGarageFilesAdded,
  onClearPort,
  onClearRefGarage,
  isProcessing,
}: ReverseDropZonesProps) {
  const [portDragActive, setPortDragActive] = useState(false);
  const [refDragActive, setRefDragActive] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);

  const portFolderInputRef = useRef<HTMLInputElement>(null);
  const refGarageInputRef = useRef<HTMLInputElement>(null);

  const handleDrop = async (
    event: React.DragEvent<HTMLDivElement>,
    target: 'port' | 'ref-garage'
  ) => {
    event.preventDefault();
    event.stopPropagation();
    setPortDragActive(false);
    setRefDragActive(false);
    setDropError(null);

    try {
      const files = await readDroppedItems(event.dataTransfer);
      if (files.length === 0) {
        setDropError('No readable files were detected in that drop. Try the Select Folder button instead.');
        return;
      }
      if (target === 'port') {
        onPortFilesAdded(files, portFilesCount > 0 ? 'append' : 'replace');
      } else {
        onRefGarageFilesAdded(files, 'replace');
      }
    } catch (err) {
      setDropError(err instanceof Error ? err.message : 'Failed to read dropped files.');
    }
  };

  return (
    <section aria-label="Port save source and optional Save Garage reference" className="space-y-3">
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
        {/* 01. Port Save Source */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setPortDragActive(true);
          }}
          onDragLeave={() => setPortDragActive(false)}
          onDrop={(e) => void handleDrop(e, 'port')}
          className={`flex flex-col justify-between rounded-lg border p-5 transition-colors duration-150 ${
            portDragActive
              ? 'border-[#84ee12] bg-[#7be300]/10'
              : 'border-[#1e3315] bg-[#080e06]'
          }`}
        >
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-[#f2f7ef]">
                  01. Port Save Source
                </h2>
                <p className="mt-1 text-xs text-[#8aa081]">
                  Drop an existing port save root folder (e.g.{' '}
                  <span className="font-mono text-[#c7d6bf]">00000000-0000-0000-0000-...</span>) or individual{' '}
                  <span className="font-mono text-[#c7d6bf]">Name~hash</span> slot folders.
                </p>
              </div>
              {portFilesCount > 0 && (
                <button
                  type="button"
                  onClick={onClearPort}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-[#8aa081] transition-colors hover:bg-[#1e2531] hover:text-[#f2f7ef] cursor-pointer whitespace-nowrap shrink-0"
                  title="Clear loaded port save files"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear
                </button>
              )}
            </div>

            {portFilesCount > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#b7c2d0]">
                <span className="inline-flex items-center gap-1.5 text-[#9bf731] font-medium">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {portSlotCount} port {portSlotCount === 1 ? 'container' : 'containers'} detected
                </span>
                {portRootFolder && (
                  <>
                    <span aria-hidden="true" className="text-[#4a5568]">·</span>
                    <span className="font-mono text-[#c7d6bf] truncate max-w-md" title={portRootFolder}>
                      {portRootFolder}
                    </span>
                  </>
                )}
                <span aria-hidden="true" className="text-[#4a5568]">·</span>
                <span className="font-mono tabular-nums">{portFilesCount} files</span>
                <span aria-hidden="true" className="text-[#4a5568]">·</span>
                <span className="font-mono tabular-nums">{formatBytes(portTotalBytes)}</span>
              </div>
            ) : (
              <p className="pt-2 font-mono text-[11px] leading-relaxed text-[#6b7e63]">
                Expected: Player~hash/v28/ (0 · 1 · blobs · manifest) — highest v# selected automatically
              </p>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => portFolderInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-md border border-[#2f3848] bg-[#0e180a] px-3.5 py-2 text-xs font-medium text-[#edf4e9] transition-colors hover:border-[#44782d] hover:bg-[#16260f] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84ee12]"
            >
              <FolderUp className="h-3.5 w-3.5 text-[#84ee12]" aria-hidden="true" />
              {portFilesCount > 0 ? 'Add Port Folder' : 'Select Port Folder'}
            </button>

            <input
              ref={portFolderInputRef}
              type="file"
              multiple
              webkitdirectory=""
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  onPortFilesAdded(readFileList(e.target.files), portFilesCount > 0 ? 'append' : 'replace');
                  e.target.value = '';
                }
              }}
            />
          </div>
        </div>

        {/* 02. Output Format / Optional Reference Save Garage Folder */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setRefDragActive(true);
          }}
          onDragLeave={() => setRefDragActive(false)}
          onDrop={(e) => void handleDrop(e, 'ref-garage')}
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
                  02. Output Format / Optional Reference Save Garage Folder
                </h2>
                <p className="mt-1 text-xs text-[#8aa081]">
                  Drop an existing Save Garage <span className="font-mono text-[#c7d6bf]">editable</span> folder to match original numbered prefixes (<span className="font-mono text-[#c7d6bf]">0000-Player</span>, <span className="font-mono text-[#c7d6bf]">0001-SARC0000</span>, etc.).
                </p>
              </div>
              {refGarageFilesCount > 0 && (
                <button
                  type="button"
                  onClick={onClearRefGarage}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-[#8aa081] transition-colors hover:bg-[#1e2531] hover:text-[#f2f7ef] cursor-pointer whitespace-nowrap shrink-0"
                  title="Clear optional Save Garage reference"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear
                </button>
              )}
            </div>

            {refGarageFilesCount > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#b7c2d0]">
                <span className="inline-flex items-center gap-1.5 text-[#9bf731] font-medium">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {refGarageSlotCount} reference {refGarageSlotCount === 1 ? 'slot' : 'slots'} loaded
                </span>
                {refGarageRootName && (
                  <>
                    <span aria-hidden="true" className="text-[#4a5568]">·</span>
                    <span className="font-mono text-[#c7d6bf] truncate max-w-md">
                      {refGarageRootName}/
                    </span>
                  </>
                )}
                <span aria-hidden="true" className="text-[#4a5568]">·</span>
                <span className="font-mono tabular-nums">{formatBytes(refGarageTotalBytes)}</span>
              </div>
            ) : (
              <p className="pt-2 font-mono text-[11px] leading-relaxed text-[#6b7e63]">
                Default if omitted: 0000-Player · 0001-SARC0000 · 0002-SARC0015 · 0003-SettingsProfileSettings
              </p>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => refGarageInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-md border border-[#2f3848] bg-[#0e180a] px-3.5 py-2 text-xs font-medium text-[#edf4e9] transition-colors hover:border-[#44782d] hover:bg-[#16260f] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84ee12]"
            >
              <FolderOpen className="h-3.5 w-3.5 text-[#9bb092]" aria-hidden="true" />
              {refGarageFilesCount > 0 ? 'Replace Reference editable/' : 'Select Reference editable/'}
            </button>

            <input
              ref={refGarageInputRef}
              type="file"
              multiple
              webkitdirectory=""
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  onRefGarageFilesAdded(readFileList(e.target.files), 'replace');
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
