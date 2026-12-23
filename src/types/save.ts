export interface IngestedFile {
  /** Normalized POSIX-style relative path without leading slash */
  path: string;
  /** Filename only */
  name: string;
  file: File;
  size: number;
}

export interface MetadataFileRecord {
  path: string;
  name: string;
  size: number;
  content: string;
  parsed: unknown | null;
  parseError?: string;
}

export interface ReferenceSlot {
  /** Normalized slot base name before `~hash`, e.g. "Player" */
  baseName: string;
  /** Full folder name in reference, e.g. "Player~333dc56ddffd8ea0" */
  folderName: string;
  /** Hash suffix after `~`, if present */
  hash: string | null;
  /** All detected version folders sorted ascending by version number */
  versions: string[];
  /** Highest version folder selected by default, e.g. "v12" */
  selectedVersion: string;
  /** Files keyed by version folder name */
  versionContents: Record<string, ReferenceVersionContent>;
  /** Root container folder (e.g. GUID folder) if detected */
  rootFolderName: string | null;
}

export interface ReferenceVersionContent {
  version: string;
  dataFile0: IngestedFile | null;
  headerFile1: IngestedFile | null;
  manifestFile: IngestedFile | null;
  blobsType: 'none' | 'file' | 'directory';
  blobsFiles: IngestedFile[];
  /** Relative paths inside `v#/` for blobs files when directory */
  blobsRelativePaths: Record<string, string>;
  /** Any extra files inside `v#/` that should be preserved untouched */
  extraFiles: Array<{ relativePath: string; file: IngestedFile }>;
}

export type ManifestMode = 'preserve' | 'sync' | 'generate';
export type FreshBlobsMode = 'empty-file' | 'empty-dir' | 'omit';

export interface SlotCandidateFile {
  id: string;
  file: IngestedFile;
  numericPrefix: string | null;
  displayName: string;
}

export interface SaveSlotMapping {
  id: string;
  /** Original Save Garage folder name, e.g. "0000-Player" */
  sourceFolderName: string;
  /** Full relative source folder path, e.g. "editable/0000-Player" */
  sourceFolderPath: string;
  /** Numeric prefix from Save Garage folder, e.g. "0000" */
  sourceIndex: string | null;
  /** Cleaned base slot name, e.g. "Player", "SARC0000", "SettingsProfileSettings" */
  baseName: string;
  /** Whether to include this slot in the exported folder / zip */
  included: boolean;
  /** All files found inside this Save Garage slot folder */
  candidateFiles: SlotCandidateFile[];
  /** Selected primary save data file mapped to `0` */
  dataFileId: string | null;
  /** Selected save header file mapped to `1` */
  headerFileId: string | null;
  /** Matched reference slot folder name if found */
  matchedReferenceKey: string | null;
  /** Editable target folder name, e.g. "Player~333dc56ddffd8ea0" */
  targetFolderName: string;
  /** Editable target version folder, e.g. "v12" */
  targetVersion: string;
  /** How to handle manifest in output */
  manifestMode: ManifestMode;
  /** Computed/cached metadata from file digests */
  dataDigest?: FileDigest;
  headerDigest?: FileDigest;
  /** Analyzed manifest state */
  manifestAnalysis?: ManifestAnalysis;
  /** Optional metadata files inside this slot folder */
  localMetadata: MetadataFileRecord[];
}

export interface FileDigest {
  size: number;
  sha256: string;
  crc32: string;
  hexPreview: string;
  asciiPreview: string;
  magicLabel: string;
}

export interface ManifestOffsetMatch {
  offset: number;
  endian: 'LE' | 'BE';
  entry: '0' | '1';
  value: number;
}

export interface ManifestAnalysis {
  source: 'reference' | 'generated' | 'none';
  format: 'json' | 'text' | 'binary' | 'empty';
  originalText: string | null;
  originalBytes: Uint8Array | null;
  syncedText: string | null;
  syncedChanges: string[];
  generatedText: string;
  offsetMatches: ManifestOffsetMatch[];
  canAutoSync: boolean;
  hexPreview: string;
  note: string;
}

export type ValidationSeverity = 'ok' | 'warning' | 'error' | 'info';

export interface ValidationIssue {
  id: string;
  slotId: string | null;
  severity: ValidationSeverity;
  code: string;
  message: string;
}

export interface ExportOptions {
  /** Wrap output inside root folder name (e.g. detected GUID folder) if non-empty */
  rootFolderName: string;
  includeRootFolder: boolean;
  /** What to do for `blobs` when no reference blobs exist */
  freshBlobsMode: FreshBlobsMode;
  /** Preserve extra unknown files found in reference v# folder */
  preserveExtraReferenceFiles: boolean;
  /** Zip download filename (without .zip or with .zip handled gracefully) */
  zipFileName: string;
}

export interface OutputTreeNode {
  name: string;
  path: string;
  kind: 'folder' | 'file';
  size?: number;
  origin?: 'source-0' | 'source-1' | 'ref-blobs' | 'ref-manifest' | 'synced-manifest' | 'generated-manifest' | 'generated-blobs' | 'ref-extra';
  originLabel?: string;
  children?: OutputTreeNode[];
  warning?: string;
}

export type WorkspaceTab = 'mapping' | 'tree' | 'inspector' | 'guide';

export type ConversionDirection = 'automated' | 'garage-to-port' | 'port-to-garage';

export interface ReferenceGarageSlot {
  /** Base name stripped of numeric prefix, e.g. "Player" */
  baseName: string;
  /** Original Save Garage folder name, e.g. "0000-Player" */
  folderName: string;
  /** Numeric prefix, e.g. "0000" */
  prefix: string | null;
  /** Detected data filename (e.g. "0000-Save Game Data") if present */
  dataFileName: string | null;
  /** Detected header filename (e.g. "0001-Save Game Header") if present */
  headerFileName: string | null;
}

export interface ReverseSlotMapping {
  id: string;
  /** Full port slot folder name, e.g. "Player~333dc56ddffd8ea0" */
  sourceFolderName: string;
  /** Relative path to port slot folder */
  sourceFolderPath: string;
  /** Stripped base name before `~hash`, e.g. "Player" */
  baseName: string;
  /** Hash suffix after `~`, if present */
  hash: string | null;
  /** Detected version folders sorted ascending (e.g. ["v10", "v12"]) */
  versions: string[];
  /** Selected version folder (highest by default), or empty string if missing */
  selectedVersion: string;
  /** True if no v# subfolder was found inside this port slot folder */
  missingVersionFolder: boolean;
  /** Contents keyed by version folder name */
  versionContents: Record<string, ReferenceVersionContent>;
  /** Matched reference Save Garage folder key if found */
  matchedGarageRefKey: string | null;
  /** Editable target Save Garage folder name, e.g. "0000-Player" */
  targetFolderName: string;
  /** Output filename for file `0` (default: "0000-Save Game Data") */
  targetDataFileName: string;
  /** Output filename for file `1` (default: "0001-Save Game Header") */
  targetHeaderFileName: string;
  /** Whether to include this slot in the Save Garage export */
  included: boolean;
  /** Computed digests for inner `0` and `1` files */
  dataDigest?: FileDigest;
  headerDigest?: FileDigest;
  /** Analyzed manifest state for read-only inspection */
  manifestAnalysis?: ManifestAnalysis;
}

export interface ReverseExportOptions {
  /** Wrap all 000X-Name/ folders inside editable/ (checked by default) */
  wrapInEditableFolder: boolean;
  /** Default zip filename (without .zip or with .zip handled gracefully) */
  zipFileName: string;
}

export type ExportStatus =
  | { state: 'idle' }
  | { state: 'working'; message: string; progress: number }
  | { state: 'success'; method: 'zip' | 'directory'; summary: string; fileCount: number; totalBytes: number; targetName: string }
  | { state: 'error'; method: 'zip' | 'directory'; message: string; suggestZipFallback?: boolean };
