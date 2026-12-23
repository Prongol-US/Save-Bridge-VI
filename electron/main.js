import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_GAME_ID, getGameById, getSupportedGames } from './gameRegistry.js';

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
  return process.execPath;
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
      const rawGameId =
        typeof parsed.selectedGameId === 'string' && parsed.selectedGameId.trim()
          ? parsed.selectedGameId.trim().toLowerCase()
          : DEFAULT_GAME_ID;
      const gameEntry = getGameById(rawGameId);
      const selectedGameId = gameEntry && gameEntry.enabled ? gameEntry.id : DEFAULT_GAME_ID;
      const xboxAccountLabels = normalizeAccountLabels(parsed.xboxAccountLabels);
      return {
        last_backup: typeof parsed.last_backup === 'string' ? parsed.last_backup : null,
        auto_backup: typeof parsed.auto_backup === 'boolean' ? parsed.auto_backup : true,
        lastInstalledTag:
          typeof parsed.lastInstalledTag === 'string' && parsed.lastInstalledTag.trim()
            ? parsed.lastInstalledTag.trim()
            : null,
        portProfiles,
        activePortProfileId,
        selectedXboxAccountId:
          typeof parsed.selectedXboxAccountId === 'string' && parsed.selectedXboxAccountId.trim()
            ? parsed.selectedXboxAccountId.trim()
            : null,
        xboxAccountLabels,
        selectedGameId,
        saveGaragePath:
          typeof parsed.saveGaragePath === 'string' && parsed.saveGaragePath.trim()
            ? parsed.saveGaragePath.trim()
            : null,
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
    selectedXboxAccountId: null,
    xboxAccountLabels: {},
    selectedGameId: DEFAULT_GAME_ID,
    saveGaragePath: null,
  };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(defaults, null, 2), 'utf-8');
  return defaults;
}

function normalizeAccountLabels(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    const key = String(k || '').trim();
    const val = typeof v === 'string' ? v.trim().slice(0, 80) : '';
    if (key && val) {
      out[key] = val;
    }
  }
  return out;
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
  const rawNextGame =
    patch && 'selectedGameId' in patch
      ? typeof patch.selectedGameId === 'string' && patch.selectedGameId.trim()
        ? patch.selectedGameId.trim().toLowerCase()
        : DEFAULT_GAME_ID
      : current.selectedGameId;
  const validGame = getGameById(rawNextGame);
  const nextGameId = validGame && validGame.enabled ? validGame.id : DEFAULT_GAME_ID;
  const nextLabels =
    patch && 'xboxAccountLabels' in patch
      ? normalizeAccountLabels(patch.xboxAccountLabels)
      : normalizeAccountLabels(current.xboxAccountLabels);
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
    selectedXboxAccountId:
      patch && 'selectedXboxAccountId' in patch
        ? typeof patch.selectedXboxAccountId === 'string' && patch.selectedXboxAccountId.trim()
          ? patch.selectedXboxAccountId.trim()
          : null
        : current.selectedXboxAccountId,
    xboxAccountLabels: nextLabels,
    selectedGameId: nextGameId,
    saveGaragePath:
      patch && 'saveGaragePath' in patch
        ? typeof patch.saveGaragePath === 'string' && patch.saveGaragePath.trim()
          ? patch.saveGaragePath.trim()
          : null
        : current.saveGaragePath,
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

  const exactMatch = [];
  const unversioned = [];
  const mismatched = [];

  for (const a of assets) {
    const name = String(a?.name || '').trim();
    const lower = name.toLowerCase();
    // Strictly accept Windows Setup installer executables only
    if (!lower.endsWith('.exe') || !lower.includes('setup') || lower.includes('portable')) continue;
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

  const isExactSetupName = (a) => String(a?.name || '').trim().toLowerCase() === 'savebridgevi-setup.exe';
  const chosen =
    exactMatch.find(isExactSetupName) ||
    exactMatch[0] ||
    unversioned.find(isExactSetupName) ||
    unversioned[0] ||
    null;

  if (chosen) {
    return { asset: chosen, assetWarning: null };
  }

  if (mismatched.length > 0) {
    const names = mismatched.map((a) => String(a?.name || '')).filter(Boolean).join(', ');
    return {
      asset: null,
      assetWarning: `Release ${latestRaw ? `v${latestRaw}` : ''} only contains mismatched installer asset(s): ${names}. Refusing to download an older version.`,
    };
  }

  return {
    asset: null,
    assetWarning: `No compatible SaveBridgeVI-Setup.exe installer was found on release ${latestRaw ? `v${latestRaw}` : ''}.`,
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

const SAVE_GARAGE_RELEASES_URL = 'https://github.com/NotHGM/save-garage/releases';

const SENSITIVE_FILE_RE = /(token|cookie|secret|password|credential|oauth|auth|session|jwt|refresh)/i;

function getPackagesRootDir() {
  const localAppData = process.env.LOCALAPPDATA || '';
  if (!localAppData) return null;
  const pkgRoot = path.join(localAppData, 'Packages');
  return fs.existsSync(pkgRoot) ? pkgRoot : null;
}

function findInstalledSaveGarage(cfgPath) {
  const candidates = [];
  if (cfgPath && typeof cfgPath === 'string') {
    candidates.push(cfgPath);
  }
  const localAppData = process.env.LOCALAPPDATA || '';
  const programFiles = process.env.ProgramFiles || '';
  const home = os.homedir();
  const baseDirs = [
    localAppData && path.join(localAppData, 'Programs', 'SaveGarage'),
    localAppData && path.join(localAppData, 'Programs', 'save-garage'),
    localAppData && path.join(localAppData, 'SaveGarage'),
    programFiles && path.join(programFiles, 'SaveGarage'),
    path.join(home, 'Downloads'),
    path.join(home, 'Desktop'),
  ].filter(Boolean);

  for (const dir of baseDirs) {
    if (!fs.existsSync(dir)) continue;
    for (const exeName of ['SaveGarage.exe', 'save-garage.exe', 'Save Garage.exe']) {
      candidates.push(path.join(dir, exeName));
    }
  }

  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // Ignore unreadable paths
    }
  }
  return null;
}

function isLikelyXuidDir(name) {
  // Xbox WGS folders typically use 16-hex-char uppercase/lowercase IDs or 15-20 digit numeric XUIDs
  return /^(?:[0-9A-Fa-f]{16}|\d{15,20})$/.test(String(name || '').trim());
}

function extractPublicIdentityFromJson(obj, fallbackMap) {
  if (!obj || typeof obj !== 'object') return;
  const queue = [obj];
  let visited = 0;
  while (queue.length > 0 && visited < 200) {
    visited += 1;
    const node = queue.shift();
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      for (const item of node) queue.push(item);
      continue;
    }
    const rawXuid =
      typeof node.xuid === 'string' || typeof node.xuid === 'number'
        ? String(node.xuid).trim()
        : typeof node.Xuid === 'string' || typeof node.Xuid === 'number'
          ? String(node.Xuid).trim()
          : typeof node.xboxUserId === 'string'
            ? node.xboxUserId.trim()
            : '';
    const rawGamertag =
      typeof node.gamertag === 'string'
        ? node.gamertag.trim()
        : typeof node.Gamertag === 'string'
          ? node.Gamertag.trim()
          : typeof node.modernGamertag === 'string'
            ? node.modernGamertag.trim()
            : '';
    if (rawGamertag && rawXuid && /^\d{10,20}$/.test(rawXuid)) {
      fallbackMap.set(rawXuid, rawGamertag);
    }
    for (const [k, v] of Object.entries(node)) {
      if (SENSITIVE_FILE_RE.test(k)) continue;
      if (v && typeof v === 'object') {
        queue.push(v);
      }
    }
  }
}

function inspectWgsContainerStats(containerPath) {
  let fileCount = 0;
  let newestMs = 0;
  let hasContainersIndex = false;

  const scanStats = (dir, depth) => {
    if (depth > 4) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scanStats(full, depth + 1);
      } else if (entry.isFile()) {
        if (entry.name.toLowerCase() === 'containers.index') {
          hasContainersIndex = true;
        }
        try {
          const st = fs.statSync(full);
          if (st.mtimeMs > newestMs) newestMs = st.mtimeMs;
          fileCount += 1;
        } catch {
          // ignore unreadable entry
        }
      }
    }
  };

  scanStats(containerPath, 0);
  return { fileCount, newestMs, hasContainersIndex };
}

function discoverXboxAccounts() {
  const cfg = loadConfig();
  const savedLabels = normalizeAccountLabels(cfg.xboxAccountLabels);
  const activeGame = getGameById(cfg.selectedGameId || DEFAULT_GAME_ID);
  const hints = Array.isArray(activeGame?.packageHints)
    ? activeGame.packageHints.map((h) => h.toLowerCase())
    : [];
  const pkgRoot = getPackagesRootDir();
  const accountMap = new Map();
  const gamertagByXuid = new Map();
  const containers = [];
  let xboxAppDetected = false;

  if (pkgRoot) {
    let packages = [];
    try {
      packages = fs.readdirSync(pkgRoot, { withFileTypes: true }).filter((d) => d.isDirectory());
    } catch {
      packages = [];
    }

    for (const pkg of packages) {
      const pkgName = pkg.name;
      const pkgLower = pkgName.toLowerCase();
      if (
        pkgLower.startsWith('microsoft.gamingapp_') ||
        pkgLower.startsWith('microsoft.xbox') ||
        pkgLower.includes('xboxidentityprovider')
      ) {
        xboxAppDetected = true;
        // Read only small, non-sensitive public display metadata files (never tokens/cookies/auth)
        const localState = path.join(pkgRoot, pkgName, 'LocalState');
        if (fs.existsSync(localState)) {
          let stateEntries = [];
          try {
            stateEntries = fs.readdirSync(localState, { withFileTypes: true }).slice(0, 60);
          } catch {
            stateEntries = [];
          }
          for (const entry of stateEntries) {
            if (!entry.isFile()) continue;
            if (!entry.name.toLowerCase().endsWith('.json')) continue;
            if (SENSITIVE_FILE_RE.test(entry.name)) continue;
            const fullPath = path.join(localState, entry.name);
            try {
              const stat = fs.statSync(fullPath);
              if (stat.size <= 0 || stat.size > 512 * 1024) continue;
              const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
              extractPublicIdentityFromJson(parsed, gamertagByXuid);
            } catch {
              // Ignore non-JSON or unreadable cache files
            }
          }
        }
      }

      // Inspect SystemAppData\wgs\ folders (read-only) — include ALL non-empty subfolders,
      // not only strict 16-hex/numeric XUID names, so Windows WGS variants like UUIDs or "t" are selectable.
      const wgsDir = path.join(pkgRoot, pkgName, 'SystemAppData', 'wgs');
      if (!fs.existsSync(wgsDir)) continue;
      let wgsEntries = [];
      try {
        wgsEntries = fs.readdirSync(wgsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
      } catch {
        continue;
      }

      const shortPkgName = pkgName.split('_')[0] || pkgName;

      for (const entry of wgsEntries) {
        const folderName = entry.name.trim();
        if (!folderName) continue;
        const fullWgsPath = path.join(wgsDir, folderName);
        const stats = inspectWgsContainerStats(fullWgsPath);
        if (stats.fileCount <= 0) continue;

        const isHintMatch = hints.some((hint) => fullWgsPath.toLowerCase().includes(hint));
        const xuidPrefix = folderName.includes('_') ? folderName.split('_')[0] : folderName;
        const hasLikelyAccountId = isLikelyXuidDir(folderName) || isLikelyXuidDir(xuidPrefix);
        const accountId = hasLikelyAccountId
          ? isLikelyXuidDir(folderName)
            ? folderName
            : xuidPrefix
          : null;

        const containerId = `${pkgName}/${folderName}`;
        const shortFolder = folderName.length > 18 ? `…${folderName.slice(-12)}` : folderName;
        const customContainerLabel = savedLabels[containerId] || (accountId ? savedLabels[accountId] : null);
        containers.push({
          id: containerId,
          label: customContainerLabel || `${shortPkgName} (${shortFolder})`,
          packageName: pkgName,
          folderName,
          path: fullWgsPath,
          fileCount: stats.fileCount,
          newestMs: stats.newestMs,
          modifiedAt: stats.newestMs > 0 ? new Date(stats.newestMs).toISOString() : null,
          hasContainersIndex: stats.hasContainersIndex,
          isHintMatch,
          accountId,
        });

        if (accountId) {
          const existing = accountMap.get(accountId);
          if (existing) {
            existing.wgsPaths.push(fullWgsPath);
            existing.packages.add(pkgName);
          } else {
            accountMap.set(accountId, {
              id: accountId,
              xuid: accountId,
              gamertag: gamertagByXuid.get(accountId) || null,
              source: 'Windows WGS Cache',
              wgsPaths: [fullWgsPath],
              packages: new Set([pkgName]),
            });
          }
        }
      }
    }
  }

  // Merge any public display gamertags discovered after WGS iteration
  for (const [xuid, gt] of gamertagByXuid.entries()) {
    const existing = accountMap.get(xuid);
    if (existing && !existing.gamertag) {
      existing.gamertag = gt;
    } else if (!existing) {
      accountMap.set(xuid, {
        id: xuid,
        xuid,
        gamertag: gt,
        source: 'Xbox App Identity',
        wgsPaths: [],
        packages: new Set(),
      });
    }
  }

  containers.sort((a, b) => {
    if (a.isHintMatch !== b.isHintMatch) return a.isHintMatch ? -1 : 1;
    if (a.hasContainersIndex !== b.hasContainersIndex) return a.hasContainersIndex ? -1 : 1;
    return b.newestMs - a.newestMs;
  });

  const accounts = Array.from(accountMap.values())
    .map((acc) => {
      const shortId = acc.xuid.length > 6 ? `…${acc.xuid.slice(-6)}` : acc.xuid;
      const customLabel = savedLabels[acc.id] || null;
      return {
        id: acc.id,
        gamertag: customLabel || acc.gamertag || `Xbox Account (${shortId})`,
        xuid: acc.xuid,
        source: customLabel ? 'Custom Label' : acc.source,
        wgsPaths: acc.wgsPaths,
        packageCount: acc.packages.size,
      };
    })
    .sort((a, b) => a.gamertag.localeCompare(b.gamertag));

  const saveGaragePath = findInstalledSaveGarage(cfg.saveGaragePath);

  return {
    accounts,
    containers,
    xboxAccountLabels: savedLabels,
    xboxAppDetected,
    selectedAccountId:
      cfg.selectedXboxAccountId && accounts.some((a) => a.id === cfg.selectedXboxAccountId)
        ? cfg.selectedXboxAccountId
        : accounts[0]?.id || null,
    selectedGameId: cfg.selectedGameId || DEFAULT_GAME_ID,
    saveGarageDetected: Boolean(saveGaragePath),
    saveGaragePath,
  };
}

function collectFilesReadOnly(rootDir, maxTotalBytes = 200 * 1024 * 1024) {
  const files = [];
  let totalBytes = 0;

  const walk = (dir, relBase) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const relPath = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(fullPath, relPath);
      } else if (entry.isFile()) {
        try {
          const stat = fs.statSync(fullPath);
          if (stat.size < 0 || totalBytes + stat.size > maxTotalBytes) continue;
          const data = new Uint8Array(fs.readFileSync(fullPath));
          totalBytes += data.byteLength;
          files.push({
            relativePath: relPath.replace(/\\/g, '/'),
            name: entry.name,
            size: data.byteLength,
            modifiedMs: stat.mtimeMs,
            data,
          });
        } catch {
          // Skip unreadable files
        }
      }
    }
  };

  walk(rootDir, '');
  return { files, totalBytes };
}

function findMatchingWgsContainer(accountId, game, explicitContainerPath) {
  const discovery = discoverXboxAccounts();

  if (explicitContainerPath && typeof explicitContainerPath === 'string' && explicitContainerPath.trim()) {
    const resolved = path.resolve(explicitContainerPath.trim());
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
      const stats = inspectWgsContainerStats(resolved);
      if (stats.fileCount > 0) {
        const matchedContainer =
          discovery.containers.find((c) => path.resolve(c.path) === resolved) || null;
        const matchedAccount =
          (matchedContainer?.accountId &&
            discovery.accounts.find((a) => a.id === matchedContainer.accountId)) ||
          discovery.accounts.find((a) => a.id === accountId) ||
          null;
        return {
          account: matchedAccount,
          container: matchedContainer,
          match: {
            path: resolved,
            isHintMatch: Boolean(matchedContainer?.isHintMatch),
            newestMs: stats.newestMs,
            fileCount: stats.fileCount,
          },
        };
      }
    }
  }

  const account =
    discovery.accounts.find((a) => a.id === accountId) || discovery.accounts[0] || null;
  const hints = Array.isArray(game?.packageHints) ? game.packageHints.map((h) => h.toLowerCase()) : [];

  if (account && account.wgsPaths.length > 0) {
    const candidates = [];
    for (const wgsPath of account.wgsPaths) {
      const normalizedLower = wgsPath.toLowerCase();
      const isHintMatch = hints.some((hint) => normalizedLower.includes(hint));
      const stats = inspectWgsContainerStats(wgsPath);
      if (stats.fileCount > 0) {
        candidates.push({
          path: wgsPath,
          isHintMatch,
          newestMs: stats.newestMs,
          fileCount: stats.fileCount,
        });
      }
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => {
        if (a.isHintMatch !== b.isHintMatch) return a.isHintMatch ? -1 : 1;
        return b.newestMs - a.newestMs;
      });
      return { account, container: null, match: candidates[0] };
    }
  }

  // Fallback: pick top detected WGS container even when no XUID/account name could be parsed
  if (discovery.containers.length > 0) {
    const best = discovery.containers[0];
    const linkedAccount = best.accountId
      ? discovery.accounts.find((a) => a.id === best.accountId) || null
      : null;
    return {
      account: linkedAccount,
      container: best,
      match: {
        path: best.path,
        isHintMatch: best.isHintMatch,
        newestMs: best.newestMs,
        fileCount: best.fileCount,
      },
    };
  }

  return null;
}

function normalizeSelectedSavePaths(raw) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = item.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').trim();
    if (!cleaned || cleaned.includes('\0')) continue;
    if (/^[A-Za-z]:/.test(cleaned) || path.isAbsolute(item)) continue;
    const parts = cleaned.split('/').filter(Boolean);
    if (parts.length === 0 || parts.some((p) => p === '..' || p === '.')) continue;
    const norm = parts.join('/');
    if (!seen.has(norm)) {
      seen.add(norm);
      out.push(norm);
    }
  }
  return out;
}

function matchesSelectedSavePath(relativePath, selectedList) {
  if (!selectedList) return true;
  const rel = String(relativePath || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!rel) return false;
  return selectedList.some((sel) => rel === sel || rel.startsWith(`${sel}/`));
}

function parseWgsContainersIndexLabels(indexPath) {
  // Best-effort read-only extraction of readable UTF-16LE names from Microsoft WGS containers.index
  const labels = new Map();
  try {
    const stat = fs.statSync(indexPath);
    if (!stat.isFile() || stat.size <= 0 || stat.size > 2 * 1024 * 1024) return labels;
    const buf = fs.readFileSync(indexPath);
    if (buf.length < 16) return labels;

    // Standard WGS containers.index header: version (u32), count (u32), then UTF-16LE package/title strings
    const count = buf.readUInt32LE(4);
    if (count > 0 && count <= 500) {
      // Heuristic scan for UTF-16LE save name + folder/GUID pairs
      const text = buf.toString('utf16le');
      const tokenRe = /[\x20-\x7E]{2,120}/g;
      const tokens = [];
      let m;
      while ((m = tokenRe.exec(text)) !== null) {
        const val = m[0].trim();
        if (val) tokens.push(val);
      }
      // Map hex/GUID-like tokens to the nearest preceding human-readable token (skipping package paths)
      for (let i = 1; i < tokens.length; i += 1) {
        const cur = tokens[i];
        if (/^[0-9A-Fa-f]{16,32}$/.test(cur) || /^[0-9A-Fa-f]{8}(?:-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}$/.test(cur)) {
          const prev = tokens[i - 1];
          if (
            prev &&
            prev !== cur &&
            !prev.includes('!') &&
            !prev.includes('\\') &&
            !/^[0-9A-Fa-f-]{16,}$/.test(prev)
          ) {
            labels.set(cur.toLowerCase(), prev);
          }
        }
      }
    }
  } catch {
    // Gracefully ignore unreadable or unexpected index formats
  }
  return labels;
}

function getFolderStatsShallow(dirPath) {
  let fileCount = 0;
  let totalBytes = 0;
  let newestMs = 0;
  const walk = (dir, depth) => {
    if (depth > 4) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        try {
          const st = fs.statSync(full);
          fileCount += 1;
          totalBytes += st.size;
          if (st.mtimeMs > newestMs) newestMs = st.mtimeMs;
        } catch {
          // ignore unreadable files
        }
      }
    }
  };
  walk(dirPath, 0);
  return { fileCount, totalBytes, newestMs };
}

function collectSavesFromDirectory(sourcePath, sourceLabel, maxEntries = 200) {
  let entries = [];
  try {
    entries = fs.readdirSync(sourcePath, { withFileTypes: true });
  } catch (err) {
    return { ok: false, hasContainersIndex: false, saves: [], error: err instanceof Error ? err.message : 'Could not read save folder.' };
  }

  const indexEntry = entries.find(
    (e) => e.isFile() && e.name.toLowerCase() === 'containers.index'
  );
  const indexLabels = indexEntry
    ? parseWgsContainersIndexLabels(path.join(sourcePath, indexEntry.name))
    : new Map();

  const saves = [];
  for (const entry of entries.slice(0, maxEntries)) {
    const full = path.join(sourcePath, entry.name);
    if (entry.isDirectory()) {
      const stats = getFolderStatsShallow(full);
      if (stats.fileCount <= 0) continue;
      const hintLabel = indexLabels.get(entry.name.toLowerCase()) || null;
      saves.push({
        id: `${sourcePath}::${entry.name}`,
        name: hintLabel || entry.name,
        relativePath: entry.name,
        kind: 'folder',
        fileCount: stats.fileCount,
        totalBytes: stats.totalBytes,
        modifiedMs: stats.newestMs,
        modifiedAt: stats.newestMs > 0 ? new Date(stats.newestMs).toISOString() : null,
        containerPath: sourcePath,
        sourceLabel: sourceLabel || path.basename(sourcePath),
      });
    } else if (entry.isFile()) {
      if (entry.name.toLowerCase() === 'containers.index') continue;
      try {
        const st = fs.statSync(full);
        saves.push({
          id: `${sourcePath}::${entry.name}`,
          name: entry.name,
          relativePath: entry.name,
          kind: 'file',
          fileCount: 1,
          totalBytes: st.size,
          modifiedMs: st.mtimeMs,
          modifiedAt: st.mtimeMs > 0 ? new Date(st.mtimeMs).toISOString() : null,
          containerPath: sourcePath,
          sourceLabel: sourceLabel || path.basename(sourcePath),
        });
      } catch {
        // skip unreadable file
      }
    }
  }

  if (saves.length === 0 && indexEntry) {
    const full = path.join(sourcePath, indexEntry.name);
    try {
      const st = fs.statSync(full);
      saves.push({
        id: `${sourcePath}::${indexEntry.name}`,
        name: indexEntry.name,
        relativePath: indexEntry.name,
        kind: 'file',
        fileCount: 1,
        totalBytes: st.size,
        modifiedMs: st.mtimeMs,
        modifiedAt: st.mtimeMs > 0 ? new Date(st.mtimeMs).toISOString() : null,
        containerPath: sourcePath,
        sourceLabel: sourceLabel || path.basename(sourcePath),
        isMetadata: true,
      });
    } catch {
      // ignore
    }
  }

  return { ok: true, hasContainersIndex: Boolean(indexEntry), saves, error: null };
}

function listSavesInXboxSource({ accountId, gameId, containerPath, manualSourcePath }) {
  const game = getGameById(gameId || DEFAULT_GAME_ID);
  const cfg = loadConfig();
  const effectiveAccountId = accountId || cfg.selectedXboxAccountId || null;

  let sourcePath = null;
  let sourceKind = 'none';

  if (manualSourcePath && typeof manualSourcePath === 'string' && manualSourcePath.trim()) {
    const resolved = path.resolve(manualSourcePath.trim());
    if (!fs.existsSync(resolved)) {
      return {
        ok: false,
        sourcePath: resolved,
        sourceKind: 'none',
        hasContainersIndex: false,
        saves: [],
        error: `Selected save path does not exist: ${resolved}`,
      };
    }
    const stat = fs.statSync(resolved);
    sourcePath = resolved;
    if (stat.isDirectory()) {
      sourceKind = 'manual-folder';
    } else if (path.basename(resolved).toLowerCase().endsWith('.zip')) {
      sourceKind = 'manual-zip';
    } else {
      sourceKind = 'manual-file';
    }
  } else if (containerPath && typeof containerPath === 'string' && containerPath.trim() && containerPath !== '__all__') {
    const found = findMatchingWgsContainer(effectiveAccountId, game, containerPath);
    if (!found) {
      return {
        ok: true,
        sourcePath: null,
        sourceKind: 'none',
        hasContainersIndex: false,
        saves: [],
        error: null,
      };
    }
    sourcePath = found.match.path;
    sourceKind = 'wgs-container';
  } else {
    // Automated mode: scan ALL detected WGS containers so the user sees every save directly
    const discovery = discoverXboxAccounts();
    if (discovery.containers.length === 0) {
      return {
        ok: true,
        sourcePath: null,
        sourceKind: 'none',
        hasContainersIndex: false,
        saves: [],
        error: null,
      };
    }
    let anyIndex = false;
    const allSaves = [];
    for (const c of discovery.containers) {
      const scanned = collectSavesFromDirectory(c.path, c.label);
      if (scanned.ok) {
        if (scanned.hasContainersIndex) anyIndex = true;
        allSaves.push(...scanned.saves);
      }
    }
    allSaves.sort((a, b) => b.modifiedMs - a.modifiedMs);
    return {
      ok: true,
      sourcePath: discovery.containers[0].path,
      sourceKind: 'wgs-container',
      hasContainersIndex: anyIndex,
      saves: allSaves,
      error: null,
    };
  }

  if (sourceKind === 'manual-zip') {
    try {
      const stat = fs.statSync(sourcePath);
      if (stat.size > 200 * 1024 * 1024) {
        return {
          ok: false,
          sourcePath,
          sourceKind,
          hasContainersIndex: false,
          saves: [],
          error: 'Selected archive exceeds the 200 MB inspection limit.',
        };
      }
      return {
        ok: true,
        sourcePath,
        sourceKind,
        hasContainersIndex: false,
        saves: [],
        archiveName: path.basename(sourcePath),
        archiveData: new Uint8Array(fs.readFileSync(sourcePath)),
        error: null,
      };
    } catch (err) {
      return {
        ok: false,
        sourcePath,
        sourceKind,
        hasContainersIndex: false,
        saves: [],
        error: err instanceof Error ? err.message : 'Failed to read ZIP archive.',
      };
    }
  }

  if (sourceKind === 'manual-file') {
    const stat = fs.statSync(sourcePath);
    const leaf = path.basename(sourcePath);
    return {
      ok: true,
      sourcePath,
      sourceKind,
      hasContainersIndex: false,
      saves: [
        {
          id: `${sourcePath}::${leaf}`,
          name: leaf,
          relativePath: leaf,
          kind: 'file',
          fileCount: 1,
          totalBytes: stat.size,
          modifiedMs: stat.mtimeMs,
          modifiedAt: stat.mtimeMs > 0 ? new Date(stat.mtimeMs).toISOString() : null,
          containerPath: sourcePath,
          sourceLabel: 'Manual File',
        },
      ],
      error: null,
    };
  }

  const scanned = collectSavesFromDirectory(sourcePath, path.basename(sourcePath));
  if (!scanned.ok) {
    return {
      ok: false,
      sourcePath,
      sourceKind,
      hasContainersIndex: false,
      saves: [],
      error: scanned.error,
    };
  }
  scanned.saves.sort((a, b) => b.modifiedMs - a.modifiedMs);

  return {
    ok: true,
    sourcePath,
    sourceKind,
    hasContainersIndex: scanned.hasContainersIndex,
    saves: scanned.saves,
    error: null,
  };
}

async function backupRawSaveSource(sourcePath, gameId, isFile, selectedSavePaths = null) {
  ensureDataDirs();
  const safeGame = sanitizeFileName(gameId || 'gta6', 'gta6');
  const baseName = `xbox_raw_${safeGame}_${formatBackupTimestamp()}`;

  if (isFile) {
    const ext = path.extname(sourcePath) || '.sav';
    const fileName = `${baseName}${ext}`;
    const destFile = path.join(BACKUPS_DIR, fileName);
    fs.copyFileSync(sourcePath, destFile);
    saveConfig({ last_backup: new Date().toISOString() });
    log(`Raw Xbox save backup saved: ${destFile}`);
    return { backupName: fileName, backupPath: destFile, kind: 'file' };
  }

  let topEntries = [];
  try {
    topEntries = fs.readdirSync(sourcePath);
  } catch {
    topEntries = [];
  }
  const filteredTop =
    Array.isArray(selectedSavePaths) && selectedSavePaths.length > 0
      ? topEntries.filter((name) => matchesSelectedSavePath(name, selectedSavePaths))
      : topEntries;

  if (process.platform === 'win32' && filteredTop.length > 0) {
    const fileName = `${baseName}.zip`;
    const destZip = path.join(BACKUPS_DIR, fileName);
    const escapedPaths = filteredTop
      .map((name) => `'${path.join(sourcePath, name).replace(/'/g, "''")}'`)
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
      saveConfig({ last_backup: new Date().toISOString() });
      log(`Raw Xbox save backup archive saved: ${destZip}`);
      return { backupName: fileName, backupPath: destZip, kind: 'zip' };
    }
  }

  const destDir = path.join(BACKUPS_DIR, baseName);
  fs.mkdirSync(destDir, { recursive: true });
  for (const name of filteredTop) {
    const srcItem = path.join(sourcePath, name);
    const dstItem = path.join(destDir, name);
    try {
      const st = fs.statSync(srcItem);
      if (st.isDirectory()) {
        copyDirectoryRecursive(srcItem, dstItem);
      } else if (st.isFile()) {
        fs.copyFileSync(srcItem, dstItem);
      }
    } catch {
      // ignore unreadable entry
    }
  }
  saveConfig({ last_backup: new Date().toISOString() });
  log(`Raw Xbox save backup folder saved: ${destDir}`);
  return { backupName: baseName, backupPath: destDir, kind: 'folder' };
}

async function performXboxCloudSavePull(
  { accountId, gameId, containerPath, manualSourcePath, selectedSavePaths },
  sendPipelineStatus
) {
  const game = getGameById(gameId || DEFAULT_GAME_ID);
  if (!game || !game.enabled || !game.supportsXboxCloud) {
    throw new Error(`Xbox Cloud Import is not yet enabled for "${gameId || 'unknown'}".`);
  }

  const normalizedSelection =
    Array.isArray(selectedSavePaths) ? normalizeSelectedSavePaths(selectedSavePaths) : null;
  if (Array.isArray(selectedSavePaths) && (!normalizedSelection || normalizedSelection.length === 0)) {
    throw new Error('Select at least one save to download or pull.');
  }

  const cfg = loadConfig();
  const effectiveAccountId = accountId || cfg.selectedXboxAccountId || null;

  sendPipelineStatus?.({
    step: 1,
    totalSteps: 4,
    phase: 'pulling',
    message: `Locating synced ${game.title} save...`,
  });

  let sourcePath = null;
  let sourceKind = 'wgs-container';
  let bridgeUsed = 'Windows WGS Cache (read-only)';

  if (manualSourcePath && typeof manualSourcePath === 'string' && manualSourcePath.trim()) {
    const resolved = path.resolve(manualSourcePath.trim());
    if (!fs.existsSync(resolved)) {
      throw new Error(`Selected save path does not exist: ${resolved}`);
    }
    const stat = fs.statSync(resolved);
    sourcePath = resolved;
    sourceKind = stat.isDirectory() ? 'manual-folder' : 'manual-file';
    bridgeUsed = 'Manual Selection / Save Garage Export';
  } else {
    const found = findMatchingWgsContainer(effectiveAccountId, game, containerPath);
    if (!found) {
      const msg = `No locally synced Xbox cloud save container was found for ${game.title}. Make a manual save, fully quit the game on Xbox (not Quick Resume), wait ~1 minute for Xbox app sync, or use "Select Save Manually" / "Open Save Garage".`;
      log(`Xbox pull (${game.id}, account=${effectiveAccountId || 'none'}): ${msg}`);
      throw new Error(msg);
    }
    sourcePath = found.match.path;
    sourceKind = 'wgs-container';
    const labelUsed =
      found.account?.gamertag || found.container?.label || path.basename(sourcePath);
    bridgeUsed = `Windows WGS Cache (${labelUsed})`;
  }

  const isFile = fs.statSync(sourcePath).isFile();

  sendPipelineStatus?.({
    step: 2,
    totalSteps: 4,
    phase: 'backing-up-raw',
    message: 'Creating timestamped backup of selected raw Xbox save...',
  });

  const rawBackup = await backupRawSaveSource(
    sourcePath,
    game.id,
    isFile,
    isFile ? null : normalizedSelection
  );

  let files = [];
  let totalBytes = 0;
  let archiveData = null;
  let archiveName = null;

  if (isFile) {
    const bytes = new Uint8Array(fs.readFileSync(sourcePath));
    totalBytes = bytes.byteLength;
    const leaf = path.basename(sourcePath);
    if (leaf.toLowerCase().endsWith('.zip')) {
      archiveData = bytes;
      archiveName = leaf;
    } else {
      files = [
        {
          relativePath: leaf,
          name: leaf,
          size: bytes.byteLength,
          modifiedMs: fs.statSync(sourcePath).mtimeMs,
          data: bytes,
        },
      ];
    }
  } else {
    const collected = collectFilesReadOnly(sourcePath);
    if (normalizedSelection && normalizedSelection.length > 0) {
      files = collected.files.filter((f) =>
        matchesSelectedSavePath(f.relativePath, normalizedSelection)
      );
      totalBytes = files.reduce((sum, f) => sum + f.size, 0);
      if (files.length === 0) {
        throw new Error('None of the selected saves contained readable files.');
      }
    } else {
      files = collected.files;
      totalBytes = collected.totalBytes;
    }
  }

  const timestamp = new Date().toISOString();
  log(
    `Xbox cloud save pulled (read-only) | game=${game.id} (${game.title}) | account=${effectiveAccountId || 'manual'} | bridge=${bridgeUsed} | source=${sourcePath} | selected=${normalizedSelection ? normalizedSelection.length : 'all'} | files=${files.length || (archiveData ? 1 : 0)} bytes=${totalBytes} | rawBackup=${rawBackup.backupPath}`
  );

  return {
    ok: true,
    gameId: game.id,
    gameTitle: game.title,
    accountId: effectiveAccountId,
    sourcePath,
    sourceKind,
    bridgeUsed,
    files,
    archiveData,
    archiveName,
    totalBytes,
    backupName: rawBackup.backupName,
    backupPath: rawBackup.backupPath,
    backupKind: rawBackup.kind,
    timestamp,
  };
}

function registerIpcHandlers(mainWindow) {
  const sendStatus = (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('sb:update-status', payload);
    }
  };
  const sendPipelineStatus = (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('sb:xbox-pipeline-status', payload);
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

  // === Extensible Game Registry & Xbox Cloud Import Handlers (Strictly Read-Only Pull) ===
  ipcMain.handle('sb:get-supported-games', () => getSupportedGames());

  ipcMain.handle('sb:get-xbox-accounts', () => {
    const result = discoverXboxAccounts();
    log(
      `Xbox account scan: accounts=${result.accounts.length}, containers=${result.containers.length}, xboxAppDetected=${result.xboxAppDetected}, saveGarageDetected=${result.saveGarageDetected}`
    );
    return result;
  });

  ipcMain.handle('sb:save-xbox-account-label', (_event, payload) => {
    const accountId =
      typeof payload?.accountId === 'string' && payload.accountId.trim()
        ? payload.accountId.trim()
        : '';
    if (!accountId) {
      throw new Error('Account or container ID is required to save a profile label.');
    }
    const label =
      typeof payload?.label === 'string' ? payload.label.trim().slice(0, 80) : '';
    const current = loadConfig();
    const nextLabels = { ...normalizeAccountLabels(current.xboxAccountLabels) };
    if (label) {
      nextLabels[accountId] = label;
    } else {
      delete nextLabels[accountId];
    }
    saveConfig({ xboxAccountLabels: nextLabels });
    log(
      label
        ? `Saved custom Xbox profile label for "${accountId}": "${label}"`
        : `Cleared custom Xbox profile label for "${accountId}"`
    );
    return discoverXboxAccounts();
  });

  ipcMain.handle('sb:select-xbox-account', (_event, payload) => {
    const accountId =
      typeof payload?.accountId === 'string' && payload.accountId.trim()
        ? payload.accountId.trim()
        : null;
    const patch = { selectedXboxAccountId: accountId };
    if (typeof payload?.gameId === 'string' && payload.gameId.trim()) {
      const game = getGameById(payload.gameId);
      if (game && game.enabled) {
        patch.selectedGameId = game.id;
      }
    }
    const saved = saveConfig(patch);
    log(
      `Selected Xbox account=${saved.selectedXboxAccountId || 'none'} | game=${saved.selectedGameId}`
    );
    return {
      selectedAccountId: saved.selectedXboxAccountId,
      selectedGameId: saved.selectedGameId,
    };
  });

  ipcMain.handle('sb:browse-xbox-save-source', async (_event, payload) => {
    const mode = payload?.mode === 'file' ? 'file' : 'folder';
    const result = await dialog.showOpenDialog(mainWindow, {
      title:
        mode === 'file'
          ? 'Select Synced Xbox Save or Save Garage Archive'
          : 'Select Synced Xbox Save Container Folder',
      properties: mode === 'file' ? ['openFile'] : ['openDirectory'],
      ...(mode === 'file'
        ? { filters: [{ name: 'Save Archives & Files', extensions: ['zip', 'sav', 'bin', '*'] }] }
        : {}),
    });
    if (result.canceled || !result.filePaths?.[0]) {
      return { cancelled: true, sourcePath: null, kind: null };
    }
    const selected = result.filePaths[0];
    const stat = fs.statSync(selected);
    return {
      cancelled: false,
      sourcePath: selected,
      kind: stat.isDirectory() ? 'folder' : 'file',
    };
  });

  ipcMain.handle('sb:locate-or-open-save-garage', async (_event, payload) => {
    const action = payload?.action === 'browse' ? 'browse' : 'open';
    const cfg = loadConfig();

    if (action === 'browse') {
      const picked = await dialog.showOpenDialog(mainWindow, {
        title: 'Locate Save Garage Executable (NotHGM/save-garage)',
        properties: ['openFile'],
        filters: [{ name: 'Executable', extensions: ['exe'] }],
      });
      if (picked.canceled || !picked.filePaths?.[0]) {
        return { ok: false, cancelled: true, path: cfg.saveGaragePath || null, opened: false };
      }
      const chosenExe = picked.filePaths[0];
      saveConfig({ saveGaragePath: chosenExe });
      log(`Configured Save Garage path: ${chosenExe}`);
      const errMsg = await shell.openPath(chosenExe);
      return { ok: !errMsg, cancelled: false, path: chosenExe, opened: !errMsg, error: errMsg || null };
    }

    const foundExe = findInstalledSaveGarage(cfg.saveGaragePath);
    if (foundExe) {
      log(`Opening Save Garage companion: ${foundExe}`);
      const errMsg = await shell.openPath(foundExe);
      return { ok: !errMsg, cancelled: false, path: foundExe, opened: !errMsg, error: errMsg || null };
    }

    await shell.openExternal(SAVE_GARAGE_RELEASES_URL);
    return {
      ok: true,
      cancelled: false,
      path: null,
      opened: false,
      openedReleasesPage: true,
      releasesUrl: SAVE_GARAGE_RELEASES_URL,
    };
  });

  ipcMain.handle('sb:list-xbox-container-saves', (_event, payload) => {
    const result = listSavesInXboxSource({
      accountId: payload?.accountId || null,
      gameId: payload?.gameId || DEFAULT_GAME_ID,
      containerPath: payload?.containerPath || null,
      manualSourcePath: payload?.manualSourcePath || null,
    });
    log(
      `Xbox save listing: source=${result.sourcePath || 'none'} kind=${result.sourceKind} saves=${result.saves.length}`
    );
    return result;
  });

  ipcMain.handle('sb:pull-xbox-cloud-save', async (_event, payload) => {
    return performXboxCloudSavePull(
      {
        accountId: payload?.accountId || null,
        gameId: payload?.gameId || DEFAULT_GAME_ID,
        containerPath: payload?.containerPath || null,
        manualSourcePath: payload?.manualSourcePath || null,
        selectedSavePaths: payload?.selectedSavePaths,
      },
      sendPipelineStatus
    );
  });

  ipcMain.handle('sb:run-xbox-to-port-pipeline', async (_event, payload) => {
    const game = getGameById(payload?.gameId || DEFAULT_GAME_ID);
    if (!game || !game.enabled || !game.supportsXboxCloud) {
      throw new Error(`Xbox-to-Port pipeline is not enabled for "${payload?.gameId || 'unknown'}".`);
    }

    const cfg = loadConfig();
    const accountId = payload?.accountId || cfg.selectedXboxAccountId || null;
    const portProfileId = payload?.portProfileId || cfg.activePortProfileId || null;
    if (!portProfileId) {
      throw new Error('No active PC Port Destination profile selected.');
    }

    const profile = cfg.portProfiles.find((p) => p.id === portProfileId);
    if (!profile) {
      throw new Error('Selected PC Port Destination profile was not found in config.json.');
    }

    const dirCheck = validateDirectoryPath(profile.folderPath);
    if (!dirCheck.ok) {
      throw new Error(`Destination port folder is unavailable: ${dirCheck.error}`);
    }
    const targetRoot = dirCheck.resolved;

    // 1. Pull raw save + create raw backup if not already pulled by the renderer step
    let rawBackupPath = payload?.rawBackupPath || null;
    let rawBackupName = payload?.rawBackupName || null;
    let sourcePathUsed = payload?.sourcePathUsed || null;
    let entriesToWrite = Array.isArray(payload?.convertedEntries) ? payload.convertedEntries : null;

    if (!entriesToWrite || entriesToWrite.length === 0) {
      const pulled = await performXboxCloudSavePull(
        {
          accountId,
          gameId: game.id,
          containerPath: payload?.containerPath || null,
          manualSourcePath: payload?.manualSourcePath || null,
          selectedSavePaths: payload?.selectedSavePaths,
        },
        sendPipelineStatus
      );
      rawBackupPath = pulled.backupPath;
      rawBackupName = pulled.backupName;
      sourcePathUsed = pulled.sourcePath;
      entriesToWrite = pulled.files.map((f) => ({
        relativePath: f.relativePath,
        kind: 'file',
        data: f.data,
      }));
      if (entriesToWrite.length === 0) {
        throw new Error('Pulled save source contained no writable files.');
      }
    }

    // 2. Detect reference save inside destination profile folder
    const inspection = inspectPortFolder(targetRoot);
    const referenceUsed =
      (typeof payload?.referenceUsed === 'string' && payload.referenceUsed.trim()) ||
      inspection.recommendedReference?.name ||
      'none';

    // Validate all destination paths before touching disk
    const validatedEntries = entriesToWrite.map((entry) => {
      const fullPath = sanitizeRelativeTargetPath(targetRoot, entry?.relativePath);
      return {
        relativePath: String(entry.relativePath),
        fullPath,
        kind: entry.kind === 'empty-dir' ? 'empty-dir' : 'file',
        data: entry.data,
      };
    });

    sendPipelineStatus({
      step: 4,
      totalSteps: 4,
      phase: 'placing',
      message: `Backing up destination and placing save into "${profile.name}"...`,
    });

    // 3. Always create a pre-overwrite timestamped backup of the destination port folder
    const destBackup = await backupExistingFolderContents(
      targetRoot,
      profile.name,
      payload?.backupZipBytes || null
    );

    // 4. Write converted files atomically (.tmp -> verify non-zero size -> rename)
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
      const tmpPath = `${entry.fullPath}.sb_tmp_${process.pid}_${Date.now()}_${fileCount}`;
      try {
        fs.writeFileSync(tmpPath, buf);
        const tmpStat = fs.statSync(tmpPath);
        if (buf.byteLength > 0 && (tmpStat.size <= 0 || tmpStat.size !== buf.byteLength)) {
          throw new Error(`Atomic write verification failed for ${entry.relativePath}`);
        }
        fs.renameSync(tmpPath, entry.fullPath);
      } catch (err) {
        try {
          fs.rmSync(tmpPath, { force: true });
        } catch {
          // ignore cleanup failure
        }
        throw err;
      }
      fileCount += 1;
      totalBytes += buf.byteLength;
    }

    const timestamp = new Date().toISOString();
    const nextProfiles = cfg.portProfiles.map((p) =>
      p.id === portProfileId ? { ...p, lastUsedAt: timestamp } : p
    );
    const saved = saveConfig({
      portProfiles: nextProfiles,
      activePortProfileId: portProfileId,
      selectedXboxAccountId: accountId,
      selectedGameId: game.id,
    });

    log(
      `Xbox-to-Port pipeline complete | game=${game.id} | account=${accountId || 'manual'} | source=${sourcePathUsed || 'unknown'} | dest="${profile.name}" (${targetRoot}) | ref=${referenceUsed} | files=${fileCount} bytes=${totalBytes} | rawBackup=${rawBackupPath || 'none'} | destBackup=${destBackup?.backupPath || 'none (empty folder)'}`
    );

    sendPipelineStatus({
      step: 4,
      totalSteps: 4,
      phase: 'done',
      message: `Placed ${fileCount} file(s) into "${profile.name}".`,
    });

    return {
      success: true,
      backupPath: destBackup?.backupPath || rawBackupPath || null,
      backupName: destBackup?.backupName || null,
      backupKind: destBackup?.kind || null,
      rawBackupPath,
      rawBackupName,
      destinationPath: targetRoot,
      profileName: profile.name,
      profiles: saved.portProfiles,
      referenceUsed,
      fileCount,
      totalBytes,
      sourcePath: sourcePathUsed,
      timestamp,
    };
  });

  ipcMain.handle('sb:check-for-updates', async () => {
    const currentRaw = getRawAppVersion();
    const currentTag = getAppVersionTag();
    const versionSource = getVersionSource();
    const executablePath = getRunningExecutablePath();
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
      });

      log(
        `Checked updates: current=${currentTag} (source=${versionSource}), latest=${latestTag || 'none'}, hasUpdate=${hasUpdate}, exe=${executablePath}, asset=${asset?.name || 'none'}${assetWarning ? `, warning=${assetWarning}` : ''}`
      );

      return {
        ok: true,
        currentVersion: currentTag,
        latestVersion: latestTag || currentTag,
        hasUpdate,
        versionSource,
        executablePath,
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

    const assetLower = assetName.toLowerCase();
    if (!assetLower.endsWith('.exe') || !assetLower.includes('setup')) {
      const msg = `Refused unsupported update asset "${assetName}". Only SaveBridgeVI-Setup.exe NSIS installers are accepted.`;
      log(msg);
      throw new Error(msg);
    }

    const oldVersionTag = getAppVersionTag();
    const targetExe = getRunningExecutablePath();
    log(
      `Downloaded installer asset: ${dlPath} (${dlStat.size} bytes) | oldVersion=${oldVersionTag} | targetVersion=${targetTag || 'unknown'} | targetExe=${targetExe}`
    );

    if (!app.isPackaged) {
      sendStatus({
        phase: 'done',
        message: `Dev mode: downloaded installer to ${dlPath}`,
        progress: 100,
      });
      return { ok: true, mode: 'dev', path: dlPath };
    }

    // Record the newly installed release tag in config.json right before launching the updater
    if (targetTag) {
      saveConfig({ lastInstalledTag: targetTag });
      log(`Recorded lastInstalledTag=${targetTag} in ${CONFIG_FILE}`);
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
      '  [Parameter(Mandatory=$true)][string]$LogPath',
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
      'Write-SwapLog "Installer update started: oldPid=$OldPid expectedTag=$ExpectedTag targetExe=$TargetExe downloadPath=$DownloadPath"',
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
      '# 1. Wait for exiting Electron PID and any running SaveBridge.exe / SaveBridgeVI.exe processes',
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
      '# 2. Pause so Windows releases file locks before NSIS runs',
      'Start-Sleep -Seconds 1',
      '',
      '# 3. Run NSIS SaveBridgeVI-Setup.exe silently in place (/S) and wait for completion',
      '$exitCode = -1',
      'try {',
      '  Write-SwapLog "Running NSIS installer silently: $DownloadPath /S"',
      "  $proc = Start-Process -FilePath $DownloadPath -ArgumentList '/S' -Wait -PassThru -ErrorAction Stop",
      '  $exitCode = $proc.ExitCode',
      '  Write-SwapLog "NSIS installer finished with exit code $exitCode"',
      '} catch {',
      '  Write-SwapLog "ERROR: NSIS installer launch failed: $($_.Exception.Message)"',
      '  exit 1',
      '}',
      '',
      'if ($exitCode -ne 0) {',
      '  Write-SwapLog "ERROR: NSIS installer failed with exit code $exitCode. Installer kept at $DownloadPath"',
      '  exit $exitCode',
      '}',
      '',
      'if (Test-Path -LiteralPath $staleMarker) {',
      '  Remove-Item -LiteralPath $staleMarker -Force -ErrorAction SilentlyContinue',
      '}',
      '',
      '# 4. Resolve installed executable (prefer SaveBridgeVI.exe inside install folder)',
      'Start-Sleep -Milliseconds 500',
      '$launchExe = $TargetExe',
      " $candidateInTargetDir = if ($targetDir) { Join-Path $targetDir 'SaveBridgeVI.exe' } else { $null }",
      " $defaultInstallExe = if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'Programs\\SaveBridgeVI\\SaveBridgeVI.exe' } else { $null }",
      'if ($candidateInTargetDir -and (Test-Path -LiteralPath $candidateInTargetDir)) {',
      '  $launchExe = $candidateInTargetDir',
      '} elseif ($defaultInstallExe -and (Test-Path -LiteralPath $defaultInstallExe)) {',
      '  $launchExe = $defaultInstallExe',
      '} elseif (-not (Test-Path -LiteralPath $launchExe)) {',
      '  Write-SwapLog "ERROR: Installed executable not found after NSIS setup (checked $TargetExe and $defaultInstallExe)"',
      '  exit 2',
      '}',
      '',
      '$launchDir = Split-Path -Parent $launchExe',
      'Update-SaveBridgeShortcuts -NewTarget $launchExe',
      '',
      '# 5. Relaunch the installed executable from its own folder',
      'try {',
      '  Start-Process -FilePath $launchExe -WorkingDirectory $launchDir -ErrorAction Stop',
      '  Write-SwapLog "Relaunched OK: $launchExe (cwd=$launchDir)"',
      '} catch {',
      '  Write-SwapLog "ERROR: Relaunch failed for $launchExe`: $($_.Exception.Message)"',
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
      message: 'Running SaveBridgeVI-Setup.exe silently and restarting...',
      progress: 100,
    });
    log(
      `Launching hidden PowerShell NSIS updater: ${scriptPath} | oldPid=${pid} | oldVersion=${oldVersionTag} | expectedTag=${targetTag || 'unknown'} | installer=${dlPath} -> targetExe=${targetExe} (cwd=${targetExeDir}, preserving ${DATA_DIR})`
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
        dlPath,
        '-TargetExe',
        targetExe,
        '-ExpectedTag',
        targetTag || 'unknown',
        '-LogPath',
        LOG_FILE,
      ],
      {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      }
    );
    updater.unref();
    setTimeout(() => app.quit(), 400);
    return { ok: true, mode: 'installer', targetExe };
  });
}

function createMainWindow() {
  ensureDataDirs();
  reconcileLastInstalledTag();
  log(
    `Starting ${APP_NAME} ${getAppVersionTag()} (source=${getVersionSource()}, packaged=${app.isPackaged}, exe=${getRunningExecutablePath()})`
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
