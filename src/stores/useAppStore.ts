import { create } from "zustand";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { api } from "../services/api";
import type { AppSettings, Comic, Library } from "../types/models";
import { applyAccentColor } from "../utils/theme";

export type MainView =
  | { type: "library"; libraryId: number; subpath: string }
  | { type: "single-issues" }
  | { type: "favorites" }
  | { type: "panels" }
  | { type: "stats" }
  | { type: "settings" };

export interface ToastItem {
  id: number;
  message: string;
  kind: "success" | "error" | "info";
}

interface AppStoreState {
  libraries: Library[];
  settings: AppSettings;
  view: MainView;
  activeComic: Comic | null;
  thumbBust: number;
  bgBust: number;
  toasts: ToastItem[];
  isLoadingInit: boolean;

  init: () => Promise<void>;
  refreshLibraries: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  setGridZoom: (zoom: number) => void;
  setAccentColor: (hex: string) => void;
  setView: (view: MainView) => void;
  setLibrarySubpath: (subpath: string) => void;
  openComicById: (comicId: number) => Promise<void>;
  openSingleIssueFile: (filePath?: string) => Promise<void>;
  closeReader: () => void;
  updateActiveComic: (comic: Comic) => void;
  bumpThumbBust: () => void;
  bumpBgBust: () => void;
  notify: (message: string, kind?: ToastItem["kind"]) => void;
  dismissToast: (id: number) => void;
}

let nextToastId = 1;
let settingsSaveTimer: number | null = null;

function persistSettingsDebounced(getSettings: () => AppSettings) {
  if (settingsSaveTimer !== null) {
    window.clearTimeout(settingsSaveTimer);
  }
  settingsSaveTimer = window.setTimeout(() => {
    void api.updateSettings(getSettings()).catch(() => {});
  }, 250);
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  libraries: [],
  settings: {
    panelsBaseDir: "",
    defaultFitMode: "fit-width",
    gridZoom: 100,
    singleIssueBgImage: "",
    readerBgBlur: 20,
    accentColor: "#3b82f6",
  },
  view: { type: "single-issues" },
  activeComic: null,
  thumbBust: 1,
  bgBust: 1,
  toasts: [],
  isLoadingInit: true,

  init: async () => {
    try {
      const [libraries, settings] = await Promise.all([
        api.listLibraries(),
        api.getSettings(),
      ]);
      applyAccentColor(settings.accentColor);
      const initialView: MainView =
        libraries.length > 0
          ? { type: "library", libraryId: libraries[0].id, subpath: "" }
          : { type: "single-issues" };
      set({ libraries, settings, view: initialView, isLoadingInit: false });
    } catch (err) {
      applyAccentColor("#3b82f6");
      set({ isLoadingInit: false });
      get().notify(`Failed to initialize: ${String(err)}`, "error");
    }
  },

  refreshLibraries: async () => {
    try {
      const libraries = await api.listLibraries();
      set({ libraries });
    } catch (err) {
      get().notify(`Failed to load libraries: ${String(err)}`, "error");
    }
  },

  refreshSettings: async () => {
    try {
      const settings = await api.getSettings();
      applyAccentColor(settings.accentColor);
      set({ settings });
    } catch (err) {
      get().notify(`Failed to load settings: ${String(err)}`, "error");
    }
  },

  setGridZoom: (rawZoom: number) => {
    const clamped = Math.max(50, Math.min(200, Math.round(rawZoom)));
    const nextSettings = { ...get().settings, gridZoom: clamped };
    set({ settings: nextSettings });
    persistSettingsDebounced(() => get().settings);
  },

  setAccentColor: (hex: string) => {
    applyAccentColor(hex);
    const nextSettings = { ...get().settings, accentColor: hex };
    set({ settings: nextSettings });
    persistSettingsDebounced(() => get().settings);
  },

  setView: (view) => set({ view }),

  setLibrarySubpath: (subpath) => {
    const current = get().view;
    if (current.type === "library") {
      set({ view: { ...current, subpath } });
    }
  },

  openComicById: async (comicId) => {
    try {
      const comic = await api.openComic(comicId);
      set({ activeComic: comic });
    } catch (err) {
      get().notify(`Could not open comic: ${String(err)}`, "error");
    }
  },

  openSingleIssueFile: async (providedPath) => {
    try {
      let targetPath = providedPath;
      if (!targetPath) {
        const selected = await openDialog({
          multiple: false,
          directory: false,
          title: "Open Comic File",
          filters: [
            {
              name: "Comics",
              extensions: ["cbz", "cbr", "cb7", "pdf", "zip", "rar", "7z"],
            },
          ],
        });
        if (!selected || typeof selected !== "string") return;
        targetPath = selected;
      }
      const comic = await api.openSingleIssue(targetPath);
      set({ activeComic: comic });
      await get().refreshLibraries();
    } catch (err) {
      get().notify(`Could not open file: ${String(err)}`, "error");
    }
  },

  closeReader: () => {
    set({ activeComic: null });
    void get().refreshLibraries();
  },

  updateActiveComic: (comic) => set({ activeComic: comic }),

  bumpThumbBust: () => set((s) => ({ thumbBust: s.thumbBust + 1 })),

  bumpBgBust: () => set((s) => ({ bgBust: s.bgBust + 1 })),

  notify: (message, kind = "info") => {
    const id = nextToastId++;
    set((s) => ({ toasts: [...s.toasts, { id, message, kind }] }));
    window.setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3600);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
