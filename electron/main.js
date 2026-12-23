import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const APP_NAME = 'Save-Bridge-VI';
const GITHUB_REPO = 'Prongol-US/Save-Bridge-VI';
const RELEASES_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;

const BUILD_META_FILE = path.join(__dirname, 'build-meta.json');

function stripVersionPrefix(raw) {
  return String(raw || '').trim().replace(/^[vV]+/, '').trim();
}

function readBuildMeta() {
  try {
    if (fs.existsSync(BUILD_META_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(BUILD_META_FILE, 'utf-8'));
      const version = stripVersionPrefix(parsed?.version || parsed?.tag || '');
      if (version) {
        return {
          version,
          tag: `v${version}`,
          builtAt: typeof parsed?.builtAt === 'string' ? parsed.builtAt : null,
          source: 'build-meta.json',
        };
      }
    }
  } catch {
    // Fall back to app.getVersion()
  }
  return null;
}

// Single source of truth: read build-meta.json baked at release time, falling back to app.getVersion()
function getRawAppVersion() {
  const meta = readBuildMeta();
  if (meta?.version) return meta.version;
  return stripVersionPrefix(app.getVersion());
}

function getAppVersionTag() {
  const raw = getRawAppVersion();
  return raw ? `v${raw}` : '';
}

function getVersionSource() {
  return readBuildMeta() ? 'build-meta.json' : 'package.json';
}

function getRunningExecutablePath() {
  return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
}

function isPortableExecutable() {
  return Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
}

function isInstalledAppLocation(exePath) {
  if (isPortableExecutable()) return false;
  const norm = String(exePath || '').replace(/\//g, '\\').toLowerCase();
  return norm.includes('\\programs\\savebridge');
}

function extractAssetVersion(name) {
  const m = /(?:^|[-_.\s])v?(\d+\.\d+\.\d+(?:-(?:alpha|beta|rc|pre)\.?[0-9A-Za-z]*)?)(?=$|[-_.\s])/i.exec(
    String(name || '')
  );
  return m ? stripVersionPrefix(m[1]) : null;
}

function compareVersions(aTag, bTag) {
  const a = parseVersion(aTag);
  const b = parseVersion(bTag);
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av > bv ? 1 : -1;
  }
  return 0;
}

function getLastSwapFailure() {
  try {
    if (!fs.existsSync(LOG_FILE)) return { failed: false, message: null };
    const stat = fs.statSync(LOG_FILE);
    const readSize = Math.min(stat.size, 16 * 1024);
    const fd = fs.openSync(LOG_FILE, 'r');
    const buf = Buffer.alloc(readSize);
    fs.readSync(fd, buf, 0, readSize, Math.max(0, stat.size - readSize));
    fs.closeSync(fd);
    const lines = buf.toString('utf-8').split(/\r?\n/).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i];
      if (!line.includes('[updater]')) continue;
      if (/\bERROR\b|failed to copy|verification failed|relaunch failed/i.test(line)) {
        return { failed: true, message: line.replace(/^.*?\[updater\]\s*/, '').trim() };
      }
      if (/Swap OK|Relaunched OK/i.test(line)) {
        return { failed: false, message: null };
      }
    }
  } catch {
    // Ignore log read errors
  }
  return { failed: false, message: null };
}

function reconcileLastInstalledTag() {
  const cfg = loadConfig();
  if (!cfg.lastInstalledTag) return cfg;
  const currentRaw = getRawAppVersion();
  if (currentRaw && !isNewerVersion(cfg.lastInstalledTag, currentRaw)) {
    const next = saveConfig({ lastInstalledTag: null });
    log(
      `Cleared stale lastInstalledTag=${cfg.lastInstalledTag} (running version ${getAppVersionTag()} is up to date)`
    );
    return next;
  }
  return cfg;
}

// All user data, backups, config, logs, and tools live in %LOCALAPPDATA%\SaveBridgeVI
const LOCAL_APPDATA =
  process.env.LOCALAPPDATA ||
  (process.platform === 'win32'
    ? path.join(os.homedir(), 'AppData', 'Local')
    : app.getPath('userData'));

const DATA_DIR = path.join(LOCAL_APPDATA, 'SaveBridgeVI');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
const TOOLS_DIR = path.join(DATA_DIR, 'tools');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const LOG_FILE = path.join(DATA_DIR, 'save_bridge.log');

function ensureDataDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  fs.mkdirSync(TOOLS_DIR, { recursive: true });
}

function log(message) {
  try {
    ensureDataDirs();
    const ts = new Date().toISOString().replace('T', ' ').slice(0, 19);
    fs.appendFileSync(LOG_FILE, `[${ts}] ${message}\n`, 'utf-8');
  } catch {
    // Ignore log write errors so app remains usable
  }
}

function normalizePortProfiles(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : null;
    const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : null;
    const folderPath =
      typeof item.folderPath === 'string' && item.folderPath.trim() ? item.folderPath.trim() : null;
    if (!id || !name || !folderPath || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name,
      folderPath,
      createdAt:
        typeof item.createdAt === 'string' && item.createdAt.trim()
          ? item.createdAt
          : new Date().toISOString(),
      lastUsedAt:
        typeof item.lastUsedAt === 'string' && item.lastUsedAt.trim() ? item.lastUsedAt : null,
    });
  }
  return out;
}

function loadConfig() {
  ensureDataDirs();
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
      const portProfiles = normalizePortProfiles(parsed.portProfiles);
      const rawActive =
        typeof parsed.activePortProfileId === 'string' && parsed.activePortProfileId.trim()
          ? parsed.activePortProfileId.trim()
          : null;
      const activePortProfileId =
        rawActive && portProfiles.some((p) => p.id === rawActive) ? rawActive : null;
      return {
        last_backup: typeof parsed.last_backup === 'string' ? parsed.last_backup : null,
        auto_backup: typeof parsed.auto_backup === 'boolean' ? parsed.auto_backup : true,
        lastInstalledTag:
          typeof parsed.lastInstalledTag === 'string' && parsed.lastInstalledTag.trim()
            ? parsed.lastInstalledTag.trim()
            : null,
        portProfiles,
        activePortProfileId,
      };
    } catch {
      // Fall through to recreate default
    }
  }
  const defaults = {
    last_backup: null,
    auto_backup: true,
    lastInstalledTag: null,
    portProfiles: [],
    activePortProfileId: null,
  };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(defaults, null, 2), 'utf-8');
  return defaults;
}

function saveConfig(patch) {
  const current = loadConfig();
  const nextProfiles =
    patch && 'portProfiles' in patch
      ? normalizePortProfiles(patch.portProfiles)
      : current.portProfiles;
  const candidateActive =
    patch && 'activePortProfileId' in patch
      ? typeof patch.activePortProfileId === 'string' && patch.activePortProfileId.trim()
        ? patch.activePortProfileId.trim()
        : null
      : current.activePortProfileId;
  const nextActive =
    candidateActive && nextProfiles.some((p) => p.id === candidateActive)
      ? candidateActive
      : null;
  const next = {
    last_backup:
      patch && 'last_backup' in patch
        ? typeof patch.last_backup === 'string'
          ? patch.last_backup
          : null
        : current.last_backup,
    auto_backup:
      patch && typeof patch.auto_backup === 'boolean'
        ? patch.auto_backup
        : current.auto_backup,
    lastInstalledTag:
      patch && 'lastInstalledTag' in patch
        ? typeof patch.lastInstalledTag === 'string' && patch.lastInstalledTag.trim()
          ? patch.lastInstalledTag.trim()
          : null
        : current.lastInstalledTag,
    portProfiles: nextProfiles,
    activePortProfileId: nextActive,
  };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2), 'utf-8');
  return next;
}

function sanitizeFileName(name, fallback = 'export') {
  const base = path.basename(String(name || fallback)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return base || fallback;
}

function parseVersion(tag) {
  const clean = stripVersionPrefix(tag).split('-')[0].trim();
  const parts = clean
    .split('.')
    .map((p) => Number.parseInt(p, 10))
    .filter((n) => Number.isFinite(n) && n >= 0);
  return parts.length > 0 ? parts : [0];
}

function isNewerVersion(latestTag, currentTag) {
  const a = parseVersion(latestTag);
  const b = parseVersion(currentTag);
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av > bv;
  }
  return false;
}

function isAllowedGitHubUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host === 'api.github.com' ||
      host.endsWith('.githubusercontent.com')
    );
  } catch {
    return false;
  }
}

function httpsRequestBuffer(url, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    if (!isAllowedGitHubUrl(url)) {
      reject(new Error('Refused non-GitHub HTTPS URL.'));
      return;
    }
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': `${APP_NAME}/${getAppVersionTag() || 'unknown'}`,
          Accept: 'application/vnd.github+json',
        },
        timeout: 15000,
      },
      (res) => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) {
            reject(new Error('Too many redirects while contacting GitHub.'));
            return;
          }
          resolve(httpsRequestBuffer(res.headers.location, redirectsLeft - 1));
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          reject(new Error(`GitHub returned HTTP ${status}.`));
          return;
        }
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Request to GitHub timed out.'));
    });
    req.on('error', reject);
  });
}

function downloadFileWithRedirects(url, destPath, onProgress, redirectsLeft = 6) {
  return new Promise((resolve, reject) => {
    if (!isAllowedGitHubUrl(url)) {
      reject(new Error('Blocked download URL outside GitHub release hosts.'));
      return;
    }
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': `${APP_NAME}/${getAppVersionTag() || 'unknown'}`,
        },
        timeout: 60000,
      },
      (res) => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) {
            reject(new Error('Too many redirects while downloading update.'));
            return;
          }
          resolve(downloadFileWithRedirects(res.headers.location, destPath, onProgress, redirectsLeft - 1));
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          reject(new Error(`Download failed with HTTP ${status}.`));
          return;
        }
        const total = Number.parseInt(String(res.headers['content-length'] || '0'), 10) || 0;
        let downloaded = 0;
        const out = fs.createWriteStream(destPath);
        res.on('data', (chunk) => {
          downloaded += chunk.length;
          if (total > 0) {
            onProgress(Math.min(99, Math.round((downloaded / total) * 100)));
          }
        });
        res.pipe(out);
        out.on('finish', () => {
          out.close(() => {
            onProgress(100);
            resolve(destPath);
          });
        });
        out.on('error', (err) => {
          fs.rmSync(destPath, { force: true });
          reject(err);
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Update download timed out.'));
    });
    req.on('error', reject);
  });
}

function pickBestReleaseAsset(assets, opts = {}) {
  if (!Array.isArray(assets) || assets.length === 0) {
    return { asset: null, assetWarning: 'This GitHub release has no downloadable assets.' };
  }

  const latestRaw = stripVersionPrefix(opts.latestTag || '');
  const currentRaw = stripVersionPrefix(opts.currentTag || '');
  const isInstalled = Boolean(opts.isInstalled);

  const exactMatch = [];
  const unversioned = [];
  const mismatched = [];

  for (const a of assets) {
    const name = String(a?.name || '').trim();
    const lower = name.toLowerCase();
    if (!lower.endsWith('.exe') && !lower.endsWith('.zip')) continue;
    const embeddedVer = extractAssetVersion(name);
    if (embeddedVer) {
      if (latestRaw && compareVersions(embeddedVer, latestRaw) === 0) {
        exactMatch.push(a);
      } else {
        mismatched.push(a);
      }
    } else if (currentRaw && latestRaw && compareVersions(currentRaw, latestRaw) !== 0 && lower.includes(currentRaw.toLowerCase())) {
      mismatched.push(a);
    } else {
      unversioned.push(a);
    }
  }

  const isSetup = (a) => {
    const n = String(a?.name || '').toLowerCase();
    return n.includes('setup') && n.endsWith('.exe');
  };
  const isPortable = (a) => {
    const n = String(a?.name || '').toLowerCase();
    return n.includes('portable') && !n.includes('setup') && n.endsWith('.exe');
  };
  const isNonSetupExe = (a) => {
    const n = String(a?.name || '').toLowerCase();
    return !n.includes('setup') && n.endsWith('.exe');
  };
  const isZip = (a) => String(a?.name || '').toLowerCase().endsWith('.zip');

  const safePool = [...exactMatch, ...unversioned];
  const findBest = (predicate) => exactMatch.find(predicate) || unversioned.find(predicate) || null;

  const chosen = isInstalled
    ? findBest(isSetup) || findBest(isPortable) || findBest(isNonSetupExe) || findBest(isZip)
    : findBest(isPortable) || findBest(isNonSetupExe) || findBest(isZip) || findBest(isSetup);

  if (chosen && safePool.includes(chosen)) {
    return { asset: chosen, assetWarning: null };
  }

  if (mismatched.length > 0) {
    const names = mismatched.map((a) => String(a?.name || '')).filter(Boolean).join(', ');
    return {
      asset: null,
      assetWarning: `Release ${latestRaw ? `v${latestRaw}` : ''} only contains mismatched asset(s): ${names}. Refusing to download an older version.`,
    };
  }

  return {
    asset: null,
    assetWarning: `No compatible Windows executable or archive was found on release ${latestRaw ? `v${latestRaw}` : ''}.`,
  };
}

function listBackups() {
  ensureDataDirs();
  return fs
    .readdirSync(BACKUPS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.zip'))
    .map((entry) => {
      const fullPath = path.join(BACKUPS_DIR, entry.name);
      const stat = fs.statSync(fullPath);
      return {
        name: entry.name,
        size: stat.size,
        createdAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function saveBackupZip(label, rawBytes) {
  ensureDataDirs();
  const safeLabel = sanitizeFileName(label, 'export').replace(/\.zip$/i, '');
  const ts = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace('T', '_')
    .slice(0, 15);
  const fileName = `backup_${safeLabel}_${ts}.zip`;
  const destPath = path.join(BACKUPS_DIR, fileName);
  const buffer = Buffer.from(rawBytes);
  fs.writeFileSync(destPath, buffer);
  const nextConfig = saveConfig({ last_backup: new Date().toISOString() });
  log(`Created backup: ${destPath} (${buffer.length} bytes)`);
  return { fileName, path: destPath, size: buffer.length, config: nextConfig };
}

const IGNORED_SCAN_DIRS = new Set([
  'node_modules',
  '.git',
  '$recycle.bin',
  'system volume information',
  '__macosx',
]);

const SAVE_FILE_EXTENSIONS = new Set([
  '.sav',
  '.save',
  '.zip',
  '.bin',
  '.dat',
  '.bak',
  '.slot',
]);

const CONTAINER_CORE_NAMES = new Set(['0', '1', 'manifest', 'blobs']);

function toPosix(p) {
  return p.split(path.sep).join('/');
}

function parseVersionNum(seg) {
  const m = /^v(\d+)$/i.exec(String(seg || '').trim());
  return m ? Number.parseInt(m[1], 10) : null;
}

function isGuidLike(seg) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(seg || ''));
}

function formatBackupTimestamp() {
  return new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace('T', '_')
    .slice(0, 15);
}

function validateDirectoryPath(rawPath) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    return { ok: false, resolved: '', error: 'Folder path is required.' };
  }
  const resolved = path.resolve(rawPath.trim());
  try {
    const stat = fs.statSync(resolved);
    if (!stat.isDirectory()) {
      return { ok: false, resolved, error: 'Selected path is not a folder.' };
    }
    return { ok: true, resolved, error: null };
  } catch {
    return { ok: false, resolved, error: 'Folder does not exist or cannot be accessed.' };
  }
}

function sanitizeRelativeTargetPath(rootDir, relativePath) {
  if (typeof relativePath !== 'string' || !relativePath.trim() || relativePath.includes('\0')) {
    throw new Error(`Invalid output path: ${String(relativePath)}`);
  }
  const normalized = relativePath.replace(/\\/g, '/').trim();
  if (
    normalized.startsWith('/') ||
    /^[a-zA-Z]:/.test(normalized) ||
    normalized.split('/').some((seg) => seg === '..' || seg === '')
  ) {
    throw new Error(`Refused unsafe output path: ${relativePath}`);
  }
  const baseResolved = path.resolve(rootDir);
  const fullResolved = path.resolve(baseResolved, ...normalized.split('/'));
  if (!fullResolved.startsWith(baseResolved + path.sep)) {
    throw new Error(`Refused path outside target folder: ${relativePath}`);
  }
  return fullResolved;
}

function scanDirectoryRecursive(rootDir, maxDepth = 5, maxFiles = 4000) {
  const files = [];
  let truncated = false;

  function walk(currentDir, depth) {
    if (depth > maxDepth || files.length >= maxFiles) {
      if (files.length >= maxFiles) truncated = true;
      return;
    }
    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (files.length >= maxFiles) {
        truncated = true;
        return;
      }
      if (entry.isSymbolicLink()) continue;
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (IGNORED_SCAN_DIRS.has(entry.name.toLowerCase())) continue;
        walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        try {
          const stat = fs.statSync(fullPath);
          const relativePath = toPosix(path.relative(rootDir, fullPath));
          files.push({
            fullPath,
            relativePath,
            name: entry.name,
            size: stat.size,
            modifiedMs: stat.mtimeMs,
          });
        } catch {
          // Skip unreadable files
        }
      }
    }
  }

  walk(rootDir, 0);
  return { files, truncated };
}

function inspectPortFolder(rawFolderPath) {
  const check = validateDirectoryPath(rawFolderPath);
  if (!check.ok) {
    return {
      exists: false,
      folderPath: check.resolved || String(rawFolderPath || '').trim(),
      foundSaves: [],
      recommendedReference: null,
      containerRootName: null,
      containerSlotCount: 0,
      containerFileCount: 0,
      hasExistingFiles: false,
      error: check.error,
    };
  }

  const rootDir = check.resolved;
  const { files } = scanDirectoryRecursive(rootDir, 5, 4000);
  const containerMap = new Map();
  const containerFilePaths = new Set();

  for (const f of files) {
    const parts = f.relativePath.split('/').filter(Boolean);
    if (parts.length < 2) continue;

    // Locate version directory segment like v12, v3, etc.
    let versionIdx = -1;
    for (let i = parts.length - 2; i >= 1; i--) {
      if (parseVersionNum(parts[i]) !== null) {
        versionIdx = i;
        break;
      }
    }
    if (versionIdx === -1) continue;

    const firstInside = parts[versionIdx + 1].toLowerCase();
    const looksLikeContainerFile =
      CONTAINER_CORE_NAMES.has(firstInside) || parts[versionIdx - 1].includes('~');
    if (!looksLikeContainerFile) continue;

    const versionName = parts[versionIdx];
    const slotFolderName = parts[versionIdx - 1];
    const parentPrefix = versionIdx >= 2 ? parts.slice(0, versionIdx - 1).join('/') : '';
    const slotKey = `${parentPrefix}|${slotFolderName}|${versionName}`;

    containerFilePaths.add(f.relativePath);

    if (!containerMap.has(slotKey)) {
      containerMap.set(slotKey, {
        slotFolderName,
        versionName,
        versionNum: parseVersionNum(versionName) ?? 0,
        parentPrefix,
        relativePath: parts.slice(0, versionIdx + 1).join('/'),
        fullPath: path.join(rootDir, ...parts.slice(0, versionIdx + 1)),
        size: 0,
        modifiedMs: 0,
        fileCount: 0,
        hasCoreFile: false,
      });
    }
    const slot = containerMap.get(slotKey);
    slot.size += f.size;
    slot.fileCount += 1;
    if (f.modifiedMs > slot.modifiedMs) slot.modifiedMs = f.modifiedMs;
    if (firstInside === '0' || firstInside === '1' || firstInside === 'manifest') {
      slot.hasCoreFile = true;
    }
  }

  // Keep highest version per (parentPrefix, slotFolderName)
  const latestBySlot = new Map();
  for (const slot of containerMap.values()) {
    if (!slot.hasCoreFile) continue;
    const dedupeKey = `${slot.parentPrefix}|${slot.slotFolderName}`;
    const prev = latestBySlot.get(dedupeKey);
    if (!prev || slot.versionNum > prev.versionNum) {
      latestBySlot.set(dedupeKey, slot);
    }
  }

  const containerSlots = Array.from(latestBySlot.values()).sort(
    (a, b) => b.modifiedMs - a.modifiedMs
  );

  let containerRootName = null;
  if (containerSlots.length > 0) {
    const uniquePrefixes = Array.from(
      new Set(containerSlots.map((s) => s.parentPrefix).filter(Boolean))
    );
    if (uniquePrefixes.length === 1) {
      containerRootName = uniquePrefixes[0].split('/').pop() || uniquePrefixes[0];
    } else {
      const guidPrefix = uniquePrefixes.find((p) =>
        p.split('/').some((seg) => isGuidLike(seg))
      );
      containerRootName = guidPrefix ? guidPrefix.split('/').pop() || guidPrefix : path.basename(rootDir);
    }
  }

  const foundSaves = [];

  for (const slot of containerSlots) {
    foundSaves.push({
      id: `container:${slot.relativePath}`,
      name: `${slot.slotFolderName}/${slot.versionName}`,
      relativePath: slot.relativePath,
      fullPath: slot.fullPath,
      kind: 'container',
      size: slot.size,
      modifiedAt: new Date(slot.modifiedMs).toISOString(),
      modifiedMs: slot.modifiedMs,
      version: slot.versionName,
      fileCount: slot.fileCount,
      slotCount: containerSlots.length,
    });
  }

  for (const f of files) {
    if (containerFilePaths.has(f.relativePath)) continue;
    const ext = path.extname(f.name).toLowerCase();
    const baseLower = f.name.toLowerCase();
    if (baseLower === 'desktop.ini' || baseLower === 'thumbs.db') continue;
    if (!SAVE_FILE_EXTENSIONS.has(ext)) continue;
    foundSaves.push({
      id: `file:${f.relativePath}`,
      name: f.name,
      relativePath: f.relativePath,
      fullPath: f.fullPath,
      kind: ext === '.zip' ? 'archive' : 'file',
      size: f.size,
      modifiedAt: new Date(f.modifiedMs).toISOString(),
      modifiedMs: f.modifiedMs,
    });
  }

  foundSaves.sort((a, b) => b.modifiedMs - a.modifiedMs);

  const recommendedReference =
    foundSaves.find((s) => s.kind === 'container') || foundSaves[0] || null;

  return {
    exists: true,
    folderPath: rootDir,
    foundSaves,
    recommendedReference,
    containerRootName,
    containerSlotCount: containerSlots.length,
    containerFileCount: containerFilePaths.size,
    hasExistingFiles: files.length > 0,
    error: null,
  };
}

function readPortFolderFiles(rawFolderPath, maxTotalBytes = 200 * 1024 * 1024) {
  const inspection = inspectPortFolder(rawFolderPath);
  if (!inspection.exists) {
    return {
      ok: false,
      mode: 'none',
      rootName: null,
      files: [],
      archiveName: null,
      archiveData: null,
      error: inspection.error || 'Folder does not exist.',
    };
  }

  const rootDir = inspection.folderPath;
  const folderBase = path.basename(rootDir);

  if (inspection.containerSlotCount > 0) {
    const { files } = scanDirectoryRecursive(rootDir, 5, 4000);
    const collected = [];
    let totalBytes = 0;

    for (const f of files) {
      const parts = f.relativePath.split('/').filter(Boolean);
      if (parts.length < 2) continue;
      let versionIdx = -1;
      for (let i = parts.length - 2; i >= 1; i--) {
        if (parseVersionNum(parts[i]) !== null) {
          versionIdx = i;
          break;
        }
      }
      if (versionIdx === -1) continue;
      const firstInside = parts[versionIdx + 1].toLowerCase();
      const looksLikeContainerFile =
        CONTAINER_CORE_NAMES.has(firstInside) || parts[versionIdx - 1].includes('~');
      if (!looksLikeContainerFile) continue;

      if (totalBytes + f.size > maxTotalBytes) {
        return {
          ok: false,
          mode: 'container',
          rootName: inspection.containerRootName,
          files: [],
          archiveName: null,
          archiveData: null,
          error: 'Port folder exceeds the 200 MB auto-load safety limit.',
        };
      }

      const data = fs.readFileSync(f.fullPath);
      totalBytes += data.byteLength;

      // Ensure parseReferenceFolder sees at least `<root>/<slot>/v#/...`
      const relPath =
        versionIdx >= 2 ? f.relativePath : `${folderBase}/${f.relativePath}`;

      collected.push({
        relativePath: relPath,
        name: f.name,
        size: data.byteLength,
        modifiedMs: f.modifiedMs,
        data: new Uint8Array(data),
      });
    }

    return {
      ok: true,
      mode: 'container',
      rootName: inspection.containerRootName || folderBase,
      files: collected,
      archiveName: null,
      archiveData: null,
      error: null,
    };
  }

  if (inspection.recommendedReference?.kind === 'archive') {
    const arch = inspection.recommendedReference;
    if (arch.size > maxTotalBytes) {
      return {
        ok: false,
        mode: 'archive',
        rootName: arch.name,
        files: [],
        archiveName: arch.name,
        archiveData: null,
        error: 'Detected ZIP archive exceeds the 200 MB auto-load safety limit.',
      };
    }
    const buf = fs.readFileSync(arch.fullPath);
    return {
      ok: true,
      mode: 'archive',
      rootName: arch.name,
      files: [],
      archiveName: arch.name,
      archiveData: new Uint8Array(buf),
      error: null,
    };
  }

  return {
    ok: true,
    mode: 'none',
    rootName: null,
    files: [],
    archiveName: null,
    archiveData: null,
    error: null,
  };
}

function copyDirectoryRecursive(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirectoryRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

async function backupExistingFolderContents(folderPath, profileName, providedZipBytes) {
  ensureDataDirs();
  let topEntries;
  try {
    topEntries = fs.readdirSync(folderPath);
  } catch {
    return null;
  }
  if (topEntries.length === 0) return null;

  const safeProfile = sanitizeFileName(profileName, 'port').replace(/\.zip$/i, '');
  const baseName = `backup_before_${safeProfile}_${formatBackupTimestamp()}`;

  if (providedZipBytes && providedZipBytes.byteLength > 0) {
    const fileName = `${baseName}.zip`;
    const destZip = path.join(BACKUPS_DIR, fileName);
    fs.writeFileSync(destZip, Buffer.from(providedZipBytes));
    saveConfig({ last_backup: new Date().toISOString() });
    log(`Pre-port backup saved: ${destZip} (${providedZipBytes.byteLength} bytes)`);
    return { backupName: fileName, backupPath: destZip, kind: 'zip' };
  }

  // Fallback on Windows: archive existing folder contents via PowerShell Compress-Archive
  if (process.platform === 'win32') {
    const fileName = `${baseName}.zip`;
    const destZip = path.join(BACKUPS_DIR, fileName);
    const escapedPaths = topEntries
      .map((name) => `'${path.join(folderPath, name).replace(/'/g, "''")}'`)
      .join(',');
    const escapedDest = destZip.replace(/'/g, "''");
    const zippedOk = await new Promise((resolve) => {
      const ps = spawn(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Compress-Archive -LiteralPath ${escapedPaths} -DestinationPath '${escapedDest}' -Force`,
        ],
        { windowsHide: true }
      );
      ps.on('close', (code) => resolve(code === 0 && fs.existsSync(destZip)));
      ps.on('error', () => resolve(false));
    });
    if (zippedOk) {
      const stat = fs.statSync(destZip);
      saveConfig({ last_backup: new Date().toISOString() });
      log(`Pre-port backup archive saved: ${destZip} (${stat.size} bytes)`);
      return { backupName: fileName, backupPath: destZip, kind: 'zip' };
    }
  }

  // Cross-platform fallback: copy existing folder into a timestamped backup directory
  const destDir = path.join(BACKUPS_DIR, baseName);
  copyDirectoryRecursive(folderPath, destDir);
  saveConfig({ last_backup: new Date().toISOString() });
  log(`Pre-port backup folder saved: ${destDir}`);
  return { backupName: baseName, backupPath: destDir, kind: 'folder' };
}

function findExeRecursive(rootDir) {
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(rootDir, entry.name);
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.exe')) {
      return full;
    }
    if (entry.isDirectory()) {
      const found = findExeRecursive(full);
      if (found) return found;
    }
  }
  return null;
}

function registerIpcHandlers(mainWindow) {
  const sendStatus = (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('sb:update-status', payload);
    }
  };

  ipcMain.handle('sb:get-app-info', () => {
    const meta = readBuildMeta();
    const cfg = reconcileLastInstalledTag();
    const swapStatus = getLastSwapFailure();
    return {
      name: APP_NAME,
      version: getAppVersionTag(),
      rawVersion: getRawAppVersion(),
      versionSource: getVersionSource(),
      builtAt: meta?.builtAt || null,
      executablePath: getRunningExecutablePath(),
      execProcessPath: process.execPath,
      isPortable: isPortableExecutable(),
      lastInstalledTag: cfg.lastInstalledTag || null,
      lastSwapFailed: swapStatus.failed,
      lastSwapError: swapStatus.message,
      dataDir: DATA_DIR,
      backupsDir: BACKUPS_DIR,
      configFile: CONFIG_FILE,
      logFile: LOG_FILE,
      githubRepo: GITHUB_REPO,
      releasesUrl: `https://github.com/${GITHUB_REPO}/releases/latest`,
      isPackaged: app.isPackaged,
    };
  });

  ipcMain.handle('sb:get-config', () => loadConfig());
  ipcMain.handle('sb:update-config', (_event, patch) => saveConfig(patch));

  ipcMain.handle('sb:open-backups-folder', async () => {
    ensureDataDirs();
    const errMsg = await shell.openPath(BACKUPS_DIR);
    return { ok: !errMsg, error: errMsg || null };
  });

  ipcMain.handle('sb:open-data-folder', async () => {
    ensureDataDirs();
    const errMsg = await shell.openPath(DATA_DIR);
    return { ok: !errMsg, error: errMsg || null };
  });

  ipcMain.handle('sb:list-backups', () => listBackups());

  ipcMain.handle('sb:save-backup-zip', (_event, payload) => {
    const label = payload?.label || 'manual';
    const bytes = payload?.bytes;
    if (!bytes) {
      throw new Error('Missing backup data.');
    }
    return saveBackupZip(label, bytes);
  });

  // === Named PC Port Save Folders IPC ===
  ipcMain.handle('sb:get-port-profiles', () => {
    const cfg = loadConfig();
    return {
      profiles: cfg.portProfiles,
      activeProfileId: cfg.activePortProfileId,
    };
  });

  ipcMain.handle('sb:add-port-profile', (_event, payload) => {
    const name = typeof payload?.name === 'string' ? payload.name.trim() : '';
    const rawPath = typeof payload?.folderPath === 'string' ? payload.folderPath.trim() : '';
    if (!name) {
      throw new Error('Profile name is required.');
    }
    const check = validateDirectoryPath(rawPath);
    if (!check.ok) {
      throw new Error(check.error || 'Selected folder does not exist.');
    }
    const cfg = loadConfig();
    const now = new Date().toISOString();
    const newProfile = {
      id: crypto.randomUUID(),
      name,
      folderPath: check.resolved,
      createdAt: now,
      lastUsedAt: cfg.portProfiles.length === 0 ? now : null,
    };
    const nextProfiles = [...cfg.portProfiles, newProfile];
    const nextActiveId = cfg.activePortProfileId || newProfile.id;
    const saved = saveConfig({
      portProfiles: nextProfiles,
      activePortProfileId: nextActiveId,
    });
    const inspection = inspectPortFolder(newProfile.folderPath);
    log(`Added port profile "${newProfile.name}" -> ${newProfile.folderPath}`);
    return {
      profile: newProfile,
      profiles: saved.portProfiles,
      activeProfileId: saved.activePortProfileId,
      inspection,
    };
  });

  ipcMain.handle('sb:rename-port-profile', (_event, payload) => {
    const id = typeof payload?.id === 'string' ? payload.id.trim() : '';
    const name = typeof payload?.name === 'string' ? payload.name.trim() : '';
    if (!id || !name) {
      throw new Error('Profile ID and new name are required.');
    }
    const cfg = loadConfig();
    const idx = cfg.portProfiles.findIndex((p) => p.id === id);
    if (idx === -1) {
      throw new Error('Port profile not found.');
    }
    const oldName = cfg.portProfiles[idx].name;
    const nextProfiles = cfg.portProfiles.map((p) => (p.id === id ? { ...p, name } : p));
    const saved = saveConfig({ portProfiles: nextProfiles });
    log(`Renamed port profile "${oldName}" -> "${name}"`);
    return {
      profiles: saved.portProfiles,
      activeProfileId: saved.activePortProfileId,
    };
  });

  ipcMain.handle('sb:remove-port-profile', (_event, payload) => {
    const id = typeof payload?.id === 'string' ? payload.id.trim() : '';
    if (!id) {
      throw new Error('Profile ID is required.');
    }
    const cfg = loadConfig();
    const target = cfg.portProfiles.find((p) => p.id === id);
    if (!target) {
      return {
        profiles: cfg.portProfiles,
        activeProfileId: cfg.activePortProfileId,
      };
    }
    const nextProfiles = cfg.portProfiles.filter((p) => p.id !== id);
    const nextActiveId =
      cfg.activePortProfileId === id ? nextProfiles[0]?.id || null : cfg.activePortProfileId;
    const saved = saveConfig({
      portProfiles: nextProfiles,
      activePortProfileId: nextActiveId,
    });
    log(`Removed port profile "${target.name}" (files on disk untouched)`);
    return {
      profiles: saved.portProfiles,
      activeProfileId: saved.activePortProfileId,
    };
  });

  ipcMain.handle('sb:set-active-port-profile', (_event, payload) => {
    const id =
      typeof payload?.id === 'string' && payload.id.trim() ? payload.id.trim() : null;
    const cfg = loadConfig();
    if (id === null) {
      const saved = saveConfig({ activePortProfileId: null });
      return {
        profiles: saved.portProfiles,
        activeProfileId: null,
        inspection: null,
      };
    }
    const target = cfg.portProfiles.find((p) => p.id === id);
    if (!target) {
      throw new Error('Port profile not found.');
    }
    const now = new Date().toISOString();
    const nextProfiles = cfg.portProfiles.map((p) =>
      p.id === id ? { ...p, lastUsedAt: now } : p
    );
    const saved = saveConfig({
      portProfiles: nextProfiles,
      activePortProfileId: id,
    });
    const inspection = inspectPortFolder(target.folderPath);
    return {
      profiles: saved.portProfiles,
      activeProfileId: saved.activePortProfileId,
      inspection,
    };
  });

  ipcMain.handle('sb:inspect-port-folder', (_event, payload) => {
    return inspectPortFolder(payload?.folderPath || '');
  });

  ipcMain.handle('sb:browse-port-folder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select PC Port Save Folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths?.length) {
      return { cancelled: true, folderPath: null, inspection: null };
    }
    const folderPath = result.filePaths[0];
    const inspection = inspectPortFolder(folderPath);
    return { cancelled: false, folderPath, inspection };
  });

  ipcMain.handle('sb:read-port-folder-files', (_event, payload) => {
    return readPortFolderFiles(payload?.folderPath || '');
  });

  ipcMain.handle('sb:export-to-port-profile', async (_event, payload) => {
    const profileId = typeof payload?.profileId === 'string' ? payload.profileId.trim() : '';
    const entries = Array.isArray(payload?.entries) ? payload.entries : [];
    const referenceLabel =
      typeof payload?.referenceLabel === 'string' ? payload.referenceLabel.trim() : '';
    const backupZipBytes = payload?.backupZipBytes || null;

    if (!profileId) {
      throw new Error('No active port profile selected.');
    }
    if (entries.length === 0) {
      throw new Error('No output files to write.');
    }

    const cfg = loadConfig();
    const profile = cfg.portProfiles.find((p) => p.id === profileId);
    if (!profile) {
      throw new Error('Selected port profile was not found in config.json.');
    }

    const check = validateDirectoryPath(profile.folderPath);
    if (!check.ok) {
      throw new Error(`Target folder is unavailable: ${check.error}`);
    }
    const targetRoot = check.resolved;

    // Validate all destination paths before touching disk or backing up
    const validatedEntries = entries.map((entry) => {
      const fullPath = sanitizeRelativeTargetPath(targetRoot, entry?.relativePath);
      return {
        relativePath: String(entry.relativePath),
        fullPath,
        kind: entry.kind === 'empty-dir' ? 'empty-dir' : 'file',
        data: entry.data,
      };
    });

    // Always back up any existing save contents before overwriting
    const backup = await backupExistingFolderContents(targetRoot, profile.name, backupZipBytes);

    let fileCount = 0;
    let totalBytes = 0;

    for (const entry of validatedEntries) {
      if (entry.kind === 'empty-dir') {
        fs.mkdirSync(entry.fullPath, { recursive: true });
        continue;
      }
      const parentDir = path.dirname(entry.fullPath);
      fs.mkdirSync(parentDir, { recursive: true });
      const buf = entry.data ? Buffer.from(entry.data) : Buffer.alloc(0);
      const tmpPath = `${entry.fullPath}.sb_tmp_${process.pid}_${Date.now()}`;
      try {
        fs.writeFileSync(tmpPath, buf);
        fs.renameSync(tmpPath, entry.fullPath);
      } catch {
        try {
          fs.rmSync(tmpPath, { force: true });
        } catch {
          // ignore cleanup failure
        }
        fs.writeFileSync(entry.fullPath, buf);
      }
      fileCount += 1;
      totalBytes += buf.byteLength;
    }

    const now = new Date().toISOString();
    const nextProfiles = cfg.portProfiles.map((p) =>
      p.id === profileId ? { ...p, lastUsedAt: now } : p
    );
    const saved = saveConfig({
      portProfiles: nextProfiles,
      activePortProfileId: profileId,
    });

    log(
      `Ported save to profile "${profile.name}" (${targetRoot}) | files=${fileCount} bytes=${totalBytes} | ref=${referenceLabel || 'none'} | backup=${backup ? backup.backupName : 'none (empty folder)'}`
    );

    return {
      ok: true,
      profile: saved.portProfiles.find((p) => p.id === profileId) || profile,
      profiles: saved.portProfiles,
      fileCount,
      totalBytes,
      backupName: backup?.backupName || null,
      backupKind: backup?.kind || null,
    };
  });

  ipcMain.handle('sb:open-port-folder', async (_event, payload) => {
    const check = validateDirectoryPath(payload?.folderPath || '');
    if (!check.ok) {
      return { ok: false, error: check.error };
    }
    const errMsg = await shell.openPath(check.resolved);
    return { ok: !errMsg, error: errMsg || null };
  });

  ipcMain.handle('sb:check-for-updates', async () => {
    const currentRaw = getRawAppVersion();
    const currentTag = getAppVersionTag();
    const versionSource = getVersionSource();
    const executablePath = getRunningExecutablePath();
    const isPortable = isPortableExecutable();
    const isInstalled = isInstalledAppLocation(executablePath);
    const cfg = reconcileLastInstalledTag();
    const swapStatus = getLastSwapFailure();
    try {
      const raw = await httpsRequestBuffer(RELEASES_API);
      const release = JSON.parse(raw.toString('utf-8'));
      const latestRaw = stripVersionPrefix(release?.tag_name || '');
      const latestTag = latestRaw ? `v${latestRaw}` : '';
      const releaseUrl = String(release?.html_url || `https://github.com/${GITHUB_REPO}/releases/latest`);
      // Always compare strictly against the running binary's own version (never suppress via config alone)
      const hasUpdate = Boolean(latestRaw) && isNewerVersion(latestRaw, currentRaw);
      const { asset, assetWarning } = pickBestReleaseAsset(release?.assets || [], {
        latestTag,
        currentTag,
        isInstalled,
      });

      log(
        `Checked updates: current=${currentTag} (source=${versionSource}), latest=${latestTag || 'none'}, hasUpdate=${hasUpdate}, exe=${executablePath}, portable=${isPortable}, installed=${isInstalled}, asset=${asset?.name || 'none'}${assetWarning ? `, warning=${assetWarning}` : ''}`
      );

      return {
        ok: true,
        currentVersion: currentTag,
        latestVersion: latestTag || currentTag,
        hasUpdate,
        versionSource,
        executablePath,
        isPortable,
        lastInstalledTag: cfg.lastInstalledTag || null,
        lastSwapFailed: swapStatus.failed,
        lastSwapError: swapStatus.message,
        assetWarning: hasUpdate ? assetWarning : null,
        releaseName: String(release?.name || latestTag || ''),
        releaseUrl,
        publishedAt: String(release?.published_at || ''),
        asset: asset
          ? {
              name: String(asset.name),
              size: Number(asset.size || 0),
              downloadUrl: String(asset.browser_download_url || ''),
            }
          : null,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach GitHub releases.';
      log(`Update check failed: ${msg}`);
      return {
        ok: false,
        currentVersion: currentTag,
        versionSource,
        executablePath,
        isPortable,
        lastInstalledTag: cfg.lastInstalledTag || null,
        lastSwapFailed: swapStatus.failed,
        lastSwapError: swapStatus.message,
        error: msg,
        releasesUrl: `https://github.com/${GITHUB_REPO}/releases/latest`,
      };
    }
  });

  ipcMain.handle('sb:download-and-apply-update', async (_event, payload) => {
    const downloadUrl = String(payload?.downloadUrl || '');
    const assetName = sanitizeFileName(payload?.assetName || 'update.exe', 'update.exe');
    const explicitTagRaw = stripVersionPrefix(payload?.targetTag || '');
    const assetEmbeddedVer = extractAssetVersion(assetName);
    const targetTagRaw = explicitTagRaw || stripVersionPrefix(assetEmbeddedVer || '');
    const targetTag = targetTagRaw ? `v${targetTagRaw}` : '';

    if (!isAllowedGitHubUrl(downloadUrl)) {
      throw new Error('Invalid download URL. Only official GitHub HTTPS release assets are allowed.');
    }

    // Refuse to download an asset whose filename embeds a different/older version than the target release
    if (explicitTagRaw && assetEmbeddedVer && compareVersions(assetEmbeddedVer, explicitTagRaw) !== 0) {
      const msg = `Refused mismatched update asset "${assetName}" (expected version v${explicitTagRaw}, asset appears to be v${assetEmbeddedVer}).`;
      log(msg);
      throw new Error(msg);
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'savebridge_upd_'));
    const dlPath = path.join(tmpDir, assetName);

    sendStatus({ phase: 'downloading', message: `Downloading ${assetName}...`, progress: 0 });
    await downloadFileWithRedirects(downloadUrl, dlPath, (progress) => {
      sendStatus({
        phase: 'downloading',
        message: `Downloading ${assetName}...`,
        progress,
      });
    });

    const dlStat = fs.statSync(dlPath);
    if (!dlStat.isFile() || dlStat.size <= 0) {
      throw new Error('Downloaded update file is empty or missing.');
    }

    const oldVersionTag = getAppVersionTag();
    const targetExe = getRunningExecutablePath();
    const isPortable = isPortableExecutable();
    log(
      `Downloaded update asset: ${dlPath} (${dlStat.size} bytes) | oldVersion=${oldVersionTag} | targetVersion=${targetTag || 'unknown'} | targetExe=${targetExe} | portable=${isPortable}`
    );

    if (!app.isPackaged) {
      sendStatus({
        phase: 'done',
        message: `Dev mode: downloaded update to ${dlPath}`,
        progress: 100,
      });
      return { ok: true, mode: 'dev', path: dlPath };
    }

    // Record the newly installed release tag in config.json right before launching the updater
    if (targetTag) {
      saveConfig({ lastInstalledTag: targetTag });
      log(`Recorded lastInstalledTag=${targetTag} in ${CONFIG_FILE}`);
    }

    const isSetupInstaller =
      assetName.toLowerCase().includes('setup') && assetName.toLowerCase().endsWith('.exe');
    let updateMode = isSetupInstaller ? 'installer' : 'portable';
    let newExe = dlPath;

    if (!isSetupInstaller) {
      // Portable/standalone .exe or .zip swap after exit
      if (assetName.toLowerCase().endsWith('.zip')) {
        sendStatus({ phase: 'extracting', message: 'Extracting release archive...', progress: 100 });
        const extractDir = path.join(tmpDir, 'extracted');
        fs.mkdirSync(extractDir, { recursive: true });
        await new Promise((resolve, reject) => {
          const ps = spawn(
            'powershell.exe',
            [
              '-NoProfile',
              '-NonInteractive',
              '-Command',
              `Expand-Archive -LiteralPath '${dlPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`,
            ],
            { windowsHide: true }
          );
          ps.on('close', (code) =>
            code === 0 ? resolve() : reject(new Error(`Archive extraction exited with code ${code}.`))
          );
          ps.on('error', reject);
        });
        const foundExe = findExeRecursive(extractDir);
        if (!foundExe) {
          throw new Error('No .exe found inside the downloaded release archive.');
        }
        newExe = foundExe;
      }

      const newStat = fs.statSync(newExe);
      if (!newStat.isFile() || newStat.size <= 0) {
        throw new Error('Extracted update executable is empty or missing.');
      }
    }

    const targetExeDir = path.dirname(targetExe);
    const pid = process.pid;
    const scriptPath = path.join(os.tmpdir(), 'savebridge-update.ps1');

    const psContent = [
      'param(',
      '  [Parameter(Mandatory=$true)][int]$OldPid,',
      '  [Parameter(Mandatory=$true)][string]$DownloadPath,',
      '  [Parameter(Mandatory=$true)][string]$TargetExe,',
      '  [Parameter(Mandatory=$true)][string]$ExpectedTag,',
      '  [Parameter(Mandatory=$true)][string]$LogPath,',
      "  [string]$Mode = 'portable'",
      ')',
      '',
      "$ErrorActionPreference = 'Continue'",
      '',
      'function Write-SwapLog {',
      '  param([string]$Message)',
      '  try {',
      '    $dir = Split-Path -Parent $LogPath',
      '    if ($dir -and -not (Test-Path -LiteralPath $dir)) {',
      '      New-Item -ItemType Directory -Path $dir -Force | Out-Null',
      '    }',
      "    $ts = (Get-Date).ToUniversalTime().ToString('yyyy-MM-dd HH:mm:ss')",
      '    Add-Content -LiteralPath $LogPath -Value "[$ts] [updater] $Message" -Encoding UTF8',
      '  } catch {}',
      '}',
      '',
      'function Update-SaveBridgeShortcuts {',
      '  param([string]$NewTarget)',
      '  try {',
      '    $wsh = New-Object -ComObject WScript.Shell',
      '    $roots = @(',
      "      [Environment]::GetFolderPath('Desktop'),",
      "      [Environment]::GetFolderPath('CommonDesktopDirectory'),",
      "      [Environment]::GetFolderPath('Programs'),",
      "      [Environment]::GetFolderPath('CommonPrograms')",
      '    ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -Unique',
      '    foreach ($root in $roots) {',
      "      $links = Get-ChildItem -LiteralPath $root -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue | Where-Object {",
      "        $_.Name -match 'Save[- ]?Bridge'",
      '      }',
      '      foreach ($lnk in $links) {',
      '        try {',
      '          $sc = $wsh.CreateShortcut($lnk.FullName)',
      '          $cur = [string]$sc.TargetPath',
      "          if ($cur -and ($cur.ToLowerInvariant() -ne $NewTarget.ToLowerInvariant())) {",
      '            $sc.TargetPath = $NewTarget',
      '            $sc.WorkingDirectory = Split-Path -Parent $NewTarget',
      '            $sc.Save()',
      '            Write-SwapLog "Updated shortcut: $($lnk.FullName) ($cur -> $NewTarget)"',
      '          }',
      '        } catch {',
      '          Write-SwapLog "Could not update shortcut $($lnk.FullName): $($_.Exception.Message)"',
      '        }',
      '      }',
      '    }',
      '  } catch {',
      '    Write-SwapLog "Shortcut scan error: $($_.Exception.Message)"',
      '  }',
      '}',
      '',
      '$targetBaseName = [IO.Path]::GetFileNameWithoutExtension($TargetExe)',
      '$targetDir = Split-Path -Parent $TargetExe',
      '$downloadDir = Split-Path -Parent $DownloadPath',
      '$staleMarker = Join-Path ([IO.Path]::GetTempPath()) "savebridge_update_marker.json"',
      '',
      'Write-SwapLog "Update started: mode=$Mode oldPid=$OldPid expectedTag=$ExpectedTag targetExe=$TargetExe downloadPath=$DownloadPath"',
      '',
      'if (-not (Test-Path -LiteralPath $DownloadPath)) {',
      '  Write-SwapLog "ERROR: DownloadPath does not exist: $DownloadPath"',
      '  exit 1',
      '}',
      '$srcLen = (Get-Item -LiteralPath $DownloadPath).Length',
      'if ($srcLen -le 0) {',
      '  Write-SwapLog "ERROR: DownloadPath is 0 bytes: $DownloadPath"',
      '  exit 1',
      '}',
      '',
      '# 1. Wait for exiting Electron PID and any running SaveBridge / SaveBridgeVI processes',
      'try {',
      '  Wait-Process -Id $OldPid -Timeout 15 -ErrorAction SilentlyContinue',
      '} catch {}',
      '',
      'for ($i = 1; $i -le 30; $i++) {',
      '  $running = @()',
      "  $running += @(Get-Process -Name 'SaveBridge' -ErrorAction SilentlyContinue)",
      "  $running += @(Get-Process -Name 'SaveBridgeVI' -ErrorAction SilentlyContinue)",
      "  $running += @(Get-Process -Name 'SaveBridge*' -ErrorAction SilentlyContinue)",
      '  if ($targetBaseName) {',
      '    $running += @(Get-Process -Name $targetBaseName -ErrorAction SilentlyContinue)',
      '  }',
      '  $uniquePids = @($running | Select-Object -ExpandProperty Id -Unique)',
      '  if ($uniquePids.Count -eq 0) {',
      '    Write-SwapLog "All SaveBridge/SaveBridgeVI processes exited (check $i)."',
      '    break',
      '  }',
      '  Start-Sleep -Milliseconds 500',
      '}',
      '',
      '# 2. Pause so Windows releases file locks on the target executable',
      'Start-Sleep -Seconds 1',
      '',
      "if ($Mode -eq 'installer') {",
      '  # 3a. Run Inno Setup installer silently and wait for completion',
      "  $innoArgs = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CLOSEAPPLICATIONS')",
      '  $exitCode = -1',
      '  try {',
      "    Write-SwapLog \"Running Inno Setup: $DownloadPath $($innoArgs -join ' ')\"",
      '    $proc = Start-Process -FilePath $DownloadPath -ArgumentList $innoArgs -Wait -PassThru -ErrorAction Stop',
      '    $exitCode = $proc.ExitCode',
      '    Write-SwapLog "Inno Setup finished with exit code $exitCode"',
      '  } catch {',
      '    Write-SwapLog "ERROR: Inno Setup launch failed: $($_.Exception.Message)"',
      '    exit 1',
      '  }',
      '',
      '  if ($exitCode -ne 0) {',
      '    Write-SwapLog "ERROR: Inno Setup failed with exit code $exitCode. Installer kept at $DownloadPath"',
      '    exit $exitCode',
      '  }',
      '',
      '  if (Test-Path -LiteralPath $staleMarker) {',
      '    Remove-Item -LiteralPath $staleMarker -Force -ErrorAction SilentlyContinue',
      '  }',
      '',
      '  # Prefer newly installed SaveBridgeVI.exe if present in the install directory',
      '  Start-Sleep -Milliseconds 500',
      '  $launchExe = $TargetExe',
      "  $candidateInTargetDir = if ($targetDir) { Join-Path $targetDir 'SaveBridgeVI.exe' } else { $null }",
      "  $defaultInstallExe = if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'Programs\\SaveBridgeVI\\SaveBridgeVI.exe' } else { $null }",
      '  if ($candidateInTargetDir -and (Test-Path -LiteralPath $candidateInTargetDir)) {',
      '    $launchExe = $candidateInTargetDir',
      '  } elseif ($defaultInstallExe -and (Test-Path -LiteralPath $defaultInstallExe)) {',
      '    $launchExe = $defaultInstallExe',
      '  } elseif (-not (Test-Path -LiteralPath $launchExe)) {',
      '    Write-SwapLog "ERROR: Installed executable not found after Inno Setup (checked $TargetExe and $defaultInstallExe)"',
      '    exit 2',
      '  }',
      '',
      '  $launchDir = Split-Path -Parent $launchExe',
      '  Update-SaveBridgeShortcuts -NewTarget $launchExe',
      '',
      '  try {',
      '    Start-Process -FilePath $launchExe -WorkingDirectory $launchDir -ErrorAction Stop',
      '    Write-SwapLog "Relaunched OK: $launchExe (cwd=$launchDir)"',
      '  } catch {',
      '    Write-SwapLog "ERROR: Relaunch failed for $launchExe`: $($_.Exception.Message)"',
      '    exit 2',
      '  }',
      '',
      '  try {',
      '    $sysTemp = [IO.Path]::GetTempPath().ToLowerInvariant()',
      "    if ($downloadDir -and $downloadDir.ToLowerInvariant().StartsWith($sysTemp) -and ($downloadDir -match 'savebridge_upd_')) {",
      '      Remove-Item -LiteralPath $downloadDir -Recurse -Force -ErrorAction SilentlyContinue',
      '    }',
      '  } catch {}',
      '  exit 0',
      '}',
      '',
      '$prevLen = -1',
      '$prevWriteUtc = [DateTime]::MinValue',
      'if (Test-Path -LiteralPath $TargetExe) {',
      '  try {',
      '    $prevItem = Get-Item -LiteralPath $TargetExe',
      '    $prevLen = $prevItem.Length',
      '    $prevWriteUtc = $prevItem.LastWriteTimeUtc',
      "    Write-SwapLog \"Previous target: $TargetExe ($prevLen bytes, mtimeUtc=$($prevWriteUtc.ToString('o')))\"",
      '  } catch {}',
      '}',
      '',
      '# 3b. Copy downloaded portable executable over exact target path (up to 20 attempts, 500ms apart)',
      '$copied = $false',
      '$lastError = $null',
      'for ($attempt = 1; $attempt -le 20; $attempt++) {',
      '  try {',
      '    if ($targetDir -and -not (Test-Path -LiteralPath $targetDir)) {',
      '      New-Item -ItemType Directory -Path $targetDir -Force | Out-Null',
      '    }',
      '    if (($attempt -ge 2) -and (Test-Path -LiteralPath $TargetExe)) {',
      '      try { Remove-Item -LiteralPath $TargetExe -Force -ErrorAction Stop } catch {}',
      '    }',
      '    Copy-Item -LiteralPath $DownloadPath -Destination $TargetExe -Force -ErrorAction Stop',
      '    if (Test-Path -LiteralPath $TargetExe) {',
      '      $newItem = Get-Item -LiteralPath $TargetExe',
      '      if ($newItem.Length -gt 0 -and $newItem.Length -eq $srcLen) {',
      '        $copied = $true',
      "        Write-SwapLog \"Swap OK on attempt $attempt`: $TargetExe ($($newItem.Length) bytes, mtimeUtc=$($newItem.LastWriteTimeUtc.ToString('o')), prevBytes=$prevLen, mtimeChanged=$($newItem.LastWriteTimeUtc -ne $prevWriteUtc))\"",
      '        break',
      '      }',
      '      $lastError = "Size mismatch after copy (expected $srcLen, got $($newItem.Length))"',
      '    } else {',
      '      $lastError = "Target executable missing after copy"',
      '    }',
      '  } catch {',
      '    $lastError = $_.Exception.Message',
      '  }',
      '  Write-SwapLog "Copy attempt $attempt/20 failed: $lastError"',
      '  Start-Sleep -Milliseconds 500',
      '}',
      '',
      'if (-not $copied) {',
      '  Write-SwapLog "ERROR: failed to copy $DownloadPath to $TargetExe after 20 attempts. Last error: $lastError. Download kept at $DownloadPath"',
      '  exit 1',
      '}',
      '',
      'if (Test-Path -LiteralPath $staleMarker) {',
      '  Remove-Item -LiteralPath $staleMarker -Force -ErrorAction SilentlyContinue',
      '}',
      '',
      '# 4. Repair any Desktop or Start Menu SaveBridge/SaveBridgeVI shortcuts pointing elsewhere',
      'Update-SaveBridgeShortcuts -NewTarget $TargetExe',
      '',
      '# 5. Always relaunch the exact swapped executable with its own working directory',
      'try {',
      '  Start-Process -FilePath $TargetExe -WorkingDirectory $targetDir -ErrorAction Stop',
      '  Write-SwapLog "Relaunched OK: $TargetExe (cwd=$targetDir)"',
      '} catch {',
      '  Write-SwapLog "ERROR: Relaunch failed for $TargetExe`: $($_.Exception.Message)"',
      '  exit 2',
      '}',
      '',
      '# 6. Clean up temp download directory only (never %LOCALAPPDATA%\\SaveBridgeVI)',
      'try {',
      '  $sysTemp = [IO.Path]::GetTempPath().ToLowerInvariant()',
      "  if ($downloadDir -and $downloadDir.ToLowerInvariant().StartsWith($sysTemp) -and ($downloadDir -match 'savebridge_upd_')) {",
      '    Remove-Item -LiteralPath $downloadDir -Recurse -Force -ErrorAction SilentlyContinue',
      '  }',
      '} catch {}',
      'exit 0',
      '',
    ].join('\r\n');

    fs.writeFileSync(scriptPath, psContent, 'utf-8');
    sendStatus({
      phase: 'installing',
      message: isSetupInstaller
        ? 'Running SaveBridgeVI-Setup installer silently and restarting...'
        : 'Swapping executable and restarting...',
      progress: 100,
    });
    log(
      `Launching hidden PowerShell updater (${updateMode}): ${scriptPath} | oldPid=${pid} | oldVersion=${oldVersionTag} | expectedTag=${targetTag || 'unknown'} | downloadPath=${newExe} -> targetExe=${targetExe} (cwd=${targetExeDir}, preserving ${DATA_DIR})`
    );

    const updater = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-WindowStyle',
        'Hidden',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptPath,
        '-OldPid',
        String(pid),
        '-DownloadPath',
        newExe,
        '-TargetExe',
        targetExe,
        '-ExpectedTag',
        targetTag || 'unknown',
        '-LogPath',
        LOG_FILE,
        '-Mode',
        updateMode,
      ],
      {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      }
    );
    updater.unref();
    setTimeout(() => app.quit(), 400);
    return { ok: true, mode: updateMode, targetExe };
  });
}

function createMainWindow() {
  ensureDataDirs();
  reconcileLastInstalledTag();
  log(
    `Starting ${APP_NAME} ${getAppVersionTag()} (source=${getVersionSource()}, packaged=${app.isPackaged}, portable=${isPortableExecutable()}, exe=${getRunningExecutablePath()})`
  );

  const iconPath = path.join(__dirname, '..', 'build', 'icon.ico');
  const preloadPath = path.join(__dirname, 'preload.cjs');

  const mainWindow = new BrowserWindow({
    title: 'SaveBridge',
    width: 1440,
    height: 900,
    minWidth: 1200,
    minHeight: 760,
    backgroundColor: '#0b0d11',
    autoHideMenuBar: true,
    show: false,
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  registerIpcHandlers(mainWindow);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const indexPath = path.join(__dirname, '..', 'dist', 'index.html');
  void mainWindow.loadFile(indexPath);
}

app.whenReady().then(() => {
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
