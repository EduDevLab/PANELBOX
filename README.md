# Panelbox

A fast, minimalist dark-mode desktop comic reader & panel collector built with **Tauri v2**, **React**, **TypeScript**, and **Rust**.

## Features

- **Multi-folder Libraries with Custom Names**: Add any local folder and give it your own display name, independent of the directory name on disk.
- **Recursive Series & Folder Browsing**: Navigate nested subfolders/arcs with breadcrumbs, cover previews, status filters, and instant search.
- **Standalone Single Issues**: Open loose `.cbz`, `.cbr`, `.cb7`, or `.pdf` files via `Ctrl+O` or drag-and-drop without adding a library folder.
- **Smooth Single-Page Reader**:
  - Fit Width (`W`) and Fit Height (`F`)
  - Cursor-anchored zoom with `Ctrl + Mouse Wheel` (25%–500%) and drag-to-pan
  - Page preloading and native `panelbox://` streaming protocol
  - High-DPI PDF rendering via `pdfjs-dist`
- **Lossless Panel Capture (`C`)**: Drag a selection over any comic panel to crop directly from the original full-resolution source image (or 3x DPI PDF render) and save via a quick popover into your chosen folder/subfolder.
- **Stats & Full JSON Backup/Migration**: Track reading progress across all libraries and export/import a complete portable JSON backup (settings, libraries, reading progress, stats, and saved panels) before formatting or migrating systems.

## Development

```bash
# Run Panelbox in development mode
npm run tauri dev

# Build production desktop bundle
npm run tauri build
```
