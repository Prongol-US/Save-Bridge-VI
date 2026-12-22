import { app, BrowserWindow, ipcMain, shell } from 'electron';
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

// Single source of truth: strictly read the running version from Electron (package.json)
function getRawAppVersion() {
  return String(app.getVersion() || '').replace(/^[vV]+/, '').trim();
}

function getAppVersionTag() {
  const raw = getRawAppVersion();
  return raw ? `v${raw}` : '';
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

function loadConfig() {
  ensureDataDirs();
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
      return {
        last_backup: typeof parsed.last_backup === 'string' ? parsed.last_backup : null,
        auto_backup: typeof parsed.auto_backup === 'boolean' ? parsed.auto_backup : true,
      };
    } catch {
      // Fall through to recreate default
    }
  }
  const defaults = { last_backup: null, auto_backup: true };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(defaults, null, 2), 'utf-8');
  return defaults;
}

function saveConfig(patch) {
  const current = loadConfig();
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
  };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2), 'utf-8');
  return next;
}

function sanitizeFileName(name, fallback = 'export') {
  const base = path.basename(String(name || fallback)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return base || fallback;
}

function parseVersion(tag) {
  const clean = String(tag || '').replace(/^[vV]+/, '').split('-')[0];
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

function pickBestReleaseAsset(assets) {
  if (!Array.isArray(assets)) return null;

  // 1. Prefer portable executable asset
  const portableExe = assets.find((a) => {
    const n = String(a?.name || '').toLowerCase();
    return n.includes('portable') && !n.includes('setup') && n.endsWith('.exe');
  });
  if (portableExe) return portableExe;

  // 2. Next prefer any non-setup .exe
  const nonSetupExe = assets.find((a) => {
    const n = String(a?.name || '').toLowerCase();
    return !n.includes('setup') && n.endsWith('.exe');
  });
  if (nonSetupExe) return nonSetupExe;

  // 3. Next prefer a .zip update archive
  const zipAsset = assets.find((a) => String(a?.name || '').toLowerCase().endsWith('.zip'));
  if (zipAsset) return zipAsset;

  // 4. Only fall back to *Setup*.exe when no portable .exe or .zip exists
  const setupExe = assets.find((a) => {
    const n = String(a?.name || '').toLowerCase();
    return n.includes('setup') && n.endsWith('.exe');
  });
  return setupExe || null;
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

  ipcMain.handle('sb:get-app-info', () => ({
    name: APP_NAME,
    version: getAppVersionTag(),
    rawVersion: getRawAppVersion(),
    dataDir: DATA_DIR,
    backupsDir: BACKUPS_DIR,
    configFile: CONFIG_FILE,
    logFile: LOG_FILE,
    githubRepo: GITHUB_REPO,
    releasesUrl: `https://github.com/${GITHUB_REPO}/releases/latest`,
    isPackaged: app.isPackaged,
  }));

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

  ipcMain.handle('sb:check-for-updates', async () => {
    const currentRaw = getRawAppVersion();
    const currentTag = getAppVersionTag();
    try {
      const raw = await httpsRequestBuffer(RELEASES_API);
      const release = JSON.parse(raw.toString('utf-8'));
      const latestTag = String(release?.tag_name || '').trim();
      const releaseUrl = String(release?.html_url || `https://github.com/${GITHUB_REPO}/releases/latest`);
      const hasUpdate = Boolean(latestTag) && isNewerVersion(latestTag, currentRaw);
      const asset = pickBestReleaseAsset(release?.assets || []);

      log(`Checked updates: current=${currentTag}, latest=${latestTag || 'none'}, asset=${asset?.name || 'none'}`);

      return {
        ok: true,
        currentVersion: currentTag,
        latestVersion: latestTag || currentTag,
        hasUpdate,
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
        error: msg,
        releasesUrl: `https://github.com/${GITHUB_REPO}/releases/latest`,
      };
    }
  });

  ipcMain.handle('sb:download-and-apply-update', async (_event, payload) => {
    const downloadUrl = String(payload?.downloadUrl || '');
    const assetName = sanitizeFileName(payload?.assetName || 'update.exe', 'update.exe');

    if (!isAllowedGitHubUrl(downloadUrl)) {
      throw new Error('Invalid download URL. Only official GitHub HTTPS release assets are allowed.');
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

    log(`Downloaded update asset: ${dlPath}`);

    if (!app.isPackaged) {
      sendStatus({
        phase: 'done',
        message: `Dev mode: downloaded update to ${dlPath}`,
        progress: 100,
      });
      return { ok: true, mode: 'dev', path: dlPath };
    }

    // Release asset is a Setup.exe installer — launch silently and restart
    if (assetName.toLowerCase().includes('setup') && assetName.toLowerCase().endsWith('.exe')) {
      sendStatus({
        phase: 'installing',
        message: 'Launching SaveBridgeVI-Setup installer...',
        progress: 100,
      });
      log(`Launching silent installer update: ${dlPath}`);
      const child = spawn(
        dlPath,
        ['/SILENT', '/CLOSEAPPLICATIONS', '/RESTARTAPPLICATIONS'],
        { detached: true, stdio: 'ignore' }
      );
      child.unref();
      setTimeout(() => app.quit(), 400);
      return { ok: true, mode: 'installer' };
    }

    // Portable/standalone .exe or .zip swap after exit
    let newExe = dlPath;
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

    const currentExe = process.execPath;
    const pid = process.pid;
    const updaterBat = path.join(tmpDir, 'apply_update.bat');
    const batContent = [
      '@echo off',
      'setlocal',
      ':wait_exit',
      `tasklist /FI "PID eq ${pid}" 2>NUL | find /I "${pid}" >NUL`,
      'if "%ERRORLEVEL%"=="0" (',
      '    timeout /t 1 /nobreak >NUL',
      '    goto wait_exit',
      ')',
      'set RETRIES=0',
      ':copy_exe',
      `copy /Y "${newExe}" "${currentExe}" >NUL 2>&1`,
      'if errorlevel 1 (',
      '    set /a RETRIES+=1',
      '    if %RETRIES% LSS 15 (',
      '        timeout /t 1 /nobreak >NUL',
      '        goto copy_exe',
      '    )',
      ')',
      `start "" "${currentExe}"`,
      `rmdir /S /Q "${tmpDir}"`,
      '',
    ].join('\r\n');

    fs.writeFileSync(updaterBat, batContent, 'utf-8');
    sendStatus({ phase: 'installing', message: 'Swapping executable and restarting...', progress: 100 });
    log(`Applying portable exe swap: ${newExe} -> ${currentExe} (preserving ${DATA_DIR})`);

    const updater = spawn('cmd.exe', ['/c', updaterBat], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    updater.unref();
    setTimeout(() => app.quit(), 400);
    return { ok: true, mode: 'portable' };
  });
}

function createMainWindow() {
  ensureDataDirs();
  loadConfig();
  log(`Starting ${APP_NAME} ${getAppVersionTag()} (packaged=${app.isPackaged})`);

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
