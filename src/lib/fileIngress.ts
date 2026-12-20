import type { IngestedFile } from '../types/save';
import { normalizePath } from './format';

interface WebKitFileSystemEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath: string;
}

interface WebKitFileSystemFileEntry extends WebKitFileSystemEntry {
  file(success: (file: File) => void, error?: (err: unknown) => void): void;
}

interface WebKitFileSystemDirectoryReader {
  readEntries(
    success: (entries: WebKitFileSystemEntry[]) => void,
    error?: (err: unknown) => void
  ): void;
}

interface WebKitFileSystemDirectoryEntry extends WebKitFileSystemEntry {
  createReader(): WebKitFileSystemDirectoryReader;
}

function readAllDirectoryEntries(
  reader: WebKitFileSystemDirectoryReader
): Promise<WebKitFileSystemEntry[]> {
  return new Promise((resolve, reject) => {
    const collected: WebKitFileSystemEntry[] = [];
    const readBatch = () => {
      reader.readEntries(
        (entries) => {
          if (!entries.length) {
            resolve(collected);
          } else {
            collected.push(...entries);
            readBatch();
          }
        },
        (err) => reject(err)
      );
    };
    readBatch();
  });
}

async function traverseEntry(
  entry: WebKitFileSystemEntry,
  parentPath: string,
  out: IngestedFile[]
): Promise<void> {
  const currentPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
  if (entry.isFile) {
    const fileEntry = entry as WebKitFileSystemFileEntry;
    const file = await new Promise<File>((resolve, reject) => {
      fileEntry.file(resolve, reject);
    });
    out.push({
      path: normalizePath(currentPath),
      name: file.name,
      file,
      size: file.size,
    });
  } else if (entry.isDirectory) {
    const dirEntry = entry as WebKitFileSystemDirectoryEntry;
    const reader = dirEntry.createReader();
    const children = await readAllDirectoryEntries(reader);
    for (const child of children) {
      await traverseEntry(child, currentPath, out);
    }
  }
}

export async function readDroppedItems(dataTransfer: DataTransfer): Promise<IngestedFile[]> {
  const items = Array.from(dataTransfer.items || []);
  const entries: WebKitFileSystemEntry[] = [];

  for (const item of items) {
    if (item.kind !== 'file') continue;
    const withEntry = item as DataTransferItem & {
      webkitGetAsEntry?: () => WebKitFileSystemEntry | null;
    };
    const entry = withEntry.webkitGetAsEntry?.();
    if (entry) {
      entries.push(entry);
    }
  }

  if (entries.length > 0) {
    const out: IngestedFile[] = [];
    for (const entry of entries) {
      await traverseEntry(entry, '', out);
    }
    return out;
  }

  // Fallback to flat files list
  return Array.from(dataTransfer.files || []).map((file) => ({
    path: normalizePath(file.webkitRelativePath || file.name),
    name: file.name,
    file,
    size: file.size,
  }));
}

export function readFileList(fileList: FileList | File[]): IngestedFile[] {
  return Array.from(fileList).map((file) => ({
    path: normalizePath((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name),
    name: file.name,
    file,
    size: file.size,
  }));
}

export interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
  }) => Promise<FileSystemDirectoryHandle>;
}

export function supportsDirectoryPicker(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function';
}

export async function readDirectoryHandleRecursive(
  handle: FileSystemDirectoryHandle,
  prefix = ''
): Promise<IngestedFile[]> {
  const out: IngestedFile[] = [];
  const rootPrefix = prefix || handle.name;
  // Use iterator compatible with modern Chromium DOM types
  const dirEntries = handle as unknown as {
    values(): AsyncIterableIterator<FileSystemHandle>;
  };

  for await (const entry of dirEntries.values()) {
    const nextPath = `${rootPrefix}/${entry.name}`;
    if (entry.kind === 'file') {
      const fileHandle = entry as FileSystemFileHandle;
      const file = await fileHandle.getFile();
      out.push({
        path: normalizePath(nextPath),
        name: file.name,
        file,
        size: file.size,
      });
    } else if (entry.kind === 'directory') {
      const nested = await readDirectoryHandleRecursive(entry as FileSystemDirectoryHandle, nextPath);
      out.push(...nested);
    }
  }
  return out;
}
