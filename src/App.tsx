import { useEffect, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { FileUp } from "lucide-react";
import { useAppStore } from "./stores/useAppStore";
import { Sidebar } from "./features/library/Sidebar";
import { LibraryView } from "./features/library/LibraryView";
import { SingleIssuesView } from "./features/library/SingleIssuesView";
import { FavoritesView } from "./features/favorites/FavoritesView";
import { ComicReader } from "./features/reader/ComicReader";
import { SavedPanelsView } from "./features/panel-capture/SavedPanelsView";
import { StatsBackupView } from "./features/stats/StatsBackupView";
import { SettingsView } from "./features/settings/SettingsView";
import { ToastContainer } from "./components/ToastContainer";

export default function App() {
  const init = useAppStore((s) => s.init);
  const view = useAppStore((s) => s.view);
  const activeComic = useAppStore((s) => s.activeComic);
  const openSingleIssueFile = useAppStore((s) => s.openSingleIssueFile);
  const isLoadingInit = useAppStore((s) => s.isLoadingInit);

  const [isDraggingFile, setIsDraggingFile] = useState(false);

  useEffect(() => {
    void init();
  }, [init]);

  // Global Ctrl+O shortcut to open a Single Issue
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o") {
        e.preventDefault();
        void openSingleIssueFile();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openSingleIssueFile]);

  // Native Tauri v2 Drag & Drop for opening standalone comic files
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    const setup = async () => {
      try {
        unlisten = await getCurrentWebview().onDragDropEvent((event) => {
          if (event.payload.type === "over" || event.payload.type === "enter") {
            setIsDraggingFile(true);
          } else if (event.payload.type === "drop") {
            setIsDraggingFile(false);
            const firstPath = event.payload.paths[0];
            if (firstPath) {
              void openSingleIssueFile(firstPath);
            }
          } else {
            setIsDraggingFile(false);
          }
        });
      } catch {
        // Ignore when running outside Tauri webview (e.g. plain browser dev preview)
      }
    };
    void setup();
    return () => {
      if (unlisten) unlisten();
    };
  }, [openSingleIssueFile]);

  if (isLoadingInit) {
    return (
      <div className="h-screen w-screen bg-[#09090b] flex items-center justify-center">
        <div className="w-7 h-7 rounded-full border-2 border-zinc-800 border-t-accent animate-spin" />
      </div>
    );
  }

  return (
    <div className="h-screen w-screen bg-[#09090b] text-zinc-100 flex overflow-hidden relative">
      <Sidebar />

      <main className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {view.type === "library" && (
          <LibraryView libraryId={view.libraryId} subpath={view.subpath} />
        )}
        {view.type === "single-issues" && <SingleIssuesView />}
        {view.type === "favorites" && <FavoritesView />}
        {view.type === "panels" && <SavedPanelsView />}
        {view.type === "stats" && <StatsBackupView />}
        {view.type === "settings" && <SettingsView />}
      </main>

      {activeComic && <ComicReader comic={activeComic} />}

      {/* Drag & drop overlay */}
      {isDraggingFile && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm border-2 border-dashed border-accent m-3 rounded-2xl flex flex-col items-center justify-center pointer-events-none">
          <FileUp className="w-12 h-12 text-accent-text mb-3" />
          <p className="text-base font-semibold text-white">
            Drop comic to open as Single Issue
          </p>
          <p className="text-xs text-zinc-400 mt-1">
            Supports .cbz, .cbr, .cb7, and .pdf
          </p>
        </div>
      )}

      <ToastContainer />
    </div>
  );
}
