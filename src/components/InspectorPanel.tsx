import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileCode2, FolderArchive, ShieldCheck } from 'lucide-react';
import type {
  ManifestMode,
  MetadataFileRecord,
  ReferenceSlot,
  SaveSlotMapping,
} from '../types/save';
import { formatBytes, formatHexDump } from '../lib/format';
import { getCandidateFileById, getSelectedReferenceVersion } from '../lib/parser';

interface InspectorPanelProps {
  slots: SaveSlotMapping[];
  selectedSlotId: string | null;
  onSelectSlot: (slotId: string) => void;
  refSlots: Record<string, ReferenceSlot>;
  rootMetadata: MetadataFileRecord[];
  onUpdateManifestMode: (slotId: string, mode: ManifestMode) => void;
}

type InspectorSubTab = 'manifest' | 'blobs' | 'files' | 'metadata';

export function InspectorPanel({
  slots,
  selectedSlotId,
  onSelectSlot,
  refSlots,
  rootMetadata,
  onUpdateManifestMode,
}: InspectorPanelProps) {
  const [subTab, setSubTab] = useState<InspectorSubTab>('manifest');
  const [blobHexPreview, setBlobHexPreview] = useState<string>('');
  const [blobPreviewName, setBlobPreviewName] = useState<string>('');

  const slot = slots.find((s) => s.id === selectedSlotId) ?? slots[0] ?? null;
  const refVersion = slot ? getSelectedReferenceVersion(slot, refSlots) : null;

  useEffect(() => {
    let cancelled = false;
    const loadBlobPeek = async () => {
      if (!refVersion || refVersion.blobsFiles.length === 0) {
        setBlobHexPreview('');
        setBlobPreviewName('');
        return;
      }
      const first = refVersion.blobsFiles[0];
      setBlobPreviewName(refVersion.blobsRelativePaths[first.path] ?? first.name);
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
  }, [refVersion]);

  if (!slot) {
    return (
      <div className="rounded-lg border border-dashed border-[#26421a] bg-[#10141b] px-6 py-14 text-center">
        <h3 className="font-display text-base font-semibold text-[#edf4e9]">
          Nothing to inspect yet
        </h3>
        <p className="mx-auto mt-2 max-w-lg text-sm text-[#8aa081]">
          Load a Save Garage folder in the Mapping tab to inspect manifests, blobs, SHA-256 digests, magic byte signatures, and uploaded metadata JSON files.
        </p>
      </div>
    );
  }

  const dataFile = getCandidateFileById(slot, slot.dataFileId);
  const headerFile = getCandidateFileById(slot, slot.headerFileId);
  const analysis = slot.manifestAnalysis;
  const allMeta = [...slot.localMetadata, ...rootMetadata];

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[260px_1fr] items-start">
      {/* Slot Selector Rail */}
      <aside className="rounded-lg border border-[#1e3315] bg-[#080e06] overflow-hidden">
        <div className="border-b border-[#1e3315] px-4 py-3">
          <h3 className="font-display text-xs font-semibold text-[#c7d6bf]">
            Loaded slots ({slots.length})
          </h3>
        </div>
        <div className="divide-y divide-[#14220e]">
          {slots.map((s) => {
            const active = s.id === slot.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectSlot(s.id)}
                className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1a222f] text-[#f2f7ef]'
                    : 'text-[#8aa081] hover:bg-[#161c26] hover:text-[#dce8d5]'
                }`}
              >
                <div className="font-mono text-xs font-semibold truncate">
                  {s.sourceFolderName}
                </div>
                <div className="mt-1 font-mono text-[11px] text-[#768a6e] truncate">
                  {s.targetFolderName}/{s.targetVersion}
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Inspector Body */}
      <div className="rounded-lg border border-[#1e3315] bg-[#080e06] overflow-hidden min-w-0">
        {/* Top Summary & Sub-tabs */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1e3315] px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-[#f2f7ef] truncate">
              {slot.sourceFolderName}{' '}
              <span className="font-normal text-[#6b7e63]">→</span>{' '}
              <span className="font-mono text-sm text-[#9bf731]">
                {slot.targetFolderName}/{slot.targetVersion}/
              </span>
            </h2>
            <p className="mt-1 text-xs text-[#8aa081]">
              {refVersion
                ? `Matched reference container ${slot.matchedReferenceKey} (${refVersion.version})`
                : 'No reference container matched — fresh container defaults apply'}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Inspector sections"
            className="flex items-center gap-1 rounded-md bg-[#040803] p-1 border border-[#1e3315]"
          >
            {(
              [
                { id: 'manifest', label: 'Manifest' },
                { id: 'blobs', label: 'Blobs' },
                { id: 'files', label: 'Files 0 & 1' },
                { id: 'metadata', label: `Metadata (${allMeta.length})` },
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
                    ? 'bg-[#1f2735] text-[#f2f7ef]'
                    : 'text-[#8aa081] hover:text-[#dce8d5]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Sub-tab: Manifest */}
        {subTab === 'manifest' && (
          <div className="space-y-5 p-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#14220e] pb-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-medium text-[#f2f7ef]">
                  <ShieldCheck className="h-4 w-4 text-[#84ee12]" aria-hidden="true" />
                  Manifest Handling Mode
                </div>
                <p className="text-xs text-[#8aa081]">
                  {analysis?.note ?? 'Analyzing manifest contents...'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {refVersion?.manifestFile && (
                  <button
                    type="button"
                    onClick={() => onUpdateManifestMode(slot.id, 'preserve')}
                    className={`rounded-md border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      slot.manifestMode === 'preserve'
                        ? 'border-[#84ee12]/70 bg-[#7be300]/15 text-[#c2fb7c]'
                        : 'border-[#26421a] bg-[#040803] text-[#b7c2d0] hover:text-[#f2f7ef]'
                    }`}
                  >
                    Preserve exact reference
                  </button>
                )}
                {analysis?.canAutoSync && (
                  <button
                    type="button"
                    onClick={() => onUpdateManifestMode(slot.id, 'sync')}
                    className={`rounded-md border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      slot.manifestMode === 'sync'
                        ? 'border-[#84ee12]/70 bg-[#7be300]/15 text-[#c2fb7c]'
                        : 'border-[#26421a] bg-[#040803] text-[#b7c2d0] hover:text-[#f2f7ef]'
                    }`}
                  >
                    Sync entry 0 &amp; 1
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onUpdateManifestMode(slot.id, 'generate')}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    slot.manifestMode === 'generate'
                      ? 'border-[#84ee12]/70 bg-[#7be300]/15 text-[#c2fb7c]'
                      : 'border-[#26421a] bg-[#040803] text-[#b7c2d0] hover:text-[#f2f7ef]'
                  }`}
                >
                  Generate fresh JSON
                </button>
              </div>
            </div>

            {/* Metadata row */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#9bb092] font-mono tabular-nums">
              <span>Source: {analysis?.source ?? 'pending'}</span>
              <span aria-hidden="true" className="text-[#4a5568]">·</span>
              <span>Format: {analysis?.format ?? 'unknown'}</span>
              {refVersion?.manifestFile && (
                <>
                  <span aria-hidden="true" className="text-[#4a5568]">·</span>
                  <span>Reference size: {formatBytes(refVersion.manifestFile.size)}</span>
                </>
              )}
              {slot.manifestMode === 'sync' && analysis?.syncedChanges.length ? (
                <>
                  <span aria-hidden="true" className="text-[#4a5568]">·</span>
                  <span className="text-[#9bf731]">
                    {analysis.syncedChanges.length} field update(s)
                  </span>
                </>
              ) : null}
            </div>

            {/* Synced changes summary */}
            {slot.manifestMode === 'sync' && analysis?.syncedChanges.length ? (
              <div className="rounded-md border border-[#1e3315] bg-[#040803] p-3.5">
                <div className="text-xs font-medium text-[#edf4e9]">Planned updates to manifest</div>
                <ul className="mt-2 space-y-1 font-mono text-[11px] text-[#9bf731]">
                  {analysis.syncedChanges.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {/* Binary offset matches (read-only informational diagnostic) */}
            {analysis?.format === 'binary' && analysis.offsetMatches.length > 0 && (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-100">
                <div className="flex items-center gap-2 font-medium">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                  Binary size offsets detected (read-only — file is never modified)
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

            {/* Manifest Content View */}
            {slot.manifestMode === 'preserve' && analysis?.originalText !== null && analysis?.originalText !== undefined ? (
              <div>
                <div className="mb-2 text-xs font-medium text-[#b7c2d0]">
                  Preserved reference manifest (exact output)
                </div>
                <pre className="max-h-[420px] overflow-auto rounded-md border border-[#1e3315] bg-[#020402] p-4 font-mono text-[11px] leading-relaxed text-[#dce8d5]">
                  {analysis.originalText || '(empty file — 0 bytes)'}
                </pre>
              </div>
            ) : slot.manifestMode === 'preserve' && analysis?.format === 'binary' ? (
              <div>
                <div className="mb-2 text-xs font-medium text-[#b7c2d0]">
                  Binary manifest hex preview (first 256 bytes — exported untouched)
                </div>
                <pre className="max-h-[420px] overflow-auto rounded-md border border-[#1e3315] bg-[#020402] p-4 font-mono text-[11px] leading-relaxed text-[#c7d6bf]">
                  {analysis.hexPreview}
                </pre>
              </div>
            ) : slot.manifestMode === 'sync' && analysis?.originalText && analysis?.syncedText ? (
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <div>
                  <div className="mb-2 text-xs font-medium text-[#8aa081]">Reference manifest</div>
                  <pre className="max-h-[380px] overflow-auto rounded-md border border-[#1e3315] bg-[#020402] p-4 font-mono text-[11px] leading-relaxed text-[#9bb092]">
                    {analysis.originalText}
                  </pre>
                </div>
                <div>
                  <div className="mb-2 text-xs font-medium text-[#9bf731]">Synced output manifest</div>
                  <pre className="max-h-[380px] overflow-auto rounded-md border border-[#64c100]/30 bg-[#020402] p-4 font-mono text-[11px] leading-relaxed text-[#edf4e9]">
                    {analysis.syncedText}
                  </pre>
                </div>
              </div>
            ) : (
              <div>
                <div className="mb-2 text-xs font-medium text-[#b7c2d0]">
                  Generated fresh JSON manifest (entries 0 and 1)
                </div>
                <pre className="max-h-[420px] overflow-auto rounded-md border border-[#1e3315] bg-[#020402] p-4 font-mono text-[11px] leading-relaxed text-[#dce8d5]">
                  {analysis?.generatedText ?? '{}'}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* Sub-tab: Blobs */}
        {subTab === 'blobs' && (
          <div className="space-y-4 p-5">
            {refVersion && refVersion.blobsType !== 'none' ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#14220e] pb-4">
                  <div className="flex items-center gap-2 text-sm font-medium text-[#9bf731]">
                    <CheckCircle2 className="h-4 w-4 text-[#84ee12]" aria-hidden="true" />
                    Reference {refVersion.blobsType === 'directory' ? 'blobs/ directory' : 'blobs file'} preserved untouched
                  </div>
                  <div className="font-mono text-xs text-[#9bb092] tabular-nums">
                    {refVersion.blobsFiles.length} item(s) ·{' '}
                    {formatBytes(
                      refVersion.blobsFiles.reduce((acc, f) => acc + f.size, 0)
                    )}
                  </div>
                </div>

                <div className="overflow-x-auto rounded-md border border-[#1e3315]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#1e3315] bg-[#040803] text-[#8aa081]">
                        <th className="px-4 py-2.5 font-medium">Relative path inside {slot.targetVersion}/</th>
                        <th className="px-4 py-2.5 font-medium text-right">Size</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#14220e] font-mono tabular-nums">
                      {refVersion.blobsFiles.map((bf) => (
                        <tr key={bf.path} className="hover:bg-[#161c26]">
                          <td className="px-4 py-2 text-[#edf4e9]">
                            {refVersion.blobsRelativePaths[bf.path] ?? bf.name}
                          </td>
                          <td className="px-4 py-2 text-right text-[#9bb092]">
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
                      Hex peek: <span className="font-mono text-[#edf4e9]">{blobPreviewName}</span> (first 256 bytes)
                    </div>
                    <pre className="max-h-[280px] overflow-auto rounded-md border border-[#1e3315] bg-[#020402] p-4 font-mono text-[11px] leading-relaxed text-[#c7d6bf]">
                      {blobHexPreview}
                    </pre>
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-md border border-dashed border-[#26421a] bg-[#040803] p-8 text-center">
                <FolderArchive className="mx-auto h-6 w-6 text-[#6b7e63]" aria-hidden="true" />
                <h4 className="mt-3 font-display text-sm font-semibold text-[#edf4e9]">
                  No reference blobs supplied for this slot
                </h4>
                <p className="mx-auto mt-1.5 max-w-md text-xs text-[#8aa081]">
                  Configure how empty <span className="font-mono text-[#c7d6bf]">blobs</span> containers are emitted for fresh builds inside the Output Tree tab, or drop your existing port save folder above to preserve its exact <span className="font-mono text-[#c7d6bf]">blobs</span>.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Sub-tab: Files 0 & 1 */}
        {subTab === 'files' && (
          <div className="grid grid-cols-1 gap-5 p-5 xl:grid-cols-2">
            {[
              {
                label: 'Entry 0 — Save Data',
                file: dataFile,
                digest: slot.dataDigest,
                refFile: refVersion?.dataFile0 ?? null,
              },
              {
                label: 'Entry 1 — Save Header',
                file: headerFile,
                digest: slot.headerDigest,
                refFile: refVersion?.headerFile1 ?? null,
              },
            ].map((entry) => (
              <div key={entry.label} className="space-y-3 rounded-md border border-[#1e3315] bg-[#040803] p-4 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="font-display text-sm font-semibold text-[#f2f7ef]">
                      {entry.label}
                    </h4>
                    <div className="mt-0.5 font-mono text-xs text-[#8aa081] truncate">
                      {entry.file ? `from ${entry.file.name}` : 'No file assigned'}
                    </div>
                  </div>
                  <div className="font-mono text-xs text-[#9bf731] tabular-nums shrink-0">
                    {entry.file ? formatBytes(entry.file.size) : '—'}
                  </div>
                </div>

                {entry.file && entry.digest ? (
                  <>
                    <dl className="grid grid-cols-[88px_1fr] gap-y-1.5 gap-x-2 border-t border-[#1d2532] pt-3 text-[11px]">
                      <dt className="text-[#768a6e]">Exact bytes</dt>
                      <dd className="font-mono tabular-nums text-[#edf4e9]">
                        {entry.digest.size.toLocaleString()} B
                        {entry.refFile
                          ? ` (ref: ${entry.refFile.size.toLocaleString()} B)`
                          : ''}
                      </dd>
                      <dt className="text-[#768a6e]">Signature</dt>
                      <dd className="font-mono text-[#c7d6bf] truncate">{entry.digest.magicLabel}</dd>
                      <dt className="text-[#768a6e]">CRC32</dt>
                      <dd className="font-mono text-[#c7d6bf]">{entry.digest.crc32}</dd>
                      <dt className="text-[#768a6e]">SHA-256</dt>
                      <dd className="font-mono text-[#c7d6bf] break-all">{entry.digest.sha256}</dd>
                    </dl>
                    <pre className="max-h-[240px] overflow-auto rounded border border-[#1e3315] bg-[#020402] p-3 font-mono text-[10px] leading-relaxed text-[#b7c2d0]">
                      {entry.digest.hexPreview}
                    </pre>
                  </>
                ) : (
                  <p className="border-t border-[#1d2532] pt-3 text-xs text-[#768a6e]">
                    Assign a source file for this entry in the Mapping tab to inspect its digest and header bytes.
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Sub-tab: Metadata */}
        {subTab === 'metadata' && (
          <div className="space-y-4 p-5">
            {allMeta.length === 0 ? (
              <div className="rounded-md border border-dashed border-[#26421a] bg-[#040803] p-8 text-center">
                <FileCode2 className="mx-auto h-6 w-6 text-[#6b7e63]" aria-hidden="true" />
                <h4 className="mt-3 font-display text-sm font-semibold text-[#edf4e9]">
                  No Save Garage JSON metadata files found
                </h4>
                <p className="mx-auto mt-1.5 max-w-md text-xs text-[#8aa081]">
                  If your Save Garage download includes <span className="font-mono text-[#c7d6bf]">backup.json</span>,{' '}
                  <span className="font-mono text-[#c7d6bf]">container-index.json</span>,{' '}
                  <span className="font-mono text-[#c7d6bf]">title_metadata.json</span>, or{' '}
                  <span className="font-mono text-[#c7d6bf]">workspace.json</span>, drop them along with your folder to inspect them here.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {allMeta.map((meta) => (
                  <div
                    key={meta.path}
                    className="rounded-md border border-[#1e3315] bg-[#040803] overflow-hidden"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1f2735] px-4 py-2.5 text-xs">
                      <span className="font-mono font-medium text-[#f2f7ef]">{meta.path}</span>
                      <span className="font-mono text-[#768a6e] tabular-nums">
                        {formatBytes(meta.size)}
                        {meta.parseError ? ` · invalid JSON` : ''}
                      </span>
                    </div>
                    <pre className="max-h-[260px] overflow-auto p-4 font-mono text-[11px] leading-relaxed text-[#c7d6bf]">
                      {meta.parsed !== null
                        ? JSON.stringify(meta.parsed, null, 2)
                        : meta.content}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
