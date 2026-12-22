import JSZip from 'jszip';
import type {
  IngestedFile,
  OutputTreeNode,
  ReferenceGarageSlot,
  ReferenceVersionContent,
  ReverseExportOptions,
  ReverseSlotMapping,
  ValidationIssue,
} from '../types/save';
import {
  formatBytes,
  isProbablyGuidFolder,
  normalizePath,
  parseVersionNumber,
  sanitizeSegment,
} from './format';
import type { DirectoryPickerWindow } from './fileIngress';

const CANONICAL_GARAGE_PREFIXES: Record<string, string> = {
  player: '0000',
  sarc0000: '0001',
  sarc0015: '0002',
  settingsprofilesettings: '0003',
};

const DEFAULT_DATA_NAME = '0000-Save Game Data';
const DEFAULT_HEADER_NAME = '0001-Save Game Header';

function splitNameAndHash(folderName: string): { baseName: string; hash: string | null } {
  const idx = folderName.indexOf('~');
  if (idx >= 0) {
    return {
      baseName: folderName.slice(0, idx).trim(),
      hash: folderName.slice(idx + 1).trim() || null,
    };
  }
  return { baseName: folderName.trim(), hash: null };
}

function stripLeadingIndex(folderName: string): { prefix: string | null; baseName: string } {
  const match = /^(\d{2,6})[-_](.+)$/.exec(folderName.trim());
  if (match) {
    return { prefix: match[1], baseName: match[2].trim() };
  }
  return { prefix: null, baseName: folderName.trim() };
}

function createEmptyVersionContent(version: string): ReferenceVersionContent {
  return {
    version,
    dataFile0: null,
    headerFile1: null,
    manifestFile: null,
    blobsType: 'none',
    blobsFiles: [],
    blobsRelativePaths: {},
    extraFiles: [],
  };
}

function addFileIntoVersionContent(
  vc: ReferenceVersionContent,
  insideParts: string[],
  file: IngestedFile
): void {
  const first = insideParts[0];
  const insideRel = insideParts.join('/');

  if (insideParts.length === 1 && first === '0') {
    vc.dataFile0 = file;
  } else if (insideParts.length === 1 && first === '1') {
    vc.headerFile1 = file;
  } else if (insideParts.length === 1 && first.toLowerCase() === 'manifest') {
    vc.manifestFile = file;
  } else if (insideParts.length === 1 && first.toLowerCase() === 'blobs') {
    vc.blobsType = 'file';
    vc.blobsFiles.push(file);
    vc.blobsRelativePaths[file.path] = 'blobs';
  } else if (insideParts.length >= 2 && first.toLowerCase() === 'blobs') {
    vc.blobsType = 'directory';
    vc.blobsFiles.push(file);
    vc.blobsRelativePaths[file.path] = insideRel;
  } else {
    vc.extraFiles.push({ relativePath: insideRel, file });
  }
}

export function parseReferenceGarageFolder(files: IngestedFile[]): {
  slots: Record<string, ReferenceGarageSlot>;
  rootName: string | null;
} {
  const grouped = new Map<string, { folderName: string; files: IngestedFile[] }>();
  let rootName: string | null = null;

  for (const file of files) {
    const parts = normalizePath(file.path).split('/').filter(Boolean);
    if (parts.length < 2) continue;

    // Locate `000X-Name` slot folder
    let slotIdx = -1;
    for (let i = parts.length - 2; i >= 0; i--) {
      if (/^\d{2,6}[-_]/.test(parts[i]) && parts[i].toLowerCase() !== 'editable') {
        slotIdx = i;
        break;
      }
    }

    if (slotIdx === -1) continue;
    if (slotIdx >= 1 && !rootName) {
      rootName = parts[slotIdx - 1];
    }

    const folderName = parts[slotIdx];
    const groupKey = parts.slice(0, slotIdx + 1).join('/');
    const existing = grouped.get(groupKey);
    if (existing) {
      existing.files.push(file);
    } else {
      grouped.set(groupKey, { folderName, files: [file] });
    }
  }

  const slots: Record<string, ReferenceGarageSlot> = {};
  for (const [, group] of grouped.entries()) {
    const { prefix, baseName } = stripLeadingIndex(group.folderName);
    const dataFile = group.files.find(
      (f) => /^0000[-_]/.test(f.name) || f.name.toLowerCase().includes('save game data')
    );
    const headerFile = group.files.find(
      (f) =>
        f !== dataFile &&
        (/^0001[-_]/.test(f.name) || f.name.toLowerCase().includes('save game header'))
    );

    slots[group.folderName] = {
      baseName,
      folderName: group.folderName,
      prefix,
      dataFileName: dataFile?.name ?? null,
      headerFileName: headerFile?.name ?? null,
    };
  }

  return { slots, rootName };
}

export function matchGarageReference(
  baseName: string,
  refGarageSlots: Record<string, ReferenceGarageSlot>
): ReferenceGarageSlot | null {
  const norm = baseName.trim().toLowerCase();
  const keys = Object.keys(refGarageSlots);

  for (const key of keys) {
    if (refGarageSlots[key].baseName.trim().toLowerCase() === norm) {
      return refGarageSlots[key];
    }
  }

  const partial = keys.filter((key) => {
    const rb = refGarageSlots[key].baseName.trim().toLowerCase();
    return rb.startsWith(norm) || norm.startsWith(rb);
  });
  if (partial.length === 1) {
    return refGarageSlots[partial[0]];
  }
  return null;
}

export function computeDefaultGarageTarget(
  baseName: string,
  usedIndices: Set<number>,
  refGarageSlots: Record<string, ReferenceGarageSlot>
): {
  matchedKey: string | null;
  targetFolderName: string;
  targetDataFileName: string;
  targetHeaderFileName: string;
} {
  const matched = matchGarageReference(baseName, refGarageSlots);
  if (matched) {
    if (matched.prefix && /^\d+$/.test(matched.prefix)) {
      usedIndices.add(parseInt(matched.prefix, 10));
    }
    return {
      matchedKey: matched.folderName,
      targetFolderName: matched.folderName,
      targetDataFileName: matched.dataFileName || DEFAULT_DATA_NAME,
      targetHeaderFileName: matched.headerFileName || DEFAULT_HEADER_NAME,
    };
  }

  const canonicalPrefix = CANONICAL_GARAGE_PREFIXES[baseName.trim().toLowerCase()];
  if (canonicalPrefix) {
    const num = parseInt(canonicalPrefix, 10);
    if (!usedIndices.has(num)) {
      usedIndices.add(num);
      return {
        matchedKey: null,
        targetFolderName: `${canonicalPrefix}-${baseName}`,
        targetDataFileName: DEFAULT_DATA_NAME,
        targetHeaderFileName: DEFAULT_HEADER_NAME,
      };
    }
  }

  let nextIdx = 0;
  while (usedIndices.has(nextIdx)) {
    nextIdx++;
  }
  usedIndices.add(nextIdx);
  const prefix = String(nextIdx).padStart(4, '0');
  return {
    matchedKey: null,
    targetFolderName: `${prefix}-${baseName}`,
    targetDataFileName: DEFAULT_DATA_NAME,
    targetHeaderFileName: DEFAULT_HEADER_NAME,
  };
}

export function parsePortSourceFiles(
  files: IngestedFile[],
  refGarageSlots: Record<string, ReferenceGarageSlot>
): {
  slots: ReverseSlotMapping[];
  rootFolderName: string | null;
} {
  let detectedRoot: string | null = null;
  const bucketMap = new Map<
    string,
    {
      slotFolderName: string;
      slotFolderPath: string;
      versions: Set<string>;
      versionContents: Record<string, ReferenceVersionContent>;
      directFiles: IngestedFile[];
    }
  >();

  for (const file of files) {
    const parts = normalizePath(file.path).split('/').filter(Boolean);
    if (parts.length < 2) continue;

    // Look for a `v#` version subfolder segment
    let versionIdx = -1;
    for (let i = parts.length - 2; i >= 1; i--) {
      if (parseVersionNumber(parts[i]) !== null) {
        versionIdx = i;
        break;
      }
    }

    if (versionIdx !== -1) {
      const versionName = parts[versionIdx];
      const slotFolderName = parts[versionIdx - 1];
      const slotFolderPath = parts.slice(0, versionIdx).join('/');
      const insideParts = parts.slice(versionIdx + 1);

      if (versionIdx >= 2) {
        const parentCandidate = parts[versionIdx - 2];
        if (isProbablyGuidFolder(parentCandidate) || !detectedRoot) {
          detectedRoot = parentCandidate;
        }
      }

      let bucket = bucketMap.get(slotFolderPath);
      if (!bucket) {
        bucket = {
          slotFolderName,
          slotFolderPath,
          versions: new Set<string>(),
          versionContents: {},
          directFiles: [],
        };
        bucketMap.set(slotFolderPath, bucket);
      }

      if (!bucket.versionContents[versionName]) {
        bucket.versionContents[versionName] = createEmptyVersionContent(versionName);
        bucket.versions.add(versionName);
      }
      addFileIntoVersionContent(bucket.versionContents[versionName], insideParts, file);
      continue;
    }

    // Handle port slot folders that are missing a `v#` subfolder so we can surface a clear warning
    let tildeIdx = -1;
    for (let i = parts.length - 2; i >= 0; i--) {
      if (parts[i].includes('~')) {
        tildeIdx = i;
        break;
      }
    }

    if (tildeIdx !== -1) {
      const slotFolderName = parts[tildeIdx];
      const slotFolderPath = parts.slice(0, tildeIdx + 1).join('/');
      if (tildeIdx >= 1) {
        const parentCandidate = parts[tildeIdx - 1];
        if (isProbablyGuidFolder(parentCandidate) || !detectedRoot) {
          detectedRoot = parentCandidate;
        }
      }
      let bucket = bucketMap.get(slotFolderPath);
      if (!bucket) {
        bucket = {
          slotFolderName,
          slotFolderPath,
          versions: new Set<string>(),
          versionContents: {},
          directFiles: [],
        };
        bucketMap.set(slotFolderPath, bucket);
      }
      bucket.directFiles.push(file);
    } else if (parts.length >= 2) {
      // Fallback: treat immediate parent under a GUID root as a slot folder missing v#
      const parent = parts[parts.length - 2];
      if (isProbablyGuidFolder(parent)) {
        detectedRoot = parent;
        continue;
      }
      if (parts.length >= 3 && isProbablyGuidFolder(parts[parts.length - 3])) {
        detectedRoot = parts[parts.length - 3];
        const slotFolderPath = parts.slice(0, parts.length - 1).join('/');
        let bucket = bucketMap.get(slotFolderPath);
        if (!bucket) {
          bucket = {
            slotFolderName: parent,
            slotFolderPath,
            versions: new Set<string>(),
            versionContents: {},
            directFiles: [],
          };
          bucketMap.set(slotFolderPath, bucket);
        }
        bucket.directFiles.push(file);
      }
    }
  }

  // Sort buckets deterministically so canonical slots get expected numbering order
  const sortedBuckets = Array.from(bucketMap.values()).sort((a, b) => {
    const baseA = splitNameAndHash(a.slotFolderName).baseName.toLowerCase();
    const baseB = splitNameAndHash(b.slotFolderName).baseName.toLowerCase();
    const pA = CANONICAL_GARAGE_PREFIXES[baseA] ?? '9999';
    const pB = CANONICAL_GARAGE_PREFIXES[baseB] ?? '9999';
    if (pA !== pB) return pA.localeCompare(pB);
    return baseA.localeCompare(baseB, undefined, { numeric: true });
  });

  // First pass: reserve indices from explicit reference matches and canonical names
  const usedIndices = new Set<number>();
  for (const bucket of sortedBuckets) {
    const { baseName } = splitNameAndHash(bucket.slotFolderName);
    const matched = matchGarageReference(baseName, refGarageSlots);
    if (matched?.prefix && /^\d+$/.test(matched.prefix)) {
      usedIndices.add(parseInt(matched.prefix, 10));
    } else if (CANONICAL_GARAGE_PREFIXES[baseName.toLowerCase()]) {
      usedIndices.add(parseInt(CANONICAL_GARAGE_PREFIXES[baseName.toLowerCase()], 10));
    }
  }

  const assignedIndices = new Set<number>();
  const slots: ReverseSlotMapping[] = sortedBuckets.map((bucket) => {
    const { baseName, hash } = splitNameAndHash(bucket.slotFolderName);
    const sortedVersions = Array.from(bucket.versions).sort(
      (a, b) => (parseVersionNumber(a) ?? 0) - (parseVersionNumber(b) ?? 0)
    );
    const highestVersion =
      sortedVersions.length > 0 ? sortedVersions[sortedVersions.length - 1] : '';

    // Reserve non-colliding index for this slot
    const matched = matchGarageReference(baseName, refGarageSlots);
    let targetFolderName = '';
    let matchedGarageRefKey: string | null = null;
    let targetDataFileName = DEFAULT_DATA_NAME;
    let targetHeaderFileName = DEFAULT_HEADER_NAME;

    if (matched) {
      matchedGarageRefKey = matched.folderName;
      targetFolderName = matched.folderName;
      targetDataFileName = matched.dataFileName || DEFAULT_DATA_NAME;
      targetHeaderFileName = matched.headerFileName || DEFAULT_HEADER_NAME;
      if (matched.prefix && /^\d+$/.test(matched.prefix)) {
        assignedIndices.add(parseInt(matched.prefix, 10));
      }
    } else {
      const canonical = CANONICAL_GARAGE_PREFIXES[baseName.toLowerCase()];
      if (canonical && !assignedIndices.has(parseInt(canonical, 10))) {
        assignedIndices.add(parseInt(canonical, 10));
        targetFolderName = `${canonical}-${baseName}`;
      } else {
        let idx = 0;
        while (usedIndices.has(idx) || assignedIndices.has(idx)) {
          idx++;
        }
        assignedIndices.add(idx);
        targetFolderName = `${String(idx).padStart(4, '0')}-${baseName}`;
      }
    }

    // If no `v#` folder was found, create a synthetic "(none)" holder so `0`/`1`/`manifest`/`blobs` can still be inspected
    const missingVersionFolder = sortedVersions.length === 0;
    const versionContents = { ...bucket.versionContents };
    if (missingVersionFolder && bucket.directFiles.length > 0) {
      const fallbackVc = createEmptyVersionContent('(no v#)');
      for (const df of bucket.directFiles) {
        const parts = normalizePath(df.path).split('/').filter(Boolean);
        const relStart = parts.lastIndexOf(bucket.slotFolderName) + 1;
        const insideParts = relStart > 0 ? parts.slice(relStart) : [df.name];
        addFileIntoVersionContent(fallbackVc, insideParts, df);
      }
      versionContents['(no v#)'] = fallbackVc;
    }

    return {
      id: `rev::${bucket.slotFolderPath}`,
      sourceFolderName: bucket.slotFolderName,
      sourceFolderPath: bucket.slotFolderPath,
      baseName,
      hash,
      versions: sortedVersions,
      selectedVersion: highestVersion,
      missingVersionFolder,
      versionContents,
      matchedGarageRefKey,
      targetFolderName,
      targetDataFileName,
      targetHeaderFileName,
      included: true,
    };
  });

  // Sort final list by targetFolderName (0000-, 0001-, 0002-, 0003-)
  slots.sort((a, b) => a.targetFolderName.localeCompare(b.targetFolderName, undefined, { numeric: true }));

  return { slots, rootFolderName: detectedRoot };
}

export function getReverseVersionContent(
  slot: ReverseSlotMapping
): ReferenceVersionContent | null {
  if (slot.selectedVersion && slot.versionContents[slot.selectedVersion]) {
    return slot.versionContents[slot.selectedVersion];
  }
  if (slot.versionContents['(no v#)']) {
    return slot.versionContents['(no v#)'];
  }
  return null;
}

export function buildReverseValidationIssues(
  slots: ReverseSlotMapping[]
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const targetsSeen = new Map<string, string[]>();

  for (const slot of slots) {
    if (!slot.included) continue;

    const targetKey = slot.targetFolderName.trim().toLowerCase();
    const list = targetsSeen.get(targetKey) ?? [];
    list.push(slot.sourceFolderName);
    targetsSeen.set(targetKey, list);

    if (!slot.targetFolderName.trim()) {
      issues.push({
        id: `${slot.id}:empty-target`,
        slotId: slot.id,
        severity: 'error',
        code: 'EMPTY_TARGET',
        message: `${slot.sourceFolderName}: Target Save Garage folder name cannot be empty.`,
      });
    }

    if (slot.missingVersionFolder) {
      issues.push({
        id: `${slot.id}:missing-version`,
        slotId: slot.id,
        severity: 'warning',
        code: 'MISSING_VERSION_DIR',
        message: `${slot.sourceFolderName}: Missing v# version subfolder (e.g. v12, v28).`,
      });
    }

    const vc = getReverseVersionContent(slot);
    if (!vc?.dataFile0) {
      issues.push({
        id: `${slot.id}:missing-0`,
        slotId: slot.id,
        severity: 'error',
        code: 'MISSING_PORT_0',
        message: `${slot.sourceFolderName}: Missing inner "0" (Save Game Data) file inside ${slot.selectedVersion || 'slot folder'}.`,
      });
    } else if (vc.dataFile0.size === 0) {
      issues.push({
        id: `${slot.id}:empty-0`,
        slotId: slot.id,
        severity: 'error',
        code: 'EMPTY_PORT_0',
        message: `${slot.sourceFolderName}: Inner "0" file is 0 bytes.`,
      });
    }

    if (!vc?.headerFile1) {
      issues.push({
        id: `${slot.id}:missing-1`,
        slotId: slot.id,
        severity: 'warning',
        code: 'MISSING_PORT_1',
        message: `${slot.sourceFolderName}: Missing inner "1" (Save Game Header) file inside ${slot.selectedVersion || 'slot folder'}.`,
      });
    } else if (vc.headerFile1.size === 0) {
      issues.push({
        id: `${slot.id}:empty-1`,
        slotId: slot.id,
        severity: 'warning',
        code: 'EMPTY_PORT_1',
        message: `${slot.sourceFolderName}: Inner "1" file is 0 bytes.`,
      });
    }

    if (vc?.dataFile0 && vc?.headerFile1 && vc.headerFile1.size > vc.dataFile0.size * 2 && vc.dataFile0.size > 0) {
      issues.push({
        id: `${slot.id}:ratio`,
        slotId: slot.id,
        severity: 'warning',
        code: 'UNUSUAL_SIZE_RATIO',
        message: `${slot.sourceFolderName}: Header "1" (${formatBytes(vc.headerFile1.size)}) is much larger than data "0" (${formatBytes(vc.dataFile0.size)}).`,
      });
    }
  }

  for (const [key, sources] of targetsSeen.entries()) {
    if (key && sources.length > 1) {
      issues.push({
        id: `rev-dup:${key}`,
        slotId: null,
        severity: 'error',
        code: 'DUPLICATE_TARGET',
        message: `Duplicate target Save Garage folder "${key}" mapped from: ${sources.join(', ')}.`,
      });
    }
  }

  return issues;
}

export function buildReverseOutputTree(
  slots: ReverseSlotMapping[],
  options: ReverseExportOptions
): OutputTreeNode[] {
  const root: OutputTreeNode = {
    name: '__root__',
    path: '',
    kind: 'folder',
    children: [],
  };

  let container = root;
  let prefix = '';
  if (options.wrapInEditableFolder) {
    const editableNode: OutputTreeNode = {
      name: 'editable',
      path: 'editable',
      kind: 'folder',
      children: [],
    };
    root.children?.push(editableNode);
    container = editableNode;
    prefix = 'editable/';
  }

  for (const slot of slots) {
    if (!slot.included) continue;
    const vc = getReverseVersionContent(slot);
    const folderName = sanitizeSegment(slot.targetFolderName.trim() || slot.baseName);
    const folderPath = `${prefix}${folderName}`;
    const children: OutputTreeNode[] = [];

    if (vc?.dataFile0) {
      children.push({
        name: sanitizeSegment(slot.targetDataFileName.trim() || DEFAULT_DATA_NAME),
        path: `${folderPath}/${slot.targetDataFileName}`,
        kind: 'file',
        size: vc.dataFile0.size,
        origin: 'source-0',
        originLabel: `from ${slot.selectedVersion || 'slot'}/0`,
        warning: vc.dataFile0.size === 0 ? '0 bytes' : undefined,
      });
    }

    if (vc?.headerFile1) {
      children.push({
        name: sanitizeSegment(slot.targetHeaderFileName.trim() || DEFAULT_HEADER_NAME),
        path: `${folderPath}/${slot.targetHeaderFileName}`,
        kind: 'file',
        size: vc.headerFile1.size,
        origin: 'source-1',
        originLabel: `from ${slot.selectedVersion || 'slot'}/1`,
        warning: vc.headerFile1.size === 0 ? '0 bytes' : undefined,
      });
    }

    container.children?.push({
      name: folderName,
      path: folderPath,
      kind: 'folder',
      children,
    });
  }

  return root.children ?? [];
}

interface ReverseExportEntry {
  relativePath: string;
  file: File;
  size: number;
}

function resolveReverseExportEntries(
  slots: ReverseSlotMapping[],
  options: ReverseExportOptions
): ReverseExportEntry[] {
  const entries: ReverseExportEntry[] = [];
  const prefix = options.wrapInEditableFolder ? 'editable/' : '';

  for (const slot of slots) {
    if (!slot.included) continue;
    const vc = getReverseVersionContent(slot);
    const folderName = sanitizeSegment(slot.targetFolderName.trim() || slot.baseName);

    // Note: manifest and blobs are intentionally excluded from Save Garage exports
    if (vc?.dataFile0) {
      entries.push({
        relativePath: `${prefix}${folderName}/${sanitizeSegment(slot.targetDataFileName.trim() || DEFAULT_DATA_NAME)}`,
        file: vc.dataFile0.file,
        size: vc.dataFile0.size,
      });
    }

    if (vc?.headerFile1) {
      entries.push({
        relativePath: `${prefix}${folderName}/${sanitizeSegment(slot.targetHeaderFileName.trim() || DEFAULT_HEADER_NAME)}`,
        file: vc.headerFile1.file,
        size: vc.headerFile1.size,
      });
    }
  }

  return entries;
}

export async function exportReverseAsZip(
  slots: ReverseSlotMapping[],
  options: ReverseExportOptions,
  onProgress?: (message: string, progress: number) => void
): Promise<{ fileCount: number; totalBytes: number; targetName: string; blob: Blob }> {
  const entries = resolveReverseExportEntries(slots, options);
  if (entries.length === 0) {
    throw new Error('No inner "0" or "1" files found in the selected slots to export.');
  }

  const zip = new JSZip();
  let totalBytes = 0;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    onProgress?.(`Packing ${entry.relativePath}...`, Math.round((i / entries.length) * 65));
    zip.file(entry.relativePath, entry.file);
    totalBytes += entry.size;
  }

  onProgress?.('Compressing Save Garage ZIP archive...', 75);
  const blob = await zip.generateAsync(
    {
      type: 'blob',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    },
    (meta) => {
      onProgress?.('Compressing Save Garage ZIP archive...', Math.round(75 + meta.percent * 0.23));
    }
  );

  const rawName = sanitizeSegment(options.zipFileName.trim() || 'savegarage-editable-export');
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
  return { fileCount: entries.length, totalBytes, targetName: fileName, blob };
}

export async function writeReverseDirectlyToFolder(
  slots: ReverseSlotMapping[],
  options: ReverseExportOptions,
  onProgress?: (message: string, progress: number) => void
): Promise<{ fileCount: number; totalBytes: number; targetName: string }> {
  const pickerWin = window as DirectoryPickerWindow;
  if (typeof pickerWin.showDirectoryPicker !== 'function') {
    throw new Error('UNSUPPORTED: Your browser does not support direct folder writing (File System Access API). Use ZIP download instead.');
  }

  const entries = resolveReverseExportEntries(slots, options);
  if (entries.length === 0) {
    throw new Error('No inner "0" or "1" files found in the selected slots to export.');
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
      throw new Error('IFRAME_BLOCKED: Direct folder writing is blocked inside this embedded preview or by browser security policy. Download the ZIP archive and extract it instead.');
    }
    throw new Error(`PICKER_ERROR: ${domErr?.message || 'Unable to open target folder.'}`);
  }

  let totalBytes = 0;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const segments = entry.relativePath.split('/').filter(Boolean);
    onProgress?.(`Writing ${entry.relativePath}...`, Math.round((i / entries.length) * 100));

    let dirCursor = rootHandle;
    for (let s = 0; s < segments.length - 1; s++) {
      dirCursor = await dirCursor.getDirectoryHandle(segments[s], { create: true });
    }
    const leafName = segments[segments.length - 1];
    const fileHandle = await dirCursor.getFileHandle(leafName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(entry.file);
    await writable.close();
    totalBytes += entry.size;
  }

  onProgress?.('Folder write complete', 100);
  return { fileCount: entries.length, totalBytes, targetName: rootHandle.name };
}
