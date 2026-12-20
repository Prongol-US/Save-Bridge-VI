import type {
  IngestedFile,
  MetadataFileRecord,
  ReferenceSlot,
  ReferenceVersionContent,
  SaveSlotMapping,
  SlotCandidateFile,
} from '../types/save';
import {
  deterministicHex16,
  isProbablyGuidFolder,
  normalizePath,
  parseVersionNumber,
} from './format';

const METADATA_FILENAMES = new Set([
  'backup.json',
  'container-index.json',
  'title_metadata.json',
  'workspace.json',
]);

function stripLeadingIndex(folderName: string): { index: string | null; baseName: string } {
  const match = /^(\d{2,6})[-_](.+)$/.exec(folderName.trim());
  if (match) {
    return { index: match[1], baseName: match[2].trim() };
  }
  return { index: null, baseName: folderName.trim() };
}

function getNumericFilePrefix(fileName: string): string | null {
  const match = /^(\d{1,6})(?:[-_.\s]|$)/.exec(fileName.trim());
  return match ? match[1] : null;
}

function isPrimaryDataCandidate(file: SlotCandidateFile): boolean {
  const lower = file.displayName.toLowerCase();
  if (file.numericPrefix === '0000' || file.numericPrefix === '0') return true;
  if (lower.includes('save game data') || lower.includes('savedata')) return true;
  return false;
}

function isHeaderCandidate(file: SlotCandidateFile): boolean {
  const lower = file.displayName.toLowerCase();
  if (file.numericPrefix === '0001' || file.numericPrefix === '1') return true;
  if (lower.includes('save game header') || lower.includes('saveheader') || lower.includes('header')) return true;
  return false;
}

export async function parseMetadataRecords(files: IngestedFile[]): Promise<MetadataFileRecord[]> {
  const records: MetadataFileRecord[] = [];
  for (const f of files) {
    const lower = f.name.toLowerCase();
    const isMeta = METADATA_FILENAMES.has(lower) || (lower.endsWith('.json') && f.size < 2 * 1024 * 1024);
    if (!isMeta) continue;
    try {
      const content = await f.file.text();
      try {
        const parsed = JSON.parse(content) as unknown;
        records.push({ path: f.path, name: f.name, size: f.size, content, parsed });
      } catch (err) {
        records.push({
          path: f.path,
          name: f.name,
          size: f.size,
          content,
          parsed: null,
          parseError: err instanceof Error ? err.message : 'Invalid JSON',
        });
      }
    } catch {
      // Skip unreadable metadata
    }
  }
  return records;
}

function extractHashHintsFromMetadata(records: MetadataFileRecord[]): Record<string, string> {
  const hints: Record<string, string> = {};
  const regex = /([A-Za-z0-9_.-]+)~([0-9a-fA-F]{8,32})/g;

  for (const rec of records) {
    let m: RegExpExecArray | null;
    while ((m = regex.exec(rec.content)) !== null) {
      const base = m[1].toLowerCase();
      if (!hints[base]) {
        hints[base] = `${m[1]}~${m[2].toLowerCase()}`;
      }
    }
  }
  return hints;
}

export function parseReferenceFolder(files: IngestedFile[]): {
  slots: Record<string, ReferenceSlot>;
  rootFolderName: string | null;
  unmatchedFiles: IngestedFile[];
} {
  const slotsMap: Record<string, ReferenceSlot> = {};
  let detectedRoot: string | null = null;
  const unmatchedFiles: IngestedFile[] = [];

  for (const file of files) {
    const parts = normalizePath(file.path).split('/').filter(Boolean);
    if (parts.length < 2) {
      unmatchedFiles.push(file);
      continue;
    }

    // Find a version folder segment like `v12`, `v1`, `v104`
    let versionIdx = -1;
    for (let i = parts.length - 2; i >= 1; i--) {
      if (parseVersionNumber(parts[i]) !== null) {
        versionIdx = i;
        break;
      }
    }

    if (versionIdx === -1) {
      // Check for GUID root even if file sits outside version folder
      for (const seg of parts) {
        if (isProbablyGuidFolder(seg)) {
          detectedRoot = seg;
          break;
        }
      }
      unmatchedFiles.push(file);
      continue;
    }

    const versionName = parts[versionIdx];
    const slotFolderName = parts[versionIdx - 1];
    const insidePathParts = parts.slice(versionIdx + 1);
    const insideRel = insidePathParts.join('/');

    // Detect optional root container folder (e.g. `00000000-0000-0000-0000-...`)
    let slotRootName: string | null = null;
    if (versionIdx >= 2) {
      const parentCandidate = parts[versionIdx - 2];
      slotRootName = parentCandidate;
      if (isProbablyGuidFolder(parentCandidate) || !detectedRoot) {
        detectedRoot = parentCandidate;
      }
    }

    const tildeIdx = slotFolderName.indexOf('~');
    const baseName = tildeIdx >= 0 ? slotFolderName.slice(0, tildeIdx) : slotFolderName;
    const hash = tildeIdx >= 0 ? slotFolderName.slice(tildeIdx + 1) : null;

    if (!slotsMap[slotFolderName]) {
      slotsMap[slotFolderName] = {
        baseName,
        folderName: slotFolderName,
        hash,
        versions: [],
        selectedVersion: versionName,
        versionContents: {},
        rootFolderName: slotRootName,
      };
    }

    const slot = slotsMap[slotFolderName];
    if (!slot.versionContents[versionName]) {
      slot.versionContents[versionName] = {
        version: versionName,
        dataFile0: null,
        headerFile1: null,
        manifestFile: null,
        blobsType: 'none',
        blobsFiles: [],
        blobsRelativePaths: {},
        extraFiles: [],
      };
      slot.versions.push(versionName);
    }

    const vc: ReferenceVersionContent = slot.versionContents[versionName];
    const firstInside = insidePathParts[0];

    if (insidePathParts.length === 1 && firstInside === '0') {
      vc.dataFile0 = file;
    } else if (insidePathParts.length === 1 && firstInside === '1') {
      vc.headerFile1 = file;
    } else if (insidePathParts.length === 1 && firstInside.toLowerCase() === 'manifest') {
      vc.manifestFile = file;
    } else if (insidePathParts.length === 1 && firstInside.toLowerCase() === 'blobs') {
      vc.blobsType = 'file';
      vc.blobsFiles.push(file);
      vc.blobsRelativePaths[file.path] = 'blobs';
    } else if (insidePathParts.length >= 2 && firstInside.toLowerCase() === 'blobs') {
      vc.blobsType = 'directory';
      vc.blobsFiles.push(file);
      vc.blobsRelativePaths[file.path] = insideRel;
    } else {
      vc.extraFiles.push({ relativePath: insideRel, file });
    }
  }

  // Sort versions ascending and select highest version by default
  for (const key of Object.keys(slotsMap)) {
    const slot = slotsMap[key];
    slot.versions.sort((a, b) => (parseVersionNumber(a) ?? 0) - (parseVersionNumber(b) ?? 0));
    slot.selectedVersion = slot.versions[slot.versions.length - 1] ?? slot.selectedVersion;
  }

  return { slots: slotsMap, rootFolderName: detectedRoot, unmatchedFiles };
}

export function matchReferenceSlot(
  baseName: string,
  refSlots: Record<string, ReferenceSlot>
): ReferenceSlot | null {
  const norm = baseName.trim().toLowerCase();
  const keys = Object.keys(refSlots);
  // Exact baseName match
  for (const key of keys) {
    if (refSlots[key].baseName.trim().toLowerCase() === norm) {
      return refSlots[key];
    }
  }
  // Exact full folder name match
  for (const key of keys) {
    if (refSlots[key].folderName.trim().toLowerCase() === norm) {
      return refSlots[key];
    }
  }
  // Fuzzy prefix/contains match if unique
  const partial = keys.filter((key) => {
    const rb = refSlots[key].baseName.trim().toLowerCase();
    return rb.startsWith(norm) || norm.startsWith(rb);
  });
  if (partial.length === 1) {
    return refSlots[partial[0]];
  }
  return null;
}

export async function parseSaveGarageFiles(
  files: IngestedFile[],
  refSlots: Record<string, ReferenceSlot>
): Promise<{
  slots: SaveSlotMapping[];
  rootMetadata: MetadataFileRecord[];
}> {
  const rootMetaFiles: IngestedFile[] = [];
  const grouped = new Map<string, { folderPath: string; folderName: string; files: IngestedFile[] }>();

  for (const f of files) {
    const parts = normalizePath(f.path).split('/').filter(Boolean);
    const fileName = parts[parts.length - 1];
    const lowerName = fileName.toLowerCase();

    // Check if file is a root metadata file (not inside a 000X-... slot folder)
    if (METADATA_FILENAMES.has(lowerName) || (lowerName.endsWith('.json') && parts.length <= 2)) {
      rootMetaFiles.push(f);
      // If it sits directly inside a `000X-...` slot folder, also attach locally below
      const parentName = parts.length >= 2 ? parts[parts.length - 2] : '';
      if (!/^\d{2,6}[-_]/.test(parentName)) {
        continue;
      }
    }

    // Determine which folder represents the slot container
    let folderName = 'SaveSlot';
    let folderPath = 'SaveSlot';

    if (parts.length >= 2) {
      // Prefer deepest parent matching `000X-Name`
      let foundIdx = -1;
      for (let i = parts.length - 2; i >= 0; i--) {
        if (/^\d{2,6}[-_]/.test(parts[i]) && parts[i].toLowerCase() !== 'editable') {
          foundIdx = i;
          break;
        }
      }
      if (foundIdx !== -1) {
        folderName = parts[foundIdx];
        folderPath = parts.slice(0, foundIdx + 1).join('/');
      } else {
        // Fallback: immediate parent folder (skip generic "editable" if alone)
        const parent = parts[parts.length - 2];
        folderName = parent.toLowerCase() === 'editable' ? 'Player' : parent;
        folderPath = parts.slice(0, parts.length - 1).join('/');
      }
    } else {
      // Flat uploaded file with no folder
      folderName = 'UploadedSlot';
      folderPath = 'UploadedSlot';
    }

    const existing = grouped.get(folderPath);
    if (existing) {
      existing.files.push(f);
    } else {
      grouped.set(folderPath, { folderPath, folderName, files: [f] });
    }
  }

  const rootMetadata = await parseMetadataRecords(rootMetaFiles);
  const hashHints = extractHashHintsFromMetadata(rootMetadata);

  const slots: SaveSlotMapping[] = [];

  for (const [, group] of grouped.entries()) {
    const { index: sourceIndex, baseName } = stripLeadingIndex(group.folderName);
    const localMetaFiles = group.files.filter(
      (f) => METADATA_FILENAMES.has(f.name.toLowerCase()) || f.name.toLowerCase().endsWith('.json')
    );
    const dataCandidatesFiles = group.files.filter(
      (f) => !METADATA_FILENAMES.has(f.name.toLowerCase())
    );

    const candidateFiles: SlotCandidateFile[] = dataCandidatesFiles
      .map((file, idx) => ({
        id: `${group.folderPath}::${file.path}::${idx}`,
        file,
        numericPrefix: getNumericFilePrefix(file.name),
        displayName: file.name,
      }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { numeric: true }));

    // Match 0000-... -> `0` and 0001-... -> `1`
    let dataFileId: string | null = null;
    let headerFileId: string | null = null;

    const primaryData = candidateFiles.find(isPrimaryDataCandidate);
    if (primaryData) {
      dataFileId = primaryData.id;
    }

    const primaryHeader = candidateFiles.find(
      (c) => c.id !== dataFileId && isHeaderCandidate(c)
    );
    if (primaryHeader) {
      headerFileId = primaryHeader.id;
    }

    // Fallback if non-standard names inside a slot with 2 files
    if (!dataFileId && candidateFiles.length > 0 && !candidateFiles[0].displayName.toLowerCase().endsWith('.json')) {
      dataFileId = candidateFiles[0].id;
    }
    if (!headerFileId && candidateFiles.length > 1) {
      const next = candidateFiles.find((c) => c.id !== dataFileId && !c.displayName.toLowerCase().endsWith('.json'));
      if (next) headerFileId = next.id;
    }

    const matchedRef = matchReferenceSlot(baseName, refSlots);
    const metaHint = hashHints[baseName.toLowerCase()];
    const targetFolderName = matchedRef
      ? matchedRef.folderName
      : metaHint ?? `${baseName}~${deterministicHex16(baseName)}`;
    const targetVersion = matchedRef ? matchedRef.selectedVersion : 'v12';

    const localMetadata = await parseMetadataRecords(localMetaFiles);

    slots.push({
      id: `slot::${group.folderPath}`,
      sourceFolderName: group.folderName,
      sourceFolderPath: group.folderPath,
      sourceIndex,
      baseName,
      included: true,
      candidateFiles,
      dataFileId,
      headerFileId,
      matchedReferenceKey: matchedRef ? matchedRef.folderName : null,
      targetFolderName,
      targetVersion,
      manifestMode: matchedRef ? 'preserve' : 'generate',
      localMetadata,
    });
  }

  slots.sort((a, b) => a.sourceFolderName.localeCompare(b.sourceFolderName, undefined, { numeric: true }));

  return { slots, rootMetadata };
}

export function getCandidateFileById(
  slot: SaveSlotMapping,
  candidateId: string | null
): IngestedFile | null {
  if (!candidateId) return null;
  const found = slot.candidateFiles.find((c) => c.id === candidateId);
  return found ? found.file : null;
}

export function getSelectedReferenceVersion(
  slot: SaveSlotMapping,
  refSlots: Record<string, ReferenceSlot>
): ReferenceVersionContent | null {
  if (!slot.matchedReferenceKey) return null;
  const ref = refSlots[slot.matchedReferenceKey];
  if (!ref) return null;
  return ref.versionContents[slot.targetVersion] ?? ref.versionContents[ref.selectedVersion] ?? null;
}
