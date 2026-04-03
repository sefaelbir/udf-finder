# UDF Finder

A fast desktop app for searching inside `.udf` files. Works as both a standalone web app (via Express) and a packaged Electron desktop app.

## Features

- Full-text search inside `.udf` files (zip-based format with `content.xml`)
- Turkish locale-aware search (handles İ/I, Ğ, Ş, etc.)
- Duplicate file detection (MD5 hash) with copy tracking
- Light / Dark / Auto theme
- Multilingual UI: 🇬🇧 English · 🇹🇷 Türkçe · 🇩🇪 Deutsch · 🇨🇳 中文
- Persistent settings (`~/.udf-finder.json`)
- Cross-platform: macOS, Windows, Linux

## Getting Started

### Web mode

```bash
npm install
npm start
# Open http://localhost:4444
```

### Electron desktop mode

```bash
npm install
npm run electron
```

## Building

```bash
# macOS DMG
npx electron-builder --mac

# Windows installer
npx electron-builder --win

# Linux AppImage
npx electron-builder --linux
```

## Installation Notes

### macOS — "App is damaged" warning
Because the app is not signed with an Apple Developer certificate, macOS Gatekeeper may block it. To open it anyway:

**Option 1** — Right-click the app → **Open** → click **Open** in the dialog.

**Option 2** — Run in Terminal after moving to Applications:
```bash
xattr -rd com.apple.quarantine "/Applications/UDF Finder.app"
```

### Windows — SmartScreen warning
Click **More info** → **Run anyway**.

## Usage

1. Click the 📁 folder button to select a directory to scan
2. Type a search term and press **Search** (or `Ctrl+K` / `Cmd+K` to focus)
3. Double-click a result to open it, right-click for more options
4. Open ⚙️ Settings to change theme or language

## Tech Stack

- [Express 5](https://expressjs.com/) + [EJS](https://ejs.co/) — server-side rendering
- [Electron](https://www.electronjs.org/) — desktop packaging
- [Lunr.js](https://lunrjs.com/) — full-text search index
- [AdmZip](https://github.com/cthackers/adm-zip) — reading `.udf` (zip) files
- [glob](https://github.com/isaacs/node-glob) — file discovery

## License

MIT — see [LICENSE](LICENSE)
