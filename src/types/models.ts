export type ComicFormat = "cbz" | "cbr" | "cb7" | "pdf";
export type ComicStatus = "unread" | "reading" | "completed";
export type FitMode = "fit-width" | "fit-height";

export interface Library {
  id: number;
  name: string;
  path: string;
  backgroundImage: string | null;
  createdAt: string;
  lastScannedAt: string | null;
  comicCount: number;
  completedCount: number;
}

export interface Comic {
  id: number;
  libraryId: number | null;
  filePath: string;
  relativeDir: string;
  title: string;
  format: ComicFormat;
  pageCount: number;
  currentPage: number;
  status: ComicStatus;
  isFavorite: boolean;
  fileSize: number;
  lastReadAt: string | null;
  createdAt: string;
}

export interface FolderItem {
  name: string;
  relativePath: string;
  comicCount: number;
  completedCount: number;
  coverComicId: number | null;
}

export interface LibraryBrowseResult {
  folders: FolderItem[];
  comics: Comic[];
}

export interface SavedPanel {
  id: number;
  comicId: number | null;
  comicTitle: string;
  pageNumber: number;
  filePath: string;
  subfolder: string;
  label: string;
  createdAt: string;
}

export interface AppSettings {
  panelsBaseDir: string;
  defaultFitMode: FitMode;
  gridZoom: number;
  singleIssueBgImage: string;
  readerBgBlur: number;
  accentColor: string;
}

export interface LibraryStat {
  libraryId: number | null;
  libraryName: string;
  total: number;
  completed: number;
  reading: number;
  unread: number;
  completionPercent: number;
}

export interface StatsSummary {
  totalComics: number;
  completedComics: number;
  readingComics: number;
  unreadComics: number;
  overallCompletionPercent: number;
  totalSavedPanels: number;
  totalFavorites: number;
  byLibrary: LibraryStat[];
}

export interface ImportReport {
  comicsMatchedNow: number;
  comicsQueuedForFutureScan: number;
  favoritesRestored: number;
  settingsRestored: boolean;
}

export interface ScanReport {
  libraryId: number;
  comicsFound: number;
  comicsRemoved: number;
}

export interface NormalizedCropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
