import JSZip from 'jszip';
import type {
  ExportOptions,
  OutputTreeNode,
  ReferenceSlot,
  SaveSlotMapping,
  ValidationIssue,
} from '../types/save';
import { formatBytes, sanitizeSegment } from './format';
import { getCandidateFileById, getSelectedReferenceVersion } from './parser';
import type { DirectoryPickerWindow } from './fileIngress';

export function buildValidationIssues(
  slots: SaveSlotMapping[],
  refSlots: Record<string, ReferenceSlot>
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const targetSeen = new Map<string, string[]>();

  for (const slot of slots) {
    if (!slot.included) continue;

    const dataFile = getCandidateFileById(slot, slot.dataFileId);
    const headerFile = getCandidateFileById(slot, slot.headerFileId);
    const refVersion = getSelectedReferenceVersion(slot, refSlots);

    const targetPathKey = `${slot.targetFolderName}/${slot.targetVersion}`.toLowerCase();
    const list = targetSeen.get(targetPathKey) ?? [];
    list.push(slot.sourceFolderName);
    targetSeen.set(targetPathKey, list);

    if (!slot.targetFolderName.trim()) {
      issues.push({
        id: `${slot.id}:empty-target`,
        slotId: slot.id,
        severity: 'error',
        code: 'EMPTY_TARGET',
        message: `${slot.sourceFolderName}: Target folder name cannot be empty.`,
      });
    } else if (!slot.targetFolderName.includes('~')) {
      issues.push({
        id: `${slot.id}:no-hash`,
        slotId: slot.id,
        severity: 'info',
        code: 'NO_HASH_SUFFIX',
        message: `${slot.sourceFolderName}: Target "${slot.targetFolderName}" has no ~hash suffix. Supply a reference port folder or add ~hash manually if your port requires it.`,
      });
    }

    if (!/^v\d+$/i.test(slot.targetVersion.trim())) {
      issues.push({
        id: `${slot.id}:version-format`,
        slotId: slot.id,
        severity: 'warning',
        code: 'VERSION_FORMAT',
        message: `${slot.sourceFolderName}: Version folder "${slot.targetVersion}" does not match v# format (e.g. v12).`,
      });
    }

    if (!dataFile) {
      issues.push({
        id: `${slot.id}:missing-0`,
        slotId: slot.id,
        severity: 'error',
        code: 'MISSING_DATA_0',
        message: `${slot.sourceFolderName}: Missing primary save data file (0000-...) mapped to "0".`,
      });
    } else if (dataFile.size === 0) {
      issues.push({
        id: `${slot.id}:empty-0`,
        slotId: slot.id,
        severity: 'error',
        code: 'EMPTY_DATA_0',
        message: `${slot.sourceFolderName}: Save data file "0" (${dataFile.name}) is 0 bytes.`,
      });
    }

    if (!headerFile) {
      issues.push({
        id: `${slot.id}:missing-1`,
        slotId: slot.id,
        severity: 'warning',
        code: 'MISSING_HEADER_1',
        message: `${slot.sourceFolderName}: Missing save header file (0001-...) mapped to "1".`,
      });
    } else if (headerFile.size === 0) {
      issues.push({
        id: `${slot.id}:empty-1`,
        slotId: slot.id,
        severity: 'warning',
        code: 'EMPTY_HEADER_1',
        message: `${slot.sourceFolderName}: Save header file "1" (${headerFile.name}) is 0 bytes.`,
      });
    }

    if (dataFile && headerFile && headerFile.size > dataFile.size * 2 && dataFile.size > 0) {
      issues.push({
        id: `${slot.id}:ratio-warn`,
        slotId: slot.id,
        severity: 'warning',
        code: 'UNUSUAL_SIZE_RATIO',
        message: `${slot.sourceFolderName}: Header "1" (${formatBytes(headerFile.size)}) is much larger than data "0" (${formatBytes(dataFile.size)}). Verify 0 and 1 are not swapped.`,
      });
    }

    if (dataFile && refVersion?.dataFile0 && refVersion.dataFile0.size > 0) {
      const ratio = dataFile.size / refVersion.dataFile0.size;
      if (ratio < 0.25 || ratio > 4) {
        issues.push({
          id: `${slot.id}:delta-0`,
          slotId: slot.id,
          severity: 'warning',
          code: 'SIZE_DELTA_0',
          message: `${slot.sourceFolderName}: New "0" (${formatBytes(dataFile.size)}) differs strongly from reference "0" (${formatBytes(refVersion.dataFile0.size)}).`,
        });
      }
    }

    if (headerFile && refVersion?.headerFile1 && refVersion.headerFile1.size > 0) {
      const ratio = headerFile.size / refVersion.headerFile1.size;
      if (ratio < 0.25 || ratio > 4) {
        issues.push({
          id: `${slot.id}:delta-1`,
          slotId: slot.id,
          severity: 'warning',
          code: 'SIZE_DELTA_1',
          message: `${slot.sourceFolderName}: New "1" (${formatBytes(headerFile.size)}) differs strongly from reference "1" (${formatBytes(refVersion.headerFile1.size)}).`,
        });
      }
    }

    if (refVersion?.manifestFile && slot.manifestAnalysis?.format === 'binary') {
      if (dataFile && refVersion.dataFile0 && dataFile.size !== refVersion.dataFile0.size && slot.manifestAnalysis.offsetMatches.length > 0) {
        issues.push({
          id: `${slot.id}:binary-manifest-size`,
          slotId: slot.id,
          severity: 'info',
          code: 'BINARY_MANIFEST_PRESERVED',
          message: `${slot.sourceFolderName}: Binary reference manifest is preserved untouched. Check Manifest Inspector if the port validates exact embedded byte sizes.`,
        });
      }
    }
  }

  for (const [key, sources] of targetSeen.entries()) {
    if (sources.length > 1) {
      issues.push({
        id: `dup:${key}`,
        slotId: null,
        severity: 'error',
        code: 'DUPLICATE_TARGET',
        message: `Duplicate target path "${key}" mapped from multiple source folders: ${sources.join(', ')}.`,
      });
    }
  }

  return issues;
}

interface ResolvedOutputEntry {
  relativePath: string;
  kind: 'file' | 'empty-dir';
  data?: Uint8Array | Blob;
  size: number;
  origin: OutputTreeNode['origin'];
  originLabel: string;
}

async function resolveSlotOutputEntries(
  slot: SaveSlotMapping,
  refSlots: Record<string, ReferenceSlot>,
  options: ExportOptions
): Promise<ResolvedOutputEntry[]> {
  const entries: ResolvedOutputEntry[] = [];
  const rootPrefix =
    options.includeRootFolder && options.rootFolderName.trim()
      ? `${sanitizeSegment(options.rootFolderName.trim())}/`
      : '';
  const slotDir = `${rootPrefix}${sanitizeSegment(slot.targetFolderName.trim())}/${sanitizeSegment(slot.targetVersion.trim())}`;
  const refVersion = getSelectedReferenceVersion(slot, refSlots);

  const dataFile = getCandidateFileById(slot, slot.dataFileId);
  if (dataFile) {
    entries.push({
      relativePath: `${slotDir}/0`,
      kind: 'file',
      data: dataFile.file,
      size: dataFile.size,
      origin: 'source-0',
      originLabel: `from ${dataFile.name}`,
    });
  }

  const headerFile = getCandidateFileById(slot, slot.headerFileId);
  if (headerFile) {
    entries.push({
      relativePath: `${slotDir}/1`,
      kind: 'file',
      data: headerFile.file,
      size: headerFile.size,
      origin: 'source-1',
      originLabel: `from ${headerFile.name}`,
    });
  }

  // Blobs handling — preserve reference blobs untouched whenever present
  if (refVersion && refVersion.blobsType !== 'none' && refVersion.blobsFiles.length > 0) {
    for (const bf of refVersion.blobsFiles) {
      const insideRel = refVersion.blobsRelativePaths[bf.path] ?? `blobs/${bf.name}`;
      entries.push({
        relativePath: `${slotDir}/${insideRel}`,
        kind: 'file',
        data: bf.file,
        size: bf.size,
        origin: 'ref-blobs',
        originLabel: 'preserved from reference',
      });
    }
  } else if (options.freshBlobsMode === 'empty-file') {
    entries.push({
      relativePath: `${slotDir}/blobs`,
      kind: 'file',
      data: new Uint8Array(0),
      size: 0,
      origin: 'generated-blobs',
      originLabel: 'empty blobs container',
    });
  } else if (options.freshBlobsMode === 'empty-dir') {
    entries.push({
      relativePath: `${slotDir}/blobs`,
      kind: 'empty-dir',
      size: 0,
      origin: 'generated-blobs',
      originLabel: 'empty blobs folder',
    });
  }

  // Manifest handling
  const analysis = slot.manifestAnalysis;
  if (slot.manifestMode === 'preserve' && refVersion?.manifestFile) {
    entries.push({
      relativePath: `${slotDir}/manifest`,
      kind: 'file',
      data: refVersion.manifestFile.file,
      size: refVersion.manifestFile.size,
      origin: 'ref-manifest',
      originLabel: 'preserved from reference',
    });
  } else if (slot.manifestMode === 'sync' && analysis?.syncedText !== null && analysis?.syncedText !== undefined) {
    const encoded = new TextEncoder().encode(analysis.syncedText);
    entries.push({
      relativePath: `${slotDir}/manifest`,
      kind: 'file',
      data: encoded,
      size: encoded.byteLength,
      origin: 'synced-manifest',
      originLabel: 'synced entry 0 & 1',
    });
  } else if (analysis?.generatedText) {
    const encoded = new TextEncoder().encode(analysis.generatedText);
    entries.push({
      relativePath: `${slotDir}/manifest`,
      kind: 'file',
      data: encoded,
      size: encoded.byteLength,
      origin: 'generated-manifest',
      originLabel: 'generated manifest',
    });
  } else if (refVersion?.manifestFile) {
    entries.push({
      relativePath: `${slotDir}/manifest`,
      kind: 'file',
      data: refVersion.manifestFile.file,
      size: refVersion.manifestFile.size,
      origin: 'ref-manifest',
      originLabel: 'preserved from reference',
    });
  }

  // Preserve extra unknown reference files if enabled
  if (options.preserveExtraReferenceFiles && refVersion?.extraFiles.length) {
    for (const extra of refVersion.extraFiles) {
      entries.push({
        relativePath: `${slotDir}/${extra.relativePath}`,
        kind: 'file',
        data: extra.file.file,
        size: extra.file.size,
        origin: 'ref-extra',
        originLabel: 'preserved extra reference file',
      });
    }
  }

  return entries;
}

export function buildOutputTree(
  slots: SaveSlotMapping[],
  refSlots: Record<string, ReferenceSlot>,
  options: ExportOptions
): OutputTreeNode[] {
  const root: OutputTreeNode = {
    name: '__root__',
    path: '',
    kind: 'folder',
    children: [],
  };

  const ensureFolder = (parent: OutputTreeNode, name: string, path: string): OutputTreeNode => {
    parent.children = parent.children ?? [];
    let existing = parent.children.find((c) => c.kind === 'folder' && c.name === name);
    if (!existing) {
      existing = { name, path, kind: 'folder', children: [] };
      parent.children.push(existing);
    }
    return existing;
  };

  const rootPrefix =
    options.includeRootFolder && options.rootFolderName.trim()
      ? sanitizeSegment(options.rootFolderName.trim())
      : null;

  for (const slot of slots) {
    if (!slot.included) continue;
    const refVersion = getSelectedReferenceVersion(slot, refSlots);
    const dataFile = getCandidateFileById(slot, slot.dataFileId);
    const headerFile = getCandidateFileById(slot, slot.headerFileId);

    let cursor = root;
    let accum = '';
    if (rootPrefix) {
      accum = rootPrefix;
      cursor = ensureFolder(cursor, rootPrefix, accum);
    }

    const slotFolderName = sanitizeSegment(slot.targetFolderName.trim() || slot.baseName);
    accum = accum ? `${accum}/${slotFolderName}` : slotFolderName;
    cursor = ensureFolder(cursor, slotFolderName, accum);

    const verName = sanitizeSegment(slot.targetVersion.trim() || 'v12');
    accum = `${accum}/${verName}`;
    cursor = ensureFolder(cursor, verName, accum);
    cursor.children = cursor.children ?? [];

    if (dataFile) {
      cursor.children.push({
        name: '0',
        path: `${accum}/0`,
        kind: 'file',
        size: dataFile.size,
        origin: 'source-0',
        originLabel: `from ${dataFile.name}`,
        warning: dataFile.size === 0 ? '0 bytes' : undefined,
      });
    }

    if (headerFile) {
      cursor.children.push({
        name: '1',
        path: `${accum}/1`,
        kind: 'file',
        size: headerFile.size,
        origin: 'source-1',
        originLabel: `from ${headerFile.name}`,
        warning: headerFile.size === 0 ? '0 bytes' : undefined,
      });
    }

    if (refVersion && refVersion.blobsType !== 'none' && refVersion.blobsFiles.length > 0) {
      if (refVersion.blobsType === 'file') {
        const bf = refVersion.blobsFiles[0];
        cursor.children.push({
          name: 'blobs',
          path: `${accum}/blobs`,
          kind: 'file',
          size: bf.size,
          origin: 'ref-blobs',
          originLabel: 'preserved from reference',
        });
      } else {
        const blobsDir = ensureFolder(cursor, 'blobs', `${accum}/blobs`);
        for (const bf of refVersion.blobsFiles) {
          const rel = refVersion.blobsRelativePaths[bf.path] ?? `blobs/${bf.name}`;
          const segs = rel.split('/').slice(1);
          let bCursor = blobsDir;
          let bPath = `${accum}/blobs`;
          for (let i = 0; i < segs.length - 1; i++) {
            bPath = `${bPath}/${segs[i]}`;
            bCursor = ensureFolder(bCursor, segs[i], bPath);
          }
          const leaf = segs[segs.length - 1] || bf.name;
          bCursor.children = bCursor.children ?? [];
          bCursor.children.push({
            name: leaf,
            path: `${bPath}/${leaf}`,
            kind: 'file',
            size: bf.size,
            origin: 'ref-blobs',
            originLabel: 'preserved from reference',
          });
        }
      }
    } else if (options.freshBlobsMode === 'empty-file') {
      cursor.children.push({
        name: 'blobs',
        path: `${accum}/blobs`,
        kind: 'file',
        size: 0,
        origin: 'generated-blobs',
        originLabel: 'generated empty file',
      });
    } else if (options.freshBlobsMode === 'empty-dir') {
      ensureFolder(cursor, 'blobs', `${accum}/blobs`);
    }

    // Manifest
    const analysis = slot.manifestAnalysis;
    if (slot.manifestMode === 'preserve' && refVersion?.manifestFile) {
      cursor.children.push({
        name: 'manifest',
        path: `${accum}/manifest`,
        kind: 'file',
        size: refVersion.manifestFile.size,
        origin: 'ref-manifest',
        originLabel: 'preserved from reference',
      });
    } else if (slot.manifestMode === 'sync' && analysis?.syncedText) {
      cursor.children.push({
        name: 'manifest',
        path: `${accum}/manifest`,
        kind: 'file',
        size: new TextEncoder().encode(analysis.syncedText).byteLength,
        origin: 'synced-manifest',
        originLabel: 'synced entries 0 & 1',
      });
    } else if (analysis?.generatedText) {
      cursor.children.push({
        name: 'manifest',
        path: `${accum}/manifest`,
        kind: 'file',
        size: new TextEncoder().encode(analysis.generatedText).byteLength,
        origin: 'generated-manifest',
        originLabel: 'generated JSON manifest',
      });
    }

    if (options.preserveExtraReferenceFiles && refVersion?.extraFiles.length) {
      for (const extra of refVersion.extraFiles) {
        const segs = extra.relativePath.split('/').filter(Boolean);
        let eCursor = cursor;
        let ePath = accum;
        for (let i = 0; i < segs.length - 1; i++) {
          ePath = `${ePath}/${segs[i]}`;
          eCursor = ensureFolder(eCursor, segs[i], ePath);
        }
        const leaf = segs[segs.length - 1] || extra.file.name;
        eCursor.children = eCursor.children ?? [];
        eCursor.children.push({
          name: leaf,
          path: `${ePath}/${leaf}`,
          kind: 'file',
          size: extra.file.size,
          origin: 'ref-extra',
          originLabel: 'preserved reference file',
        });
      }
    }
  }

  return root.children ?? [];
}

export async function exportAsZip(
  slots: SaveSlotMapping[],
  refSlots: Record<string, ReferenceSlot>,
  options: ExportOptions,
  onProgress?: (message: string, progress: number) => void
): Promise<{ fileCount: number; totalBytes: number; targetName: string; blob: Blob }> {
  const included = slots.filter((s) => s.included);
  if (included.length === 0) {
    throw new Error('Select at least one save slot to export.');
  }

  const zip = new JSZip();
  let fileCount = 0;
  let totalBytes = 0;

  for (let i = 0; i < included.length; i++) {
    const slot = included[i];
    onProgress?.(`Packing ${slot.targetFolderName}/${slot.targetVersion}...`, Math.round((i / included.length) * 60));
    const entries = await resolveSlotOutputEntries(slot, refSlots, options);

    for (const entry of entries) {
      if (entry.kind === 'empty-dir') {
        zip.folder(entry.relativePath);
      } else if (entry.data !== undefined) {
        zip.file(entry.relativePath, entry.data);
        fileCount++;
        totalBytes += entry.size;
      }
    }
  }

  onProgress?.('Compressing ZIP archive...', 75);
  const blob = await zip.generateAsync(
    {
      type: 'blob',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    },
    (meta) => {
      onProgress?.('Compressing ZIP archive...', Math.round(75 + meta.percent * 0.23));
    }
  );

  const rawName = sanitizeSegment(options.zipFileName.trim() || 'compatible-save-export');
  const fileName = rawName.toLowerCase().endsWith('.zip') ? rawName : `${rawName}.zip`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);

  onProgress?.('Download ready', 100);
  return { fileCount, totalBytes, targetName: fileName, blob };
}

export async function writeDirectlyToFolder(
  slots: SaveSlotMapping[],
  refSlots: Record<string, ReferenceSlot>,
  options: ExportOptions,
  onProgress?: (message: string, progress: number) => void
): Promise<{ fileCount: number; totalBytes: number; targetName: string }> {
  const pickerWin = window as DirectoryPickerWindow;
  if (typeof pickerWin.showDirectoryPicker !== 'function') {
    throw new Error('UNSUPPORTED: Your browser does not support direct folder writing (File System Access API). Use ZIP download instead.');
  }

  const included = slots.filter((s) => s.included);
  if (included.length === 0) {
    throw new Error('Select at least one save slot to export.');
  }

  let rootHandle: FileSystemDirectoryHandle;
  try {
    rootHandle = await pickerWin.showDirectoryPicker({ mode: 'readwrite' });
  } catch (err) {
    const domErr = err as DOMException | Error;
    if (domErr?.name === 'AbortError') {
      throw new Error('CANCELLED: Folder selection was cancelled.');
    }
    if (domErr?.name === 'SecurityError') {
      throw new Error('IFRAME_BLOCKED: Direct folder writing is blocked inside this embedded preview or by browser security policy. Download the ZIP archive and extract it to your save folder.');
    }
    throw new Error(`PICKER_ERROR: ${domErr?.message || 'Unable to open target folder.'}`);
  }

  let fileCount = 0;
  let totalBytes = 0;

  for (let i = 0; i < included.length; i++) {
    const slot = included[i];
    const entries = await resolveSlotOutputEntries(slot, refSlots, options);

    for (let j = 0; j < entries.length; j++) {
      const entry = entries[j];
      const segments = entry.relativePath.split('/').filter(Boolean);
      onProgress?.(
        `Writing ${entry.relativePath}...`,
        Math.round(((i + j / Math.max(1, entries.length)) / included.length) * 100)
      );

      let dirCursor = rootHandle;
      if (entry.kind === 'empty-dir') {
        for (const seg of segments) {
          dirCursor = await dirCursor.getDirectoryHandle(seg, { create: true });
        }
        continue;
      }

      for (let s = 0; s < segments.length - 1; s++) {
        dirCursor = await dirCursor.getDirectoryHandle(segments[s], { create: true });
      }
      const leafName = segments[segments.length - 1];
      const fileHandle = await dirCursor.getFileHandle(leafName, { create: true });
      const writable = await fileHandle.createWritable();
      if (entry.data instanceof Blob) {
        await writable.write(entry.data);
      } else if (entry.data instanceof Uint8Array) {
        const copy = new Uint8Array(entry.data.byteLength);
        copy.set(entry.data);
        await writable.write(copy.buffer);
      }
      await writable.close();
      fileCount++;
      totalBytes += entry.size;
    }
  }

  onProgress?.('Folder write complete', 100);
  return { fileCount, totalBytes, targetName: rootHandle.name };
}

export async function collectPortOutputEntries(
  slots: SaveSlotMapping[],
  refSlots: Record<string, ReferenceSlot>,
  options: ExportOptions,
  onProgress?: (message: string, progress: number) => void
): Promise<{
  entries: Array<{ relativePath: string; kind: 'file' | 'empty-dir'; data?: Uint8Array }>;
  fileCount: number;
  totalBytes: number;
}> {
  const included = slots.filter((s) => s.included);
  if (included.length === 0) {
    throw new Error('Select at least one save slot to export.');
  }

  const collected: Array<{ relativePath: string; kind: 'file' | 'empty-dir'; data?: Uint8Array }> = [];
  let fileCount = 0;
  let totalBytes = 0;

  for (let i = 0; i < included.length; i++) {
    const slot = included[i];
    onProgress?.(
      `Preparing ${slot.targetFolderName}/${slot.targetVersion}...`,
      Math.round((i / included.length) * 60)
    );
    const entries = await resolveSlotOutputEntries(slot, refSlots, options);
    for (const entry of entries) {
      if (entry.kind === 'empty-dir') {
        collected.push({ relativePath: entry.relativePath, kind: 'empty-dir' });
        continue;
      }
      if (entry.data instanceof Blob) {
        const bytes = new Uint8Array(await entry.data.arrayBuffer());
        collected.push({ relativePath: entry.relativePath, kind: 'file', data: bytes });
        fileCount += 1;
        totalBytes += bytes.byteLength;
      } else if (entry.data instanceof Uint8Array) {
        collected.push({ relativePath: entry.relativePath, kind: 'file', data: entry.data });
        fileCount += 1;
        totalBytes += entry.data.byteLength;
      }
    }
  }

  return { entries: collected, fileCount, totalBytes };
}
