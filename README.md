# SaveBridge

**SaveBridge** is a standalone Windows desktop utility for bidirectional save conversion between [Save Garage](https://github.com/NotHGM/save-garage) slot folders and `Name~hash\v#\` game port container folders. All processing runs locally on your PC with no setup, installer, or internet connection required.

> [!IMPORTANT]
> **Always back up your original save files before converting or overwriting anything.** Keep an untouched copy of both your Save Garage export and your game port's save folder so you can restore at any time.

---

## Key Features

- **Two-Way Mode** — Switch seamlessly between two conversion directions without losing loaded folders:
  - **`Save Garage -> Port`** — Converts unpacked Save Garage slots (`editable\0000-Player`, `0001-SARC0000`, `0002-SARC0015`, `0003-SettingsProfileSettings`, etc.) into compatible `Name~hash\v#\` containers with extensionless `0` (save data) and `1` (save header) files, preserving reference `blobs` and `manifest` data when supplied.
  - **`Port -> Save Garage`** — Unpacks existing `Name~hash\v#\` port containers (automatically picking the highest `v#` version subfolder), strips `~hash` and `v#` wrappers, renames `0` and `1` back to `0000-Save Game Data` and `0001-Save Game Header`, and excludes `manifest` and `blobs` from the exported `editable\` folder.
- **Mapping** — Review source-to-target folder names, pick or override `v#` versions, match against an optional reference folder, toggle which individual slots to include, and catch missing files or unusual byte sizes before exporting.
- **Output Tree** — Preview the exact folder hierarchy that will be written (with optional root folder / `editable\` wrapping), then export as a `.zip` archive or write directly to a target folder.
- **Inspector** — Inspect `manifest` contents (JSON text/sync diff or read-only binary hex dump with uint32 size offset checks), `blobs` files or directories, exact byte sizes, CRC32/SHA-256 digests, and magic byte signatures for `0` and `1` in both modes.

---

## Why This Matters for Unofficial PC Ports

Save editors like **[Save Garage](https://github.com/NotHGM/save-garage)** work with human-readable unpacked slot folders and numbered files:

```text
editable\
├── 0000-Player\
│   ├── 0000-Save Game Data
│   └── 0001-Save Game Header
├── 0001-SARC0000\
├── 0002-SARC0015\
└── 0003-SettingsProfileSettings\
```

Unofficial PC ports, however, expect raw container folders named with `~hash` suffixes, versioned subfolders (`v12`, `v28`, `v136`, etc.), extensionless `0` and `1` payloads, and accompanying `manifest` and `blobs` files:

```text
Player~333dc56ddffd8ea0\
└── v12\
    ├── 0
    ├── 1
    ├── blobs
    └── manifest
```

Converting manually between these layouts makes it easy to misplace files, accidentally attach file extensions to `0` or `1`, pick the wrong `v#` version folder, or overwrite a required `manifest` or `blobs` file—leading to unrecognized or corrupted saves. SaveBridge automates the exact folder layout, version selection, filename mapping, and validation checks in both directions.

---

## Download & Launch (No Setup Required)

1. Open this repository's **Releases** page on GitHub and download either:
   - **`SaveBridgeVI-Setup.exe`** *(recommended installer)* — installs per-user to `%LOCALAPPDATA%\Programs\SaveBridgeVI` with **no admin rights required**, creates Start Menu and optional Desktop shortcuts, and keeps your backups/settings safely inside `%LOCALAPPDATA%\SaveBridgeVI\`.
   - **`SaveBridge-v1.0.0-portable.exe`** *(standalone portable build)* — run directly without installing.
   - To try newer builds before a tagged release is published, open the **Actions** tab, select the latest successful **Build Windows EXE** workflow run, and download **SaveBridge-Windows-x64** from **Artifacts**. Actions artifacts download as a `.zip` archive—**extract the `.zip` first** using File Explorer (**Extract All...**) or 7-Zip to get the `.exe` files. Do not run an executable from inside the unextracted `.zip`.
2. Double-click **`SaveBridgeVI-Setup.exe`** (or **`SaveBridge-v1.0.0-portable.exe`**) to launch SaveBridge immediately—no Node.js or extra runtimes needed.
3. Click **Check for Updates** inside the app to check `Prongol-US/Save-Bridge-VI` for newer releases, install updates cleanly, and preserve all backups and config in `%LOCALAPPDATA%\SaveBridgeVI\`.

> [!NOTE]
> **Windows SmartScreen notice:** Because builds are unsigned, Windows may display *"Windows protected your PC"* / *"Unknown publisher"* the first time you launch the app. Click **More info**, then **Run anyway** if you downloaded it directly from this repository.

---

## Quick Usage

### Save Garage → Port
1. Leave the mode toggle set to **Save Garage → Port**.
2. Drop your Save Garage `editable` folder (or individual `000X-...` slot folders) into **01. Save Garage Source**.
3. *(Recommended)* Drop your game port's existing save root folder into **02. Reference Port Folder (Optional)** so SaveBridge automatically matches `~hash` names, selects the highest `v#` folder, and preserves `blobs` and `manifest`.
4. Verify slot sizes and warnings in **Mapping**, inspect `manifest` / `blobs` in **Inspector** if needed, then preview and export from **Output Tree** or click **Export .ZIP**.
5. Extract the exported `.zip` and copy the `Name~hash` folders over your backed-up port save directory.

### Port → Save Garage
1. Switch the mode toggle to **Port → Save Garage**.
2. Drop your port save root folder (or individual `Name~hash` folders) into **01. Port Save Source**.
3. *(Optional)* Drop an existing Save Garage `editable` folder into **02. Output Format / Optional Reference Save Garage Folder** to match original `000X-Name` prefixes.
4. Select which slots to include, review any missing `v#`, `0`, or `1` warnings, and optionally inspect the port's `manifest` and `blobs` in **Inspector** before exporting.
5. Export `savegarage-editable-export.zip` (wrapped in `editable\` by default), extract it, and open the folder in [Save Garage](https://github.com/NotHGM/save-garage).

---

## Related Tools

- **[Save Garage](https://github.com/NotHGM/save-garage)** — Editor for inspecting and modifying unpacked Xbox cloud save slots.
