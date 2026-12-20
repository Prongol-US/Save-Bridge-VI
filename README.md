# SaveBridge

Two-way Xbox cloud / Save Garage save converter (`Save Garage -> Port` and `Port -> Save Garage`). All file conversion runs locally inside the app with no server uploads.

## Download a Windows `.exe` via GitHub Actions (No Local Tools Needed)

1. **Create a GitHub repository** on [github.com](https://github.com/new) (empty repository — no README or `.gitignore` needed).
2. **Push this project to the `main` branch** (either by uploading the project files via GitHub, using GitHub Desktop, or running):
   ```bash
   git init
   git add .
   git commit -m "Initial SaveBridge commit"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
   git push -u origin main
   ```
3. **Wait for the build to finish:**
   - Open your repository on GitHub and click the **Actions** tab.
   - Click the **Build Windows EXE** workflow run (it starts automatically on every push to `main`, or click **Run workflow** to trigger it manually).
4. **Download the `.exe`:**
   - Once the workflow shows a green checkmark, open the completed run.
   - Scroll to the **Artifacts** section at the bottom and download **SaveBridge-Windows-x64**.
   - Extract the downloaded zip to get the standalone portable `SaveBridge-v1.0.0-portable.exe`.

> **Note:** The executable is unsigned, so Windows SmartScreen may show an "Unknown publisher" notice on first launch. Click **More info → Run anyway** if you built it from your own repository.

## Local Desktop Build (Optional)

If you have Node.js 22+ installed locally:

```bash
npm install
npm run dist:win
```

The portable Windows executable will be written to the `release/` folder.
