/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FolderOutput,
  Info,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type {
  ConversionDirection,
  ExportOptions,
  ExportStatus,
  IngestedFile,
  ManifestMode,
  MetadataFileRecord,
  ReferenceGarageSlot,
  ReferenceSlot,
  ReverseExportOptions,
  ReverseSlotMapping,
  SaveSlotMapping,
  WorkspaceTab,
} from './types/save';
import { Header } from './components/Header';
import { DropZones } from './components/DropZones';
import { SlotMappingTable } from './components/SlotMappingTable';
import { InspectorPanel } from './components/InspectorPanel';
import { OutputTreeView } from './components/OutputTreeView';
import { ReverseDropZones } from './components/ReverseDropZones';
import { ReverseSlotMappingTable } from './components/ReverseSlotMappingTable';
import { ReverseInspectorPanel } from './components/ReverseInspectorPanel';
import { ReverseOutputTreeView } from './components/ReverseOutputTreeView';
import { GuideView } from './components/GuideView';
import { DesktopUpdateModal } from './components/DesktopUpdateModal';
import {
  getCandidateFileById,
  getSelectedReferenceVersion,
  matchReferenceSlot,
  parseReferenceFolder,
  parseSaveGarageFiles,
} from './lib/parser';
import { analyzeManifest } from './lib/manifest';
import {
  buildOutputTree,
  buildValidationIssues,
  exportAsZip,
  writeDirectlyToFolder,
} from './lib/exporter';
import {
  buildReverseOutputTree,
  buildReverseValidationIssues,
  exportReverseAsZip,
  getReverseVersionContent,
  parsePortSourceFiles,
  parseReferenceGarageFolder,
  writeReverseDirectlyToFolder,
} from './lib/reverse';
import { formatBytes, inspectFileDigest } from './lib/format';
import { supportsDirectoryPicker } from './lib/fileIngress';

const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  rootFolderName: '',
  includeRootFolder: false,
  freshBlobsMode: 'empty-file',
  preserveExtraReferenceFiles: true,
  zipFileName: 'compatible-save-export',
};

const DEFAULT_REVERSE_EXPORT_OPTIONS: ReverseExportOptions = {
  wrapInEditableFolder: true,
  zipFileName: 'savegarage-editable-export',
};

function mergeFilesByPath(existing: IngestedFile[], added: IngestedFile[]): IngestedFile[] {
  const map = new Map<string, IngestedFile>();
  for (const f of existing) map.set(f.path, f);
  for (const f of added) map.set(f.path, f);
  return Array.from(map.values());
}

export default function App() {
  const [direction, setDirection] = useState<ConversionDirection>('garage-to-port');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('mapping');

  // === Forward mode state (Save Garage -> Port) ===
  const [sourceFiles, setSourceFiles] = useState<IngestedFile[]>([]);
  const [refFiles, setRefFiles] = useState<IngestedFile[]>([]);
  const [refSlots, setRefSlots] = useState<Record<string, ReferenceSlot>>({});
  const [refRootFolder, setRefRootFolder] = useState<string | null>(null);
  const [slots, setSlots] = useState<SaveSlotMapping[]>([]);
  const [rootMetadata, setRootMetadata] = useState<MetadataFileRecord[]>([]);
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [exportOptions, setExportOptions] = useState<ExportOptions>(DEFAULT_EXPORT_OPTIONS);

  // === Reverse mode state (Port -> Save Garage) ===
  const [portFiles, setPortFiles] = useState<IngestedFile[]>([]);
  const [portRootFolder, setPortRootFolder] = useState<string | null>(null);
  const [refGarageFiles, setRefGarageFiles] = useState<IngestedFile[]>([]);
  const [refGarageSlots, setRefGarageSlots] = useState<Record<string, ReferenceGarageSlot>>({});
  const [refGarageRootName, setRefGarageRootName] = useState<string | null>(null);
  const [reverseSlots, setReverseSlots] = useState<ReverseSlotMapping[]>([]);
  const [selectedReverseSlotId, setSelectedReverseSlotId] = useState<string | null>(null);
  const [reverseExportOptions, setReverseExportOptions] = useState<ReverseExportOptions>(
    DEFAULT_REVERSE_EXPORT_OPTIONS
  );

  // === Shared UI feedback ===
  const [isProcessing, setIsProcessing] = useState(false);
  const [processError, setProcessError] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState<ExportStatus>({ state: 'idle' });
  const [showAllIssues, setShowAllIssues] = useState(false);
  const [updatesModalOpen, setUpdatesModalOpen] = useState(false);

  const enrichSlots = useCallback(
    async (
      rawSlots: SaveSlotMapping[],
      currentRefSlots: Record<string, ReferenceSlot>
    ): Promise<SaveSlotMapping[]> => {
      return Promise.all(
        rawSlots.map(async (slot) => {
          const dataFile = getCandidateFileById(slot, slot.dataFileId);
          const headerFile = getCandidateFileById(slot, slot.headerFileId);
          const refVersion = getSelectedReferenceVersion(slot, currentRefSlots);

          const [dataDigest, headerDigest] = await Promise.all([
            dataFile ? inspectFileDigest(dataFile.file) : Promise.resolve(undefined),
            headerFile ? inspectFileDigest(headerFile.file) : Promise.resolve(undefined),
          ]);

          const manifestAnalysis = await analyzeManifest({
            slotName: slot.baseName,
            targetFolderName: slot.targetFolderName,
            version: slot.targetVersion,
            dataFile,
            headerFile,
            dataDigest,
            headerDigest,
            refVersion,
          });

          let nextManifestMode: ManifestMode = slot.manifestMode;
          if (!refVersion?.manifestFile) {
            nextManifestMode = 'generate';
          } else if (nextManifestMode === 'sync' && !manifestAnalysis.canAutoSync) {
            nextManifestMode = 'preserve';
          }

          return {
            ...slot,
            dataDigest,
            headerDigest,
            manifestAnalysis,
            manifestMode: nextManifestMode,
          };
        })
      );
    },
    []
  );

  const enrichReverseSlots = useCallback(
    async (rawSlots: ReverseSlotMapping[]): Promise<ReverseSlotMapping[]> => {
      return Promise.all(
        rawSlots.map(async (slot) => {
          const vc = getReverseVersionContent(slot);
          const [dataDigest, headerDigest] = await Promise.all([
            vc?.dataFile0 ? inspectFileDigest(vc.dataFile0.file) : Promise.resolve(undefined),
            vc?.headerFile1 ? inspectFileDigest(vc.headerFile1.file) : Promise.resolve(undefined),
          ]);

          const manifestAnalysis = await analyzeManifest({
            slotName: slot.baseName,
            targetFolderName: slot.sourceFolderName,
            version: slot.selectedVersion || 'v0',
            dataFile: vc?.dataFile0 ?? null,
            headerFile: vc?.headerFile1 ?? null,
            dataDigest,
            headerDigest,
            refVersion: vc,
          });

          return {
            ...slot,
            dataDigest,
            headerDigest,
            manifestAnalysis,
          };
        })
      );
    },
    []
  );

  // === Forward Mode Handlers (unchanged behavior) ===
  const handleReferenceFilesAdded = useCallback(
    async (files: IngestedFile[], mode: 'replace' | 'append') => {
      setProcessError(null);
      setIsProcessing(true);
      setExportStatus({ state: 'idle' });
      try {
        const nextRefFiles = mode === 'append' ? mergeFilesByPath(refFiles, files) : files;
        setRefFiles(nextRefFiles);
        const parsedRef = parseReferenceFolder(nextRefFiles);
        setRefSlots(parsedRef.slots);
        setRefRootFolder(parsedRef.rootFolderName);

        if (parsedRef.rootFolderName) {
          setExportOptions((prev) => ({
            ...prev,
            rootFolderName: parsedRef.rootFolderName ?? prev.rootFolderName,
            includeRootFolder: prev.includeRootFolder || Boolean(parsedRef.rootFolderName),
          }));
        }

        if (slots.length > 0) {
          const rematched = slots.map((slot) => {
            const matched = matchReferenceSlot(slot.baseName, parsedRef.slots);
            if (!matched) {
              return {
                ...slot,
                matchedReferenceKey: null,
                manifestMode: 'generate' as ManifestMode,
              };
            }
            return {
              ...slot,
              matchedReferenceKey: matched.folderName,
              targetFolderName: matched.folderName,
              targetVersion: matched.selectedVersion,
              manifestMode: matched.versionContents[matched.selectedVersion]?.manifestFile
                ? ('preserve' as ManifestMode)
                : ('generate' as ManifestMode),
            };
          });
          const enriched = await enrichSlots(rematched, parsedRef.slots);
          setSlots(enriched);
        }
      } catch (err) {
        setProcessError(err instanceof Error ? err.message : 'Unable to parse reference folder.');
      } finally {
        setIsProcessing(false);
      }
    },
    [refFiles, slots, enrichSlots]
  );

  const handleSourceFilesAdded = useCallback(
    async (files: IngestedFile[], mode: 'replace' | 'append') => {
      setProcessError(null);
      setIsProcessing(true);
      setExportStatus({ state: 'idle' });
      try {
        const nextSourceFiles = mode === 'append' ? mergeFilesByPath(sourceFiles, files) : files;
        setSourceFiles(nextSourceFiles);
        const { slots: parsedSlots, rootMetadata: meta } = await parseSaveGarageFiles(
          nextSourceFiles,
          refSlots
        );
        const enriched = await enrichSlots(parsedSlots, refSlots);
        setSlots(enriched);
        setRootMetadata(meta);
        setSelectedSlotId((prev) =>
          prev && enriched.some((s) => s.id === prev) ? prev : enriched[0]?.id ?? null
        );
      } catch (err) {
        setProcessError(err instanceof Error ? err.message : 'Unable to parse Save Garage files.');
      } finally {
        setIsProcessing(false);
      }
    },
    [sourceFiles, refSlots, enrichSlots]
  );

  const handleClearSource = useCallback(() => {
    setSourceFiles([]);
    setSlots([]);
    setRootMetadata([]);
    setSelectedSlotId(null);
    setExportStatus({ state: 'idle' });
    setProcessError(null);
  }, []);

  const handleClearReference = useCallback(async () => {
    setRefFiles([]);
    setRefSlots({});
    setRefRootFolder(null);
    setExportOptions((prev) => ({
      ...prev,
      includeRootFolder: false,
      rootFolderName: '',
    }));
    setExportStatus({ state: 'idle' });
    if (slots.length > 0) {
      setIsProcessing(true);
      try {
        const detached = slots.map((s) => ({
          ...s,
          matchedReferenceKey: null,
          manifestMode: 'generate' as ManifestMode,
        }));
        const enriched = await enrichSlots(detached, {});
        setSlots(enriched);
      } finally {
        setIsProcessing(false);
      }
    }
  }, [slots, enrichSlots]);

  // === Reverse Mode Handlers ===
  const handlePortFilesAdded = useCallback(
    async (files: IngestedFile[], mode: 'replace' | 'append') => {
      setProcessError(null);
      setIsProcessing(true);
      setExportStatus({ state: 'idle' });
      try {
        const nextFiles = mode === 'append' ? mergeFilesByPath(portFiles, files) : files;
        setPortFiles(nextFiles);
        const parsed = parsePortSourceFiles(nextFiles, refGarageSlots);
        const enriched = await enrichReverseSlots(parsed.slots);
        setReverseSlots(enriched);
        setPortRootFolder(parsed.rootFolderName);
        setSelectedReverseSlotId((prev) =>
          prev && enriched.some((s) => s.id === prev) ? prev : enriched[0]?.id ?? null
        );
      } catch (err) {
        setProcessError(err instanceof Error ? err.message : 'Unable to parse port save folder.');
      } finally {
        setIsProcessing(false);
      }
    },
    [portFiles, refGarageSlots, enrichReverseSlots]
  );

  const handleRefGarageFilesAdded = useCallback(
    async (files: IngestedFile[], mode: 'replace' | 'append') => {
      setProcessError(null);
      setIsProcessing(true);
      setExportStatus({ state: 'idle' });
      try {
        const nextRefFiles = mode === 'append' ? mergeFilesByPath(refGarageFiles, files) : files;
        setRefGarageFiles(nextRefFiles);
        const parsedRef = parseReferenceGarageFolder(nextRefFiles);
        setRefGarageSlots(parsedRef.slots);
        setRefGarageRootName(parsedRef.rootName);

        if (portFiles.length > 0) {
          const parsedPort = parsePortSourceFiles(portFiles, parsedRef.slots);
          const enriched = await enrichReverseSlots(parsedPort.slots);
          setReverseSlots(enriched);
        }
      } catch (err) {
        setProcessError(
          err instanceof Error ? err.message : 'Unable to parse reference Save Garage folder.'
        );
      } finally {
        setIsProcessing(false);
      }
    },
    [refGarageFiles, portFiles, enrichReverseSlots]
  );

  const handleClearPort = useCallback(() => {
    setPortFiles([]);
    setPortRootFolder(null);
    setReverseSlots([]);
    setSelectedReverseSlotId(null);
    setExportStatus({ state: 'idle' });
    setProcessError(null);
  }, []);

  const handleClearRefGarage = useCallback(async () => {
    setRefGarageFiles([]);
    setRefGarageSlots({});
    setRefGarageRootName(null);
    setExportStatus({ state: 'idle' });
    if (portFiles.length > 0) {
      setIsProcessing(true);
      try {
        const parsedPort = parsePortSourceFiles(portFiles, {});
        const enriched = await enrichReverseSlots(parsedPort.slots);
        setReverseSlots(enriched);
      } finally {
        setIsProcessing(false);
      }
    }
  }, [portFiles, enrichReverseSlots]);

  const handleResetActiveMode = useCallback(() => {
    if (direction === 'garage-to-port') {
      setSourceFiles([]);
      setRefFiles([]);
      setRefSlots({});
      setRefRootFolder(null);
      setSlots([]);
      setRootMetadata([]);
      setSelectedSlotId(null);
      setExportOptions(DEFAULT_EXPORT_OPTIONS);
    } else {
      setPortFiles([]);
      setPortRootFolder(null);
      setRefGarageFiles([]);
      setRefGarageSlots({});
      setRefGarageRootName(null);
      setReverseSlots([]);
      setSelectedReverseSlotId(null);
      setReverseExportOptions(DEFAULT_REVERSE_EXPORT_OPTIONS);
    }
    setExportStatus({ state: 'idle' });
    setProcessError(null);
    setShowAllIssues(false);
    setActiveTab('mapping');
  }, [direction]);

  const handleDirectionChange = useCallback((next: ConversionDirection) => {
    setDirection(next);
    setExportStatus({ state: 'idle' });
    setProcessError(null);
    setShowAllIssues(false);
  }, []);

  // === Forward slot updaters ===
  const updateSlotAndReanalyze = useCallback(
    async (slotId: string, updater: (slot: SaveSlotMapping) => SaveSlotMapping) => {
      const target = slots.find((s) => s.id === slotId);
      if (!target) return;
      const updated = updater(target);
      setSlots((prev) => prev.map((s) => (s.id === slotId ? updated : s)));

      const [reanalyzed] = await enrichSlots([updated], refSlots);
      if (reanalyzed) {
        setSlots((prev) => prev.map((s) => (s.id === slotId ? reanalyzed : s)));
      }
    },
    [slots, refSlots, enrichSlots]
  );

  const handleToggleInclude = useCallback((slotId: string) => {
    setExportStatus({ state: 'idle' });
    setSlots((prev) =>
      prev.map((s) => (s.id === slotId ? { ...s, included: !s.included } : s))
    );
  }, []);

  const handleToggleAllIncluded = useCallback((includeAll: boolean) => {
    setExportStatus({ state: 'idle' });
    setSlots((prev) => prev.map((s) => ({ ...s, included: includeAll })));
  }, []);

  const handleUpdateTargetFolder = useCallback((slotId: string, value: string) => {
    setExportStatus({ state: 'idle' });
    setSlots((prev) =>
      prev.map((s) => (s.id === slotId ? { ...s, targetFolderName: value } : s))
    );
  }, []);

  const handleUpdateTargetVersion = useCallback(
    (slotId: string, value: string) => {
      setExportStatus({ state: 'idle' });
      void updateSlotAndReanalyze(slotId, (s) => ({ ...s, targetVersion: value }));
    },
    [updateSlotAndReanalyze]
  );

  const handleUpdateDataFile = useCallback(
    (slotId: string, candidateId: string | null) => {
      setExportStatus({ state: 'idle' });
      void updateSlotAndReanalyze(slotId, (s) => ({ ...s, dataFileId: candidateId }));
    },
    [updateSlotAndReanalyze]
  );

  const handleUpdateHeaderFile = useCallback(
    (slotId: string, candidateId: string | null) => {
      setExportStatus({ state: 'idle' });
      void updateSlotAndReanalyze(slotId, (s) => ({ ...s, headerFileId: candidateId }));
    },
    [updateSlotAndReanalyze]
  );

  const handleUpdateManifestMode = useCallback((slotId: string, mode: ManifestMode) => {
    setExportStatus({ state: 'idle' });
    setSlots((prev) =>
      prev.map((s) => (s.id === slotId ? { ...s, manifestMode: mode } : s))
    );
  }, []);

  const handleSelectReferenceMatch = useCallback(
    (slotId: string, refKey: string | null) => {
      setExportStatus({ state: 'idle' });
      void updateSlotAndReanalyze(slotId, (s) => {
        if (!refKey || !refSlots[refKey]) {
          return {
            ...s,
            matchedReferenceKey: null,
            manifestMode: 'generate',
          };
        }
        const matched = refSlots[refKey];
        return {
          ...s,
          matchedReferenceKey: refKey,
          targetFolderName: matched.folderName,
          targetVersion: matched.selectedVersion,
          manifestMode: matched.versionContents[matched.selectedVersion]?.manifestFile
            ? 'preserve'
            : 'generate',
        };
      });
    },
    [refSlots, updateSlotAndReanalyze]
  );

  const handleInspectSlot = useCallback((slotId: string) => {
    setSelectedSlotId(slotId);
    setActiveTab('inspector');
  }, []);

  // === Reverse slot updaters ===
  const updateReverseSlotAndReanalyze = useCallback(
    async (slotId: string, updater: (slot: ReverseSlotMapping) => ReverseSlotMapping) => {
      const target = reverseSlots.find((s) => s.id === slotId);
      if (!target) return;
      const updated = updater(target);
      setReverseSlots((prev) => prev.map((s) => (s.id === slotId ? updated : s)));
      const [reanalyzed] = await enrichReverseSlots([updated]);
      if (reanalyzed) {
        setReverseSlots((prev) => prev.map((s) => (s.id === slotId ? reanalyzed : s)));
      }
    },
    [reverseSlots, enrichReverseSlots]
  );

  const handleReverseToggleInclude = useCallback((slotId: string) => {
    setExportStatus({ state: 'idle' });
    setReverseSlots((prev) =>
      prev.map((s) => (s.id === slotId ? { ...s, included: !s.included } : s))
    );
  }, []);

  const handleReverseToggleAllIncluded = useCallback((includeAll: boolean) => {
    setExportStatus({ state: 'idle' });
    setReverseSlots((prev) => prev.map((s) => ({ ...s, included: includeAll })));
  }, []);

  const handleReverseUpdateVersion = useCallback(
    (slotId: string, version: string) => {
      setExportStatus({ state: 'idle' });
      void updateReverseSlotAndReanalyze(slotId, (s) => ({ ...s, selectedVersion: version }));
    },
    [updateReverseSlotAndReanalyze]
  );

  const handleReverseUpdateTargetFolder = useCallback((slotId: string, folderName: string) => {
    setExportStatus({ state: 'idle' });
    setReverseSlots((prev) =>
      prev.map((s) => (s.id === slotId ? { ...s, targetFolderName: folderName } : s))
    );
  }, []);

  const handleReverseSelectRefGarage = useCallback(
    (slotId: string, refKey: string | null) => {
      setExportStatus({ state: 'idle' });
      setReverseSlots((prev) =>
        prev.map((s) => {
          if (s.id !== slotId) return s;
          if (!refKey || !refGarageSlots[refKey]) {
            const canonicalMap: Record<string, string> = {
              player: '0000',
              sarc0000: '0001',
              sarc0015: '0002',
              settingsprofilesettings: '0003',
            };
            const canonical = canonicalMap[s.baseName.trim().toLowerCase()];
            const targetFolderName = canonical ? `${canonical}-${s.baseName}` : s.baseName;
            return {
              ...s,
              matchedGarageRefKey: null,
              targetFolderName,
              targetDataFileName: '0000-Save Game Data',
              targetHeaderFileName: '0001-Save Game Header',
            };
          }
          const matched = refGarageSlots[refKey];
          return {
            ...s,
            matchedGarageRefKey: refKey,
            targetFolderName: matched.folderName,
            targetDataFileName: matched.dataFileName || '0000-Save Game Data',
            targetHeaderFileName: matched.headerFileName || '0001-Save Game Header',
          };
        })
      );
    },
    [refGarageSlots]
  );

  const handleReverseInspectSlot = useCallback((slotId: string) => {
    setSelectedReverseSlotId(slotId);
    setActiveTab('inspector');
  }, []);

  // === Derived values ===
  const validationIssues = useMemo(
    () => buildValidationIssues(slots, refSlots),
    [slots, refSlots]
  );
  const reverseValidationIssues = useMemo(
    () => buildReverseValidationIssues(reverseSlots),
    [reverseSlots]
  );

  const outputTree = useMemo(
    () => buildOutputTree(slots, refSlots, exportOptions),
    [slots, refSlots, exportOptions]
  );
  const reverseOutputTree = useMemo(
    () => buildReverseOutputTree(reverseSlots, reverseExportOptions),
    [reverseSlots, reverseExportOptions]
  );

  const includedSlots = useMemo(() => slots.filter((s) => s.included), [slots]);
  const includedReverseSlots = useMemo(
    () => reverseSlots.filter((s) => s.included),
    [reverseSlots]
  );

  const isReverse = direction === 'port-to-garage';
  const activeIssues = isReverse ? reverseValidationIssues : validationIssues;
  const activeIncludedCount = isReverse ? includedReverseSlots.length : includedSlots.length;
  const activeTotalSlotCount = isReverse ? reverseSlots.length : slots.length;

  const errorCount = useMemo(
    () => activeIssues.filter((i) => i.severity === 'error').length,
    [activeIssues]
  );
  const warningCount = useMemo(
    () => activeIssues.filter((i) => i.severity === 'warning').length,
    [activeIssues]
  );

  const sourceTotalBytes = useMemo(
    () => sourceFiles.reduce((acc, f) => acc + f.size, 0),
    [sourceFiles]
  );
  const refTotalBytes = useMemo(
    () => refFiles.reduce((acc, f) => acc + f.size, 0),
    [refFiles]
  );
  const portTotalBytes = useMemo(
    () => portFiles.reduce((acc, f) => acc + f.size, 0),
    [portFiles]
  );
  const refGarageTotalBytes = useMemo(
    () => refGarageFiles.reduce((acc, f) => acc + f.size, 0),
    [refGarageFiles]
  );

  const hasAnyFilesInActiveMode = isReverse
    ? portFiles.length > 0 || refGarageFiles.length > 0
    : sourceFiles.length > 0 || refFiles.length > 0;

  const canExport = activeIncludedCount > 0 && exportStatus.state !== 'working';
  const canUseDirectWrite = supportsDirectoryPicker();

  // === Export handlers dispatching cleanly by direction ===
  const maybeSaveDesktopBackup = useCallback(async (label: string, blob: Blob) => {
    const desktop = window.saveBridgeDesktop;
    if (!desktop) return null;
    try {
      const cfg = await desktop.getConfig();
      if (!cfg.auto_backup) return null;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const saved = await desktop.saveBackupZip(label, bytes);
      return saved.fileName;
    } catch {
      return null;
    }
  }, []);

  const handleExportZip = useCallback(async () => {
    if (activeIncludedCount === 0) return;
    setExportStatus({ state: 'working', message: 'Preparing archive...', progress: 5 });
    try {
      if (isReverse) {
        const result = await exportReverseAsZip(
          reverseSlots,
          reverseExportOptions,
          (message, progress) => {
            setExportStatus({ state: 'working', message, progress });
          }
        );
        const backupName = await maybeSaveDesktopBackup('savegarage', result.blob);
        setExportStatus({
          state: 'success',
          method: 'zip',
          summary: `Exported ${result.fileCount} files (${formatBytes(result.totalBytes)}) into ${result.targetName}. Extract the ZIP to access your Save Garage slot folders.${backupName ? ` Backup saved to %LOCALAPPDATA%\\SaveBridgeVI\\backups\\${backupName}.` : ''}`,
          fileCount: result.fileCount,
          totalBytes: result.totalBytes,
          targetName: result.targetName,
        });
      } else {
        const result = await exportAsZip(slots, refSlots, exportOptions, (message, progress) => {
          setExportStatus({ state: 'working', message, progress });
        });
        const backupName = await maybeSaveDesktopBackup('port', result.blob);
        setExportStatus({
          state: 'success',
          method: 'zip',
          summary: `Exported ${result.fileCount} files (${formatBytes(result.totalBytes)}) into ${result.targetName}. Extract the ZIP before copying the Name~hash folders into your save directory.${backupName ? ` Backup saved to %LOCALAPPDATA%\\SaveBridgeVI\\backups\\${backupName}.` : ''}`,
          fileCount: result.fileCount,
          totalBytes: result.totalBytes,
          targetName: result.targetName,
        });
      }
    } catch (err) {
      setExportStatus({
        state: 'error',
        method: 'zip',
        message: err instanceof Error ? err.message : 'Failed to build ZIP archive.',
      });
    }
  }, [
    activeIncludedCount,
    isReverse,
    reverseSlots,
    reverseExportOptions,
    slots,
    refSlots,
    exportOptions,
    maybeSaveDesktopBackup,
  ]);

  const handleWriteDirect = useCallback(async () => {
    if (activeIncludedCount === 0) return;
    setExportStatus({ state: 'working', message: 'Waiting for folder permission...', progress: 5 });
    try {
      if (isReverse) {
        const result = await writeReverseDirectlyToFolder(
          reverseSlots,
          reverseExportOptions,
          (message, progress) => {
            setExportStatus({ state: 'working', message, progress });
          }
        );
        setExportStatus({
          state: 'success',
          method: 'directory',
          summary: `Wrote ${result.fileCount} Save Garage files (${formatBytes(result.totalBytes)}) directly into "${result.targetName}".`,
          fileCount: result.fileCount,
          totalBytes: result.totalBytes,
          targetName: result.targetName,
        });
      } else {
        const result = await writeDirectlyToFolder(
          slots,
          refSlots,
          exportOptions,
          (message, progress) => {
            setExportStatus({ state: 'working', message, progress });
          }
        );
        setExportStatus({
          state: 'success',
          method: 'directory',
          summary: `Wrote ${result.fileCount} files (${formatBytes(result.totalBytes)}) directly into "${result.targetName}".`,
          fileCount: result.fileCount,
          totalBytes: result.totalBytes,
          targetName: result.targetName,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Direct folder write failed.';
      if (msg.startsWith('CANCELLED:')) {
        setExportStatus({ state: 'idle' });
        return;
      }
      const clean = msg.replace(/^(UNSUPPORTED|IFRAME_BLOCKED|PICKER_ERROR):\s*/, '');
      setExportStatus({
        state: 'error',
        method: 'directory',
        message: clean,
        suggestZipFallback: true,
      });
    }
  }, [
    activeIncludedCount,
    isReverse,
    reverseSlots,
    reverseExportOptions,
    slots,
    refSlots,
    exportOptions,
  ]);

  // Keep selected slot IDs valid
  useEffect(() => {
    if (slots.length === 0 && selectedSlotId !== null) {
      setSelectedSlotId(null);
    } else if (slots.length > 0 && (!selectedSlotId || !slots.some((s) => s.id === selectedSlotId))) {
      setSelectedSlotId(slots[0].id);
    }
  }, [slots, selectedSlotId]);

  useEffect(() => {
    if (reverseSlots.length === 0 && selectedReverseSlotId !== null) {
      setSelectedReverseSlotId(null);
    } else if (
      reverseSlots.length > 0 &&
      (!selectedReverseSlotId || !reverseSlots.some((s) => s.id === selectedReverseSlotId))
    ) {
      setSelectedReverseSlotId(reverseSlots[0].id);
    }
  }, [reverseSlots, selectedReverseSlotId]);

  const visibleIssues = showAllIssues ? activeIssues : activeIssues.slice(0, 4);
  const currentStep =
    exportStatus.state === 'success'
      ? 4
      : activeTotalSlotCount === 0
      ? 1
      : activeTab === 'inspector'
      ? 3
      : activeTab === 'tree'
      ? 4
      : 2;

  return (
    <div className="min-h-screen bg-[#0b0d11] text-[#e6edf3] flex flex-col">
      <Header
        activeTab={activeTab}
        onTabChange={setActiveTab}
        canExport={canExport}
        onExportZip={() => void handleExportZip()}
      />

      <main className="w-full max-w-none flex-1 px-6 lg:px-10 py-7 space-y-6">
        {/* Compact Workspace Heading, Mode Toggle & Toolbar */}
        <section className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1c232f] pb-5">
          <div className="space-y-3">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#f0f4f8] sm:text-[28px]">
                Xbox Cloud Save Converter
              </h1>
              <p className="mt-1.5 max-w-3xl text-sm text-[#8b96a7]">
                {isReverse ? (
                  <>
                    Convert port save containers (<span className="font-mono text-[#c6d0dd]">Name~hash/v#</span>) back into Save Garage{' '}
                    <span className="font-mono text-[#c6d0dd]">editable/000X-Name</span> folders with{' '}
                    <span className="font-mono text-[#c6d0dd]">0000-Save Game Data</span> and{' '}
                    <span className="font-mono text-[#c6d0dd]">0001-Save Game Header</span>.
                  </>
                ) : (
                  <>
                    Convert unpacked Save Garage slot folders into compatible{' '}
                    <span className="font-mono text-[#c6d0dd]">Name~hash/v#</span> port containers with zero extensions on{' '}
                    <span className="font-mono text-[#c6d0dd]">0</span> and{' '}
                    <span className="font-mono text-[#c6d0dd]">1</span>.
                  </>
                )}
              </p>
            </div>

            {/* Two-Way Conversion Mode Toggle */}
            <div className="flex flex-wrap items-center gap-4">
              <div
                role="group"
                aria-label="Conversion direction"
                className="inline-flex items-center gap-1 rounded-md border border-[#232a36] bg-[#12161d] p-1"
              >
                <button
                  type="button"
                  aria-pressed={!isReverse}
                  onClick={() => handleDirectionChange('garage-to-port')}
                  className={`inline-flex items-center gap-1.5 rounded px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                    !isReverse
                      ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-400/40'
                      : 'border border-transparent text-[#8b96a7] hover:text-[#e6edf3]'
                  }`}
                >
                  Save Garage
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  Port
                </button>
                <button
                  type="button"
                  aria-pressed={isReverse}
                  onClick={() => handleDirectionChange('port-to-garage')}
                  className={`inline-flex items-center gap-1.5 rounded px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                    isReverse
                      ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-400/40'
                      : 'border border-transparent text-[#8b96a7] hover:text-[#e6edf3]'
                  }`}
                >
                  Port
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  Save Garage
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#7c889b]">
                {[
                  { num: 1, label: 'Load sources' },
                  { num: 2, label: 'Review mapping' },
                  { num: 3, label: isReverse ? 'Inspect port files' : 'Inspect manifest' },
                  { num: 4, label: 'Export folder' },
                ].map((step, idx) => (
                  <span key={step.num} className="inline-flex items-center gap-2.5">
                    {idx > 0 && <span aria-hidden="true" className="text-[#3f4b5f]">/</span>}
                    <span
                      className={
                        currentStep === step.num
                          ? 'text-emerald-300 font-medium'
                          : currentStep > step.num
                          ? 'text-[#b7c2d0]'
                          : 'text-[#6f7b8e]'
                      }
                    >
                      {step.num}. {step.label}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setUpdatesModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2a3342] bg-[#12161d] px-3.5 py-2 text-xs font-medium text-[#b7c2d0] transition-colors hover:border-[#3e4b60] hover:text-[#f0f4f8] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Check for Updates
            </button>
            {hasAnyFilesInActiveMode && (
              <button
                type="button"
                onClick={handleResetActiveMode}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#2a3342] bg-[#12161d] px-3.5 py-2 text-xs font-medium text-[#b7c2d0] transition-colors hover:border-[#3e4b60] hover:text-[#f0f4f8] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reset / New Conversion
              </button>
            )}
            {activeTab !== 'tree' && activeTotalSlotCount > 0 && canUseDirectWrite && (
              <button
                type="button"
                disabled={!canExport}
                onClick={() => void handleWriteDirect()}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#2f3848] bg-[#181d26] px-3.5 py-2 text-xs font-medium text-[#e6edf3] transition-colors hover:border-[#435066] hover:bg-[#1f2633] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FolderOutput className="h-3.5 w-3.5 text-[#9fb0c7]" aria-hidden="true" />
                Write to Folder
              </button>
            )}
          </div>
        </section>

        {/* Export / Processing Feedback Banner */}
        {processError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-md border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
          >
            <XCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" aria-hidden="true" />
            <span>{processError}</span>
          </div>
        )}

        {exportStatus.state === 'working' && (
          <div className="rounded-md border border-[#2a3342] bg-[#12161d] px-4 py-3 space-y-2">
            <div className="flex items-center justify-between text-xs text-[#e6edf3]">
              <span>{exportStatus.message}</span>
              <span className="font-mono tabular-nums text-emerald-300">
                {exportStatus.progress}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1e2531]">
              <div
                className="h-full bg-emerald-400 transition-transform duration-150 origin-left"
                style={{ transform: `scaleX(${Math.max(0.03, exportStatus.progress / 100)})` }}
              />
            </div>
          </div>
        )}

        {exportStatus.state === 'success' && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100"
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" aria-hidden="true" />
              <span>{exportStatus.summary}</span>
            </div>
            <button
              type="button"
              onClick={() => setExportStatus({ state: 'idle' })}
              className="text-xs font-medium text-emerald-200 hover:text-white underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {exportStatus.state === 'error' && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm text-amber-100"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
              <span>{exportStatus.message}</span>
            </div>
            {exportStatus.suggestZipFallback && (
              <button
                type="button"
                onClick={() => void handleExportZip()}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-[#041f15] hover:bg-emerald-400 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Download .ZIP instead
              </button>
            )}
          </div>
        )}

        {/* Active View Content */}
        {activeTab === 'mapping' && !isReverse && (
          <div className="space-y-6">
            <DropZones
              sourceFilesCount={sourceFiles.length}
              sourceTotalBytes={sourceTotalBytes}
              sourceSlotCount={slots.length}
              sourceMetaCount={rootMetadata.length}
              refFilesCount={refFiles.length}
              refSlotCount={Object.keys(refSlots).length}
              refRootFolder={refRootFolder}
              refTotalBytes={refTotalBytes}
              onSourceFilesAdded={(files, mode) => void handleSourceFilesAdded(files, mode)}
              onReferenceFilesAdded={(files, mode) => void handleReferenceFilesAdded(files, mode)}
              onClearSource={handleClearSource}
              onClearReference={() => void handleClearReference()}
              isProcessing={isProcessing}
            />

            {/* Validation Strip */}
            {slots.length > 0 && (
              <section className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <span className="font-display font-semibold text-[#e6edf3]">
                      03. Slot Mapping &amp; Validation
                    </span>
                    <span aria-hidden="true" className="text-[#4a5568]">·</span>
                    <span className="font-mono tabular-nums text-[#b7c2d0]">
                      {includedSlots.length}/{slots.length} included
                    </span>
                    {errorCount > 0 && (
                      <>
                        <span aria-hidden="true" className="text-[#4a5568]">·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-rose-300">
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          {errorCount} error{errorCount === 1 ? '' : 's'}
                        </span>
                      </>
                    )}
                    {warningCount > 0 && (
                      <>
                        <span aria-hidden="true" className="text-[#4a5568]">·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-amber-200">
                          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                          {warningCount} warning{warningCount === 1 ? '' : 's'}
                        </span>
                      </>
                    )}
                    {errorCount === 0 && warningCount === 0 && includedSlots.length > 0 && (
                      <>
                        <span aria-hidden="true" className="text-[#4a5568]">·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Ready to export
                        </span>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveTab('tree')}
                    className="text-xs font-medium text-emerald-300 hover:text-emerald-200 underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Preview output folder tree
                  </button>
                </div>

                {activeIssues.length > 0 && (
                  <div className="rounded-md border border-[#232a36] bg-[#10141b] divide-y divide-[#1c232f]">
                    {visibleIssues.map((issue) => (
                      <div
                        key={issue.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          {issue.severity === 'error' ? (
                            <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400 mt-0.5" aria-hidden="true" />
                          ) : issue.severity === 'warning' ? (
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
                          ) : (
                            <Info className="h-3.5 w-3.5 shrink-0 text-[#8b96a7] mt-0.5" aria-hidden="true" />
                          )}
                          <span
                            className={
                              issue.severity === 'error'
                                ? 'text-rose-200'
                                : issue.severity === 'warning'
                                ? 'text-amber-100'
                                : 'text-[#b7c2d0]'
                            }
                          >
                            {issue.message}
                          </span>
                        </div>
                        {issue.slotId && (
                          <button
                            type="button"
                            onClick={() => handleInspectSlot(issue.slotId!)}
                            className="text-[11px] font-medium text-[#9fb0c7] hover:text-emerald-300 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Inspect
                          </button>
                        )}
                      </div>
                    ))}
                    {activeIssues.length > 4 && (
                      <div className="px-4 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => setShowAllIssues((v) => !v)}
                          className="text-xs text-[#9fb0c7] hover:text-[#f0f4f8] cursor-pointer"
                        >
                          {showAllIssues
                            ? 'Show fewer checks'
                            : `Show all ${activeIssues.length} checks`}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            <SlotMappingTable
              slots={slots}
              refSlots={refSlots}
              issues={validationIssues}
              onToggleInclude={handleToggleInclude}
              onToggleAllIncluded={handleToggleAllIncluded}
              onUpdateTargetFolder={handleUpdateTargetFolder}
              onUpdateTargetVersion={handleUpdateTargetVersion}
              onUpdateDataFile={handleUpdateDataFile}
              onUpdateHeaderFile={handleUpdateHeaderFile}
              onUpdateManifestMode={handleUpdateManifestMode}
              onSelectReferenceMatch={handleSelectReferenceMatch}
              onInspectSlot={handleInspectSlot}
            />
          </div>
        )}

        {activeTab === 'mapping' && isReverse && (
          <div className="space-y-6">
            <ReverseDropZones
              portFilesCount={portFiles.length}
              portTotalBytes={portTotalBytes}
              portSlotCount={reverseSlots.length}
              portRootFolder={portRootFolder}
              refGarageFilesCount={refGarageFiles.length}
              refGarageSlotCount={Object.keys(refGarageSlots).length}
              refGarageRootName={refGarageRootName}
              refGarageTotalBytes={refGarageTotalBytes}
              onPortFilesAdded={(files, mode) => void handlePortFilesAdded(files, mode)}
              onRefGarageFilesAdded={(files, mode) => void handleRefGarageFilesAdded(files, mode)}
              onClearPort={handleClearPort}
              onClearRefGarage={() => void handleClearRefGarage()}
              isProcessing={isProcessing}
            />

            {reverseSlots.length > 0 && (
              <section className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <span className="font-display font-semibold text-[#e6edf3]">
                      03. Reverse Slot Mapping &amp; Validation
                    </span>
                    <span aria-hidden="true" className="text-[#4a5568]">·</span>
                    <span className="font-mono tabular-nums text-[#b7c2d0]">
                      {includedReverseSlots.length}/{reverseSlots.length} included
                    </span>
                    {errorCount > 0 && (
                      <>
                        <span aria-hidden="true" className="text-[#4a5568]">·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-rose-300">
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          {errorCount} error{errorCount === 1 ? '' : 's'}
                        </span>
                      </>
                    )}
                    {warningCount > 0 && (
                      <>
                        <span aria-hidden="true" className="text-[#4a5568]">·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-amber-200">
                          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                          {warningCount} warning{warningCount === 1 ? '' : 's'}
                        </span>
                      </>
                    )}
                    {errorCount === 0 && warningCount === 0 && includedReverseSlots.length > 0 && (
                      <>
                        <span aria-hidden="true" className="text-[#4a5568]">·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Ready to export editable/
                        </span>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveTab('tree')}
                    className="text-xs font-medium text-emerald-300 hover:text-emerald-200 underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Preview editable/ folder tree
                  </button>
                </div>

                {activeIssues.length > 0 && (
                  <div className="rounded-md border border-[#232a36] bg-[#10141b] divide-y divide-[#1c232f]">
                    {visibleIssues.map((issue) => (
                      <div
                        key={issue.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          {issue.severity === 'error' ? (
                            <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400 mt-0.5" aria-hidden="true" />
                          ) : issue.severity === 'warning' ? (
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
                          ) : (
                            <Info className="h-3.5 w-3.5 shrink-0 text-[#8b96a7] mt-0.5" aria-hidden="true" />
                          )}
                          <span
                            className={
                              issue.severity === 'error'
                                ? 'text-rose-200'
                                : issue.severity === 'warning'
                                ? 'text-amber-100'
                                : 'text-[#b7c2d0]'
                            }
                          >
                            {issue.message}
                          </span>
                        </div>
                        {issue.slotId && (
                          <button
                            type="button"
                            onClick={() => handleReverseInspectSlot(issue.slotId!)}
                            className="text-[11px] font-medium text-[#9fb0c7] hover:text-emerald-300 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Inspect
                          </button>
                        )}
                      </div>
                    ))}
                    {activeIssues.length > 4 && (
                      <div className="px-4 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => setShowAllIssues((v) => !v)}
                          className="text-xs text-[#9fb0c7] hover:text-[#f0f4f8] cursor-pointer"
                        >
                          {showAllIssues
                            ? 'Show fewer checks'
                            : `Show all ${activeIssues.length} checks`}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            <ReverseSlotMappingTable
              slots={reverseSlots}
              refGarageSlots={refGarageSlots}
              issues={reverseValidationIssues}
              onToggleInclude={handleReverseToggleInclude}
              onToggleAllIncluded={handleReverseToggleAllIncluded}
              onUpdateVersion={handleReverseUpdateVersion}
              onUpdateTargetFolder={handleReverseUpdateTargetFolder}
              onSelectRefGarageMatch={handleReverseSelectRefGarage}
              onInspectSlot={handleReverseInspectSlot}
            />
          </div>
        )}

        {activeTab === 'tree' && !isReverse && (
          <OutputTreeView
            tree={outputTree}
            options={exportOptions}
            onChangeOptions={(next) =>
              setExportOptions((prev) => ({ ...prev, ...next }))
            }
            includedSlotCount={includedSlots.length}
            errorCount={errorCount}
            onExportZip={() => void handleExportZip()}
            onWriteDirect={() => void handleWriteDirect()}
            isExporting={exportStatus.state === 'working'}
          />
        )}

        {activeTab === 'tree' && isReverse && (
          <ReverseOutputTreeView
            tree={reverseOutputTree}
            options={reverseExportOptions}
            onChangeOptions={(next) =>
              setReverseExportOptions((prev) => ({ ...prev, ...next }))
            }
            includedSlotCount={includedReverseSlots.length}
            errorCount={errorCount}
            onExportZip={() => void handleExportZip()}
            onWriteDirect={() => void handleWriteDirect()}
            isExporting={exportStatus.state === 'working'}
          />
        )}

        {activeTab === 'inspector' && !isReverse && (
          <InspectorPanel
            slots={slots}
            selectedSlotId={selectedSlotId}
            onSelectSlot={setSelectedSlotId}
            refSlots={refSlots}
            rootMetadata={rootMetadata}
            onUpdateManifestMode={handleUpdateManifestMode}
          />
        )}

        {activeTab === 'inspector' && isReverse && (
          <ReverseInspectorPanel
            slots={reverseSlots}
            selectedSlotId={selectedReverseSlotId}
            onSelectSlot={setSelectedReverseSlotId}
          />
        )}

        {activeTab === 'guide' && <GuideView />}
      </main>

      <footer className="border-t border-[#1b222d] py-5">
        <div className="flex w-full max-w-none flex-wrap items-center justify-between gap-4 px-6 lg:px-10 text-xs text-[#6f7b8e]">
          <span>SaveBridge · All file conversion runs locally in your browser</span>
          <button
            type="button"
            onClick={() => setActiveTab('guide')}
            className="text-[#8b96a7] hover:text-[#e6edf3] transition-colors cursor-pointer"
          >
            Format &amp; backup guide
          </button>
        </div>
      </footer>

      <DesktopUpdateModal
        open={updatesModalOpen}
        onClose={() => setUpdatesModalOpen(false)}
      />
    </div>
  );
}
