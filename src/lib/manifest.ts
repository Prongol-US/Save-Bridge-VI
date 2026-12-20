import type {
  FileDigest,
  IngestedFile,
  ManifestAnalysis,
  ManifestOffsetMatch,
  ReferenceVersionContent,
} from '../types/save';
import { formatHexDump } from './format';

function isMostlyPrintableText(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return true;
  let nonPrintable = 0;
  const sampleLen = Math.min(bytes.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    const b = bytes[i];
    if (b === 0) return false;
    const ok =
      b === 9 || // \t
      b === 10 || // \n
      b === 13 || // \r
      (b >= 32 && b <= 126) ||
      b >= 128; // allow UTF-8 multibyte
    if (!ok) nonPrintable++;
  }
  return nonPrintable / sampleLen < 0.05;
}

function scanBinaryForSizes(
  manifestBytes: Uint8Array,
  refSize0: number | null,
  refSize1: number | null
): ManifestOffsetMatch[] {
  const matches: ManifestOffsetMatch[] = [];
  if (manifestBytes.length < 4) return matches;

  const view = new DataView(
    manifestBytes.buffer,
    manifestBytes.byteOffset,
    manifestBytes.byteLength
  );

  const targets: Array<{ entry: '0' | '1'; value: number }> = [];
  if (refSize0 !== null && refSize0 >= 16 && refSize0 <= 0xffffffff) {
    targets.push({ entry: '0', value: refSize0 });
  }
  if (refSize1 !== null && refSize1 >= 16 && refSize1 <= 0xffffffff && refSize1 !== refSize0) {
    targets.push({ entry: '1', value: refSize1 });
  }
  if (targets.length === 0) return matches;

  for (let offset = 0; offset <= manifestBytes.length - 4; offset++) {
    const le = view.getUint32(offset, true);
    const be = view.getUint32(offset, false);
    for (const target of targets) {
      if (le === target.value) {
        matches.push({ offset, endian: 'LE', entry: target.entry, value: target.value });
      } else if (be === target.value) {
        matches.push({ offset, endian: 'BE', entry: target.entry, value: target.value });
      }
    }
    if (matches.length >= 24) break;
  }

  return matches;
}

function buildFreshManifestJson(
  slotName: string,
  targetFolderName: string,
  version: string,
  dataFile: IngestedFile | null,
  headerFile: IngestedFile | null,
  dataDigest?: FileDigest,
  headerDigest?: FileDigest
): string {
  const entries: Record<string, Record<string, unknown>> = {};

  if (dataFile) {
    entries['0'] = {
      file: '0',
      role: 'save_data',
      source: dataFile.name,
      size: dataDigest?.size ?? dataFile.size,
      ...(dataDigest ? { sha256: dataDigest.sha256, crc32: dataDigest.crc32 } : {}),
    };
  }

  if (headerFile) {
    entries['1'] = {
      file: '1',
      role: 'save_header',
      source: headerFile.name,
      size: headerDigest?.size ?? headerFile.size,
      ...(headerDigest ? { sha256: headerDigest.sha256, crc32: headerDigest.crc32 } : {}),
    };
  }

  const payload = {
    schema: 'savebridge-container-manifest/1',
    slot: slotName,
    target: targetFolderName,
    version,
    generatedAt: new Date().toISOString(),
    entries,
  };

  return JSON.stringify(payload, null, 2);
}

const SIZE_KEYS = new Set([
  'size',
  'length',
  'byteLength',
  'bytes',
  'fileSize',
  'filesize',
  'compressedSize',
  'uncompressedSize',
]);

const SHA256_KEYS = new Set(['sha256', 'sha_256', 'hash256']);
const CRC32_KEYS = new Set(['crc32', 'crc_32', 'crc']);

function patchEntryObject(
  obj: Record<string, unknown>,
  entryKey: '0' | '1',
  digest: FileDigest | undefined,
  file: IngestedFile | null,
  changes: string[],
  pathPrefix: string
): void {
  if (!file) return;
  const newSize = digest?.size ?? file.size;

  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (SIZE_KEYS.has(key) && typeof val === 'number' && val !== newSize) {
      // Avoid overwriting compressedSize if uncompressed differs unless it's plain size
      obj[key] = newSize;
      changes.push(`${pathPrefix}.${key}: ${val} → ${newSize}`);
    } else if (SHA256_KEYS.has(key.toLowerCase()) && typeof val === 'string' && digest && val !== digest.sha256) {
      obj[key] = digest.sha256;
      changes.push(`${pathPrefix}.${key}: updated SHA-256`);
    } else if (CRC32_KEYS.has(key.toLowerCase()) && typeof val === 'string' && digest && val.toLowerCase() !== digest.crc32.toLowerCase()) {
      obj[key] = digest.crc32;
      changes.push(`${pathPrefix}.${key}: ${val} → ${digest.crc32}`);
    } else if (key === 'source' && typeof val === 'string' && val !== file.name) {
      obj[key] = file.name;
      changes.push(`${pathPrefix}.source: "${val}" → "${file.name}"`);
    }
  }

  // Keep reference intact — only note entry id
  void entryKey;
}

function trySyncJsonManifest(
  parsed: unknown,
  dataFile: IngestedFile | null,
  headerFile: IngestedFile | null,
  dataDigest?: FileDigest,
  headerDigest?: FileDigest
): { synced: unknown; changes: string[] } {
  const clone = JSON.parse(JSON.stringify(parsed)) as unknown;
  const changes: string[] = [];

  const visit = (node: unknown, path: string): void => {
    if (!node || typeof node !== 'object') return;

    if (Array.isArray(node)) {
      node.forEach((item, idx) => {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const rec = item as Record<string, unknown>;
          const idVal = rec.name ?? rec.id ?? rec.file ?? rec.path ?? rec.index ?? rec.blob ?? rec.key;
          const strId = idVal !== undefined && idVal !== null ? String(idVal).trim() : '';
          if (strId === '0' || strId === '0000' || /^0$/.test(strId)) {
            patchEntryObject(rec, '0', dataDigest, dataFile, changes, `${path}[${idx}]`);
          } else if (strId === '1' || strId === '0001' || /^1$/.test(strId)) {
            patchEntryObject(rec, '1', headerDigest, headerFile, changes, `${path}[${idx}]`);
          }
        }
        visit(item, `${path}[${idx}]`);
      });
      return;
    }

    const rec = node as Record<string, unknown>;
    if (rec['0'] && typeof rec['0'] === 'object' && !Array.isArray(rec['0'])) {
      patchEntryObject(rec['0'] as Record<string, unknown>, '0', dataDigest, dataFile, changes, `${path}.0`);
    }
    if (rec['1'] && typeof rec['1'] === 'object' && !Array.isArray(rec['1'])) {
      patchEntryObject(rec['1'] as Record<string, unknown>, '1', headerDigest, headerFile, changes, `${path}.1`);
    }

    for (const key of Object.keys(rec)) {
      const child = rec[key];
      if (child && typeof child === 'object') {
        if (key === '0' || key === '1') continue; // already patched above
        visit(child, path ? `${path}.${key}` : key);
      }
    }
  };

  visit(clone, 'root');
  return { synced: clone, changes };
}

export async function analyzeManifest(params: {
  slotName: string;
  targetFolderName: string;
  version: string;
  dataFile: IngestedFile | null;
  headerFile: IngestedFile | null;
  dataDigest?: FileDigest;
  headerDigest?: FileDigest;
  refVersion: ReferenceVersionContent | null;
}): Promise<ManifestAnalysis> {
  const {
    slotName,
    targetFolderName,
    version,
    dataFile,
    headerFile,
    dataDigest,
    headerDigest,
    refVersion,
  } = params;

  const generatedText = buildFreshManifestJson(
    slotName,
    targetFolderName,
    version,
    dataFile,
    headerFile,
    dataDigest,
    headerDigest
  );

  if (!refVersion || !refVersion.manifestFile) {
    return {
      source: 'generated',
      format: 'json',
      originalText: null,
      originalBytes: null,
      syncedText: generatedText,
      syncedChanges: ['Generated fresh container manifest with entries 0 and 1'],
      generatedText,
      offsetMatches: [],
      canAutoSync: false,
      hexPreview: formatHexDump(new TextEncoder().encode(generatedText), 256),
      note: 'No reference manifest supplied. A clean JSON manifest can be generated from your uploaded 0 and 1 files.',
    };
  }

  const buf = await refVersion.manifestFile.file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const hexPreview = formatHexDump(bytes, 256);

  if (bytes.length === 0) {
    return {
      source: 'reference',
      format: 'empty',
      originalText: '',
      originalBytes: bytes,
      syncedText: null,
      syncedChanges: [],
      generatedText,
      offsetMatches: [],
      canAutoSync: false,
      hexPreview,
      note: 'Reference manifest is empty (0 bytes). Preserved as-is by default.',
    };
  }

  if (isMostlyPrintableText(bytes)) {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    try {
      const parsed = JSON.parse(text) as unknown;
      const { synced, changes } = trySyncJsonManifest(
        parsed,
        dataFile,
        headerFile,
        dataDigest,
        headerDigest
      );
      const syncedText = JSON.stringify(synced, null, 2);
      return {
        source: 'reference',
        format: 'json',
        originalText: text,
        originalBytes: bytes,
        syncedText,
        syncedChanges: changes,
        generatedText,
        offsetMatches: [],
        canAutoSync: changes.length > 0,
        hexPreview,
        note:
          changes.length > 0
            ? `Detected JSON manifest with ${changes.length} updatable field(s) for entries 0 and 1.`
            : 'Detected JSON manifest. Entry 0/1 sizes and hashes already match (or no matching numeric/hash fields were detected).',
      };
    } catch {
      return {
        source: 'reference',
        format: 'text',
        originalText: text,
        originalBytes: bytes,
        syncedText: null,
        syncedChanges: [],
        generatedText,
        offsetMatches: [],
        canAutoSync: false,
        hexPreview,
        note: 'Reference manifest is plain text (non-JSON). Preserved untouched by default to avoid corruption.',
      };
    }
  }

  // Binary manifest — never corrupt automatically!
  const refSize0 = refVersion.dataFile0?.size ?? null;
  const refSize1 = refVersion.headerFile1?.size ?? null;
  const offsetMatches = scanBinaryForSizes(bytes, refSize0, refSize1);

  return {
    source: 'reference',
    format: 'binary',
    originalText: null,
    originalBytes: bytes,
    syncedText: null,
    syncedChanges: [],
    generatedText,
    offsetMatches,
    canAutoSync: false,
    hexPreview,
    note:
      offsetMatches.length > 0
        ? `Binary reference manifest preserved byte-for-byte. Found ${offsetMatches.length} uint32 offset(s) matching reference 0/1 size.`
        : 'Binary reference manifest preserved byte-for-byte.',
  };
}
