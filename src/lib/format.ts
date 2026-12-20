import type { FileDigest } from '../types/save';

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function formatBytes(bytes: number, decimals = 2): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const k = 1024;
  const units = ['KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)) - 1, units.length - 1);
  const value = bytes / Math.pow(k, i + 1);
  return `${value.toFixed(value >= 100 ? 0 : decimals)} ${units[i]}`;
}

export function formatSignedBytes(delta: number): string {
  if (delta === 0) return '0 B';
  const sign = delta > 0 ? '+' : '-';
  return `${sign}${formatBytes(Math.abs(delta))}`;
}

export function normalizePath(path: string): string {
  return path
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/')
    .trim();
}

export function dirname(path: string): string {
  const normalized = normalizePath(path);
  const idx = normalized.lastIndexOf('/');
  return idx === -1 ? '' : normalized.slice(0, idx);
}

export function basename(path: string): string {
  const normalized = normalizePath(path);
  const idx = normalized.lastIndexOf('/');
  return idx === -1 ? normalized : normalized.slice(idx + 1);
}

export function computeCrc32(bytes: Uint8Array): string {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

export async function computeSha256(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const view = new Uint8Array(bytes.byteLength);
    view.set(bytes);
    const hashBuffer = await crypto.subtle.digest('SHA-256', view.buffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Minimal fallback hash marker if subtle crypto unavailable
  return `crc32:${computeCrc32(bytes)}`;
}

export function formatHexDump(bytes: Uint8Array, maxBytes = 256): string {
  const slice = bytes.subarray(0, Math.min(bytes.length, maxBytes));
  if (slice.length === 0) return '(empty — 0 bytes)';
  const lines: string[] = [];
  for (let offset = 0; offset < slice.length; offset += 16) {
    const row = slice.subarray(offset, offset + 16);
    const addr = offset.toString(16).padStart(4, '0');
    const hexParts: string[] = [];
    let ascii = '';
    for (let i = 0; i < 16; i++) {
      if (i < row.length) {
        const b = row[i];
        hexParts.push(b.toString(16).padStart(2, '0'));
        ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : '.';
      } else {
        hexParts.push('  ');
        ascii += ' ';
      }
      if (i === 7) hexParts.push('');
    }
    lines.push(`${addr}  ${hexParts.join(' ')}  |${ascii}|`);
  }
  if (bytes.length > maxBytes) {
    lines.push(`... (${formatBytes(bytes.length - maxBytes)} more not shown)`);
  }
  return lines.join('\n');
}

export function detectMagicSignature(bytes: Uint8Array): string {
  if (bytes.length === 0) return 'Empty (0 bytes)';
  const head = bytes.subarray(0, Math.min(bytes.length, 32));
  const ascii = Array.from(head)
    .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : ''))
    .join('')
    .trim();

  if (head[0] === 0x7b || head[0] === 0x5b) return 'Possible JSON / text';
  if (head.length >= 4 && head[0] === 0x1f && head[1] === 0x8b) return 'GZIP compressed stream';
  if (head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) {
    return 'ZIP archive header';
  }
  if (head.length >= 4 && head[0] === 0x78 && (head[1] === 0x9c || head[1] === 0x01 || head[1] === 0xda)) {
    return 'zlib compressed stream';
  }
  if (head.length >= 4 && head[0] === 0x00 && head[1] === 0x01 && head[2] === 0x00 && head[3] === 0x00) {
    return 'Binary header (00 01 00 00)';
  }
  if (ascii.length >= 4 && /^[\x20-\x7e\r\n\t]+$/.test(new TextDecoder('utf-8', { fatal: false }).decode(head))) {
    return `Text ("${ascii.slice(0, 16)}")`;
  }
  const firstBytes = Array.from(head.subarray(0, 4))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(' ');
  return `Binary (${firstBytes})`;
}

export async function inspectFileDigest(file: File): Promise<FileDigest> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const [sha256, crc32] = await Promise.all([
    computeSha256(bytes),
    Promise.resolve(computeCrc32(bytes)),
  ]);
  const previewSlice = bytes.subarray(0, Math.min(bytes.length, 64));
  const asciiPreview = Array.from(previewSlice)
    .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'))
    .join('');

  return {
    size: bytes.length,
    sha256,
    crc32,
    hexPreview: formatHexDump(bytes, 192),
    asciiPreview,
    magicLabel: detectMagicSignature(bytes),
  };
}

export function deterministicHex16(seed: string): string {
  // Simple FNV-1a 64-bit inspired hex generator for editable fresh-container naming
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + i * 31;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

export function isProbablyGuidFolder(name: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(name.trim());
}

export function parseVersionNumber(versionFolder: string): number | null {
  const m = /^v(\d+)$/i.exec(versionFolder.trim());
  return m ? parseInt(m[1], 10) : null;
}

export function sanitizeSegment(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
}
