import { useEffect, useState } from 'react';
import { AlertTriangle, FileText, FolderArchive, ShieldCheck } from 'lucide-react';
import type { ReverseSlotMapping } from '../types/save';
import { formatBytes, formatHexDump } from '../lib/format';
import { getReverseVersionContent } from '../lib/reverse';

interface ReverseInspectorPanelProps {
  slots: ReverseSlotMapping[];
  selectedSlotId: string | null;
  onSelectSlot: (slotId: string) => void;
}

type ReverseInspectorSubTab = 'manifest' | 'blobs' | 'files';

export function ReverseInspectorPanel({
  slots,
  selectedSlotId,
  onSelectSlot,
}: ReverseInspectorPanelProps) {
  const [subTab, setSubTab] = useState<ReverseInspectorSubTab>('manifest');
  const [blobHexPreview, setBlobHexPreview] = useState<string>('');
  const [blobPreviewName, setBlobPreviewName] = useState<string>('');

  const slot = slots.find((s) => s.id === selectedSlotId) ?? slots[0] ?? null;
  const vc = slot ? getReverseVersionContent(slot) : null;

  useEffect(() => {
    let cancelled = false;
    const loadBlobPeek = async () => {
      if (!vc || vc.blobsFiles.length === 0) {
        setBlobHexPreview('');
        setBlobPreviewName('');
        return;
      }
      const first = vc.blobsFiles[0];
      setBlobPreviewName(vc.blobsRelativePaths[first.path] ?? first.name);
      try {
        const buf = await first.file.slice(0, 256).arrayBuffer();
        if (!cancelled) {
          setBlobHexPreview(formatHexDump(new Uint8Array(buf), 256));
        }
      } catch {
        if (!cancelled) setBlobHexPreview('Unable to read blob preview.');
      }
    };
    void loadBlobPeek();
    return () => {
      cancelled = true;
    };
  }, [vc]);

  if (!slot) {
    return (
      <div className="rounded-lg border border-dashed border-[#2a3342] bg-[#10141b] px-6 py-14 text-center">
        <h3 className="font-display text-base font-semibold text-[#e6edf3]">
          No port containers loaded to inspect
        </h3>
        <p className="mx-auto mt-2 max-w-lg text-sm text-[#8b96a7]">
          Load a port save folder in the Mapping tab to inspect its{' '}
          <span className="font-mono text-[#c6d0dd]">manifest</span> hex,{' '}
          <span className="font-mono text-[#c6d0dd]">blobs</span>, and inner{' '}
          <span className="font-mono text-[#c6d0dd]">0</span> /{' '}
          <span className="font-mono text-[#c6d0dd]">1</span> file sizes before exporting to Save Garage.
        </p>
      </div>
    );
  }

  const analysis = slot.manifestAnalysis;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[260px_1fr] items-start">
      {/* Slot Selector Rail */}
      <aside className="rounded-lg border border-[#232a36] bg-[#12161d] overflow-hidden">
        <div className="border-b border-[#232a36] px-4 py-3">
          <h3 className="font-display text-xs font-semibold text-[#c6d0dd]">
            Port containers ({slots.length})
          </h3>
        </div>
        <div className="divide-y divide-[#1c232f]">
          {slots.map((s) => {
            const active = s.id === slot.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectSlot(s.id)}
                className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1a222f] text-[#f0f4f8]'
                    : 'text-[#8b96a7] hover:bg-[#161c26] hover:text-[#d7dee8]'
                }`}
              >
                <div className="font-mono text-xs font-semibold truncate">
                  {s.sourceFolderName}
                </div>
                <div className="mt-1 font-mono text-[11px] text-[#7c889b] truncate">
                  {s.selectedVersion || 'no v#'} → {s.targetFolderName}
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Inspector Body */}
      <div className="rounded-lg border border-[#232a36] bg-[#12161d] overflow-hidden min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a36] px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-[#f0f4f8] truncate">
              {slot.sourceFolderName}
              {slot.selectedVersion ? `/${slot.selectedVersion}/` : '/'}{' '}
              <span className="font-normal text-[#6f7b8e]">→</span>{' '}
              <span className="font-mono text-sm text-emerald-300">
                editable/{slot.targetFolderName}/
              </span>
            </h2>
            <p className="mt-1 text-xs text-[#8b96a7]">
              Read-only inspection of source port metadata. Only{' '}
              <span className="font-mono text-[#c6d0dd]">0</span> and{' '}
              <span className="font-mono text-[#c6d0dd]">1</span> are exported to Save Garage.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Port inspector sections"
            className="flex items-center gap-1 rounded-md bg-[#0f131a] p-1 border border-[#232a36]"
          >
            {(
              [
                { id: 'manifest', label: 'Manifest' },
                { id: 'blobs', label: 'Blobs' },
                { id: 'files', label: 'Files 0 & 1' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                role="tab"
                type="button"
                aria-selected={subTab === t.id}
                onClick={() => setSubTab(t.id)}
                className={`rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  subTab === t.id
                    ? 'bg-[#1f2735] text-[#f0f4f8]'
                    : 'text-[#8b96a7] hover:text-[#d7dee8]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Manifest */}
        {subTab === 'manifest' && (
          <div className="space-y-4 p-5">
            {vc?.manifestFile ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1c232f] pb-4">
                  <div className="flex items-center gap-2 text-sm font-medium text-[#f0f4f8]">
                    <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                    Port manifest (read-only · excluded from Save Garage export)
                  </div>
                  <div className="font-mono text-xs text-[#9fb0c7] tabular-nums">
                    Format: {analysis?.format ?? 'binary'} · {formatBytes(vc.manifestFile.size)}
                  </div>
                </div>

                {analysis?.format === 'binary' && analysis.offsetMatches.length > 0 && (
                  <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-100">
                    <div className="flex items-center gap-2 font-medium">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                      Detected uint32 size offsets inside binary manifest
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums text-amber-200/90">
                      {analysis.offsetMatches.map((m, idx) => (
                        <span key={idx}>
                          entry {m.entry}: 0x{m.offset.toString(16).padStart(4, '0')} ({m.endian}) = {m.value} B
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {analysis?.originalText !== null && analysis?.originalText !== undefined ? (
                  <div>
                    <div className="mb-2 text-xs font-medium text-[#b7c2d0]">
                      Manifest contents
                    </div>
                    <pre className="max-h-[420px] overflow-auto rounded-md border border-[#232a36] bg-[#0b0d11] p-4 font-mono text-[11px] leading-relaxed text-[#d7dee8]">
                      {analysis.originalText || '(empty file — 0 bytes)'}
                    </pre>
                  </div>
                ) : (
                  <div>
                    <div className="mb-2 text-xs font-medium text-[#b7c2d0]">
                      Binary manifest hex dump (first 256 bytes)
                    </div>
                    <pre className="max-h-[420px] overflow-auto rounded-md border border-[#232a36] bg-[#0b0d11] p-4 font-mono text-[11px] leading-relaxed text-[#c6d0dd]">
                      {analysis?.hexPreview ?? 'Reading manifest...'}
                    </pre>
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-md border border-dashed border-[#2a3342] bg-[#0f131a] p-8 text-center">
                <FileText className="mx-auto h-6 w-6 text-[#6f7b8e]" aria-hidden="true" />
                <h4 className="mt-3 font-display text-sm font-semibold text-[#e6edf3]">
                  No manifest file found in {slot.selectedVersion || 'this container'}
                </h4>
                <p className="mx-auto mt-1.5 max-w-md text-xs text-[#8b96a7]">
                  Save Garage does not use <span className="font-mono text-[#c6d0dd]">manifest</span> files, so you can still export <span className="font-mono text-[#c6d0dd]">0</span> and <span className="font-mono text-[#c6d0dd]">1</span> safely.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Blobs */}
        {subTab === 'blobs' && (
          <div className="space-y-4 p-5">
            {vc && vc.blobsType !== 'none' ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1c232f] pb-4">
                  <div className="text-sm font-medium text-[#f0f4f8]">
                    Port {vc.blobsType === 'directory' ? 'blobs/ directory' : 'blobs file'} (read-only · excluded from Save Garage export)
                  </div>
                  <div className="font-mono text-xs text-[#9fb0c7] tabular-nums">
                    {vc.blobsFiles.length} item(s) ·{' '}
                    {formatBytes(vc.blobsFiles.reduce((acc, f) => acc + f.size, 0))}
                  </div>
                </div>

                <div className="overflow-x-auto rounded-md border border-[#232a36]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#232a36] bg-[#0f131a] text-[#8b96a7]">
                        <th className="px-4 py-2.5 font-medium">Relative path</th>
                        <th className="px-4 py-2.5 font-medium text-right">Size</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1c232f] font-mono tabular-nums">
                      {vc.blobsFiles.map((bf) => (
                        <tr key={bf.path} className="hover:bg-[#161c26]">
                          <td className="px-4 py-2 text-[#e6edf3]">
                            {vc.blobsRelativePaths[bf.path] ?? bf.name}
                          </td>
                          <td className="px-4 py-2 text-right text-[#9fb0c7]">
                            {formatBytes(bf.size)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {blobHexPreview && (
                  <div>
                    <div className="mb-2 text-xs font-medium text-[#b7c2d0]">
                      Hex peek: <span className="font-mono text-[#e6edf3]">{blobPreviewName}</span> (first 256 bytes)
                    </div>
                    <pre className="max-h-[280px] overflow-auto rounded-md border border-[#232a36] bg-[#0b0d11] p-4 font-mono text-[11px] leading-relaxed text-[#c6d0dd]">
                      {blobHexPreview}
                    </pre>
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-md border border-dashed border-[#2a3342] bg-[#0f131a] p-8 text-center">
                <FolderArchive className="mx-auto h-6 w-6 text-[#6f7b8e]" aria-hidden="true" />
                <h4 className="mt-3 font-display text-sm font-semibold text-[#e6edf3]">
                  No blobs found in {slot.selectedVersion || 'this container'}
                </h4>
                <p className="mx-auto mt-1.5 max-w-md text-xs text-[#8b96a7]">
                  Save Garage slot folders only contain <span className="font-mono text-[#c6d0dd]">0000-Save Game Data</span> and <span className="font-mono text-[#c6d0dd]">0001-Save Game Header</span>.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Files 0 & 1 */}
        {subTab === 'files' && (
          <div className="grid grid-cols-1 gap-5 p-5 xl:grid-cols-2">
            {[
              {
                label: `0 → ${slot.targetDataFileName}`,
                file: vc?.dataFile0 ?? null,
                digest: slot.dataDigest,
              },
              {
                label: `1 → ${slot.targetHeaderFileName}`,
                file: vc?.headerFile1 ?? null,
                digest: slot.headerDigest,
              },
            ].map((entry) => (
              <div
                key={entry.label}
                className="space-y-3 rounded-md border border-[#232a36] bg-[#0f131a] p-4 min-w-0"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="font-mono text-xs font-semibold text-[#f0f4f8] truncate">
                      {entry.label}
                    </h4>
                    <div className="mt-0.5 font-mono text-[11px] text-[#8b96a7] truncate">
                      {entry.file
                        ? `from ${slot.selectedVersion || slot.sourceFolderName}/${entry.file.name}`
                        : 'Missing in port container'}
                    </div>
                  </div>
                  <div className="font-mono text-xs text-emerald-300 tabular-nums shrink-0">
                    {entry.file ? formatBytes(entry.file.size) : '—'}
                  </div>
                </div>

                {entry.file && entry.digest ? (
                  <>
                    <dl className="grid grid-cols-[88px_1fr] gap-y-1.5 gap-x-2 border-t border-[#1d2532] pt-3 text-[11px]">
                      <dt className="text-[#7c889b]">Exact bytes</dt>
                      <dd className="font-mono tabular-nums text-[#e6edf3]">
                        {entry.digest.size.toLocaleString()} B
                      </dd>
                      <dt className="text-[#7c889b]">Signature</dt>
                      <dd className="font-mono text-[#c6d0dd] truncate">{entry.digest.magicLabel}</dd>
                      <dt className="text-[#7c889b]">CRC32</dt>
                      <dd className="font-mono text-[#c6d0dd]">{entry.digest.crc32}</dd>
                      <dt className="text-[#7c889b]">SHA-256</dt>
                      <dd className="font-mono text-[#c6d0dd] break-all">{entry.digest.sha256}</dd>
                    </dl>
                    <pre className="max-h-[240px] overflow-auto rounded border border-[#232a36] bg-[#0b0d11] p-3 font-mono text-[10px] leading-relaxed text-[#b7c2d0]">
                      {entry.digest.hexPreview}
                    </pre>
                  </>
                ) : (
                  <p className="border-t border-[#1d2532] pt-3 text-xs text-[#7c889b]">
                    This file was not found inside the selected port container version.
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
