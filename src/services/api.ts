import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type {
  AppSettings,
  Comic,
  ComicStatus,
  ImportReport,
  Library,
  LibraryBrowseResult,
  SavedPanel,
  ScanReport,
  StatsSummary,
} from "../types/models";

// Resolves Tauri v2's custom protocol origin automatically per OS:
// Linux/macOS -> "panelbox://localhost", Windows WebView2 -> "http://panelbox.localhost"
function getPanelboxOrigin(): string {
  try {
    return convertFileSrc("", "panelbox").replace(/\/+$/, "");
  } catch {
    return "panelbox://localhost";
  }
}

export function thumbUrl(comicId: number, cacheBust?: number): string {
  const base = `${getPanelboxOrigin()}/thumb/${comicId}`;
  return cacheBust ? `${base}?v=${cacheBust}` : base;
}

export function pageUrl(comicId: number, pageIndex: number): string {
  return `${getPanelboxOrigin()}/page/${comicId}/${pageIndex}`;
}

export function savedPanelUrl(panelId: number): string {
  return `${getPanelboxOrigin()}/panel/${panelId}`;
}

export function libraryBgUrl(libraryId: number, cacheBust?: number): string {
  const base = `${getPanelboxOrigin()}/library-bg/${libraryId}`;
  return cacheBust ? `${base}?v=${cacheBust}` : base;
}

export function singleIssueBgUrl(cacheBust?: number): string {
  const base = `${getPanelboxOrigin()}/single-issue-bg`;
  return cacheBust ? `${base}?v=${cacheBust}` : base;
}

export const api = {
  // Libraries
  listLibraries: () => invoke<Library[]>("list_libraries"),
  addLibrary: (name: string, path: string, backgroundImage?: string | null) =>
    invoke<Library>("add_library", {
      name,
      path,
      backgroundImage: backgroundImage || null,
    }),
  renameLibrary: (id: number, name: string) =>
    invoke<void>("rename_library", { id, name }),
  setLibraryBackground: (id: number, backgroundImage: string | null) =>
    invoke<void>("set_library_background", { id, backgroundImage }),
  deleteLibrary: (id: number) => invoke<void>("delete_library", { id }),
  scanLibrary: (id: number) => invoke<ScanReport>("scan_library", { id }),
  browseLibrary: (
    libraryId: number,
    subpath: string,
    search: string,
    statusFilter: string
  ) =>
    invoke<LibraryBrowseResult>("browse_library", {
      libraryId,
      subpath,
      search,
      statusFilter,
    }),

  // Single Issues & Favorites
  listSingleIssues: (search: string, statusFilter: string) =>
    invoke<Comic[]>("list_single_issues", { search, statusFilter }),
  listFavorites: (search: string, statusFilter: string) =>
    invoke<Comic[]>("list_favorites", { search, statusFilter }),
  toggleFavorite: (comicId: number) =>
    invoke<Comic>("toggle_favorite", { comicId }),
  openSingleIssue: (filePath: string) =>
    invoke<Comic>("open_single_issue", { filePath }),
  removeSingleIssue: (comicId: number) =>
    invoke<void>("remove_single_issue", { comicId }),

  // Reader & Progress
  openComic: (comicId: number) => invoke<Comic>("open_comic", { comicId }),
  updateReadingProgress: (
    comicId: number,
    currentPage: number,
    pageCount?: number
  ) =>
    invoke<Comic>("update_reading_progress", {
      comicId,
      currentPage,
      pageCount: pageCount ?? null,
    }),
  setComicStatus: (comicId: number, status: ComicStatus) =>
    invoke<Comic>("set_comic_status", { comicId, status }),
  getPdfData: (comicId: number) =>
    invoke<ArrayBuffer>("get_pdf_data", { comicId }),
  cachePdfThumbnail: (comicId: number, pngBase64: string) =>
    invoke<void>("cache_pdf_thumbnail", { comicId, pngBase64 }),

  // Panel Capture
  listPanelSubfolders: () => invoke<string[]>("list_panel_subfolders"),
  saveArchivePanel: (params: {
    comicId: number;
    pageIndex: number;
    x: number;
    y: number;
    width: number;
    height: number;
    subfolder: string;
    label: string;
    customBaseDir?: string;
  }) =>
    invoke<SavedPanel>("save_archive_panel", {
      ...params,
      customBaseDir: params.customBaseDir || null,
    }),
  savePdfPanel: (params: {
    comicId: number;
    pageNumber: number;
    pngBase64: string;
    subfolder: string;
    label: string;
    customBaseDir?: string;
  }) =>
    invoke<SavedPanel>("save_pdf_panel", {
      ...params,
      customBaseDir: params.customBaseDir || null,
    }),
  listSavedPanels: () => invoke<SavedPanel[]>("list_saved_panels"),
  deleteSavedPanel: (panelId: number, deleteFile: boolean) =>
    invoke<void>("delete_saved_panel", { panelId, deleteFile }),

  // Settings, Stats & Backup
  getSettings: () => invoke<AppSettings>("get_settings"),
  updateSettings: (settings: AppSettings) =>
    invoke<AppSettings>("update_settings", { settings }),
  getStatsSummary: () => invoke<StatsSummary>("get_stats_summary"),
  exportBackupJson: (destPath: string) =>
    invoke<string>("export_backup_json", { destPath }),
  importBackupJson: (srcPath: string) =>
    invoke<ImportReport>("import_backup_json", { srcPath }),
};
