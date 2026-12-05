import { useCallback, useEffect, useState } from "react";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import {
  BookCheck,
  BookOpen,
  Crop,
  Download,
  Library as LibraryIcon,
  Star,
  Upload,
} from "lucide-react";
import { api } from "../../services/api";
import { useAppStore } from "../../stores/useAppStore";
import type { ImportReport, StatsSummary } from "../../types/models";

export function StatsBackupView() {
  const refreshLibraries = useAppStore((s) => s.refreshLibraries);
  const refreshSettings = useAppStore((s) => s.refreshSettings);
  const notify = useAppStore((s) => s.notify);

  const [stats, setStats] = useState<StatsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyExport, setBusyExport] = useState(false);
  const [busyImport, setBusyImport] = useState(false);
  const [lastImport, setLastImport] = useState<ImportReport | null>(null);

  const loadStats = useCallback(async () => {
    setLoading(true);
    try {
      const s = await api.getStatsSummary();
      setStats(s);
    } catch (err) {
      notify(`Failed to load statistics: ${String(err)}`, "error");
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const handleExportBackup = async () => {
    const today = new Date().toISOString().slice(0, 10);
    const dest = await saveDialog({
      title: "Export Panelbox Stats & Structure Backup (Path-Free JSON)",
      defaultPath: `panelbox-backup-${today}.json`,
      filters: [{ name: "JSON Backup", extensions: ["json"] }],
    });
    if (!dest) return;

    setBusyExport(true);
    try {
      await api.exportBackupJson(dest);
      notify(`Portable backup exported to ${dest}`, "success");
    } catch (err) {
      notify(`Export failed: ${String(err)}`, "error");
    } finally {
      setBusyExport(false);
    }
  };

  const handleImportBackup = async () => {
    const src = await openDialog({
      title: "Import Panelbox JSON Backup",
      multiple: false,
      directory: false,
      filters: [{ name: "JSON Backup", extensions: ["json"] }],
    });
    if (!src || typeof src !== "string") return;

    setBusyImport(true);
    try {
      const report = await api.importBackupJson(src);
      setLastImport(report);
      await Promise.all([refreshLibraries(), refreshSettings(), loadStats()]);
      notify(
        `Backup imported: ${report.comicsMatchedNow} matched now, ${report.comicsQueuedForFutureScan} queued for future scans`,
        "success"
      );
    } catch (err) {
      notify(`Import failed: ${String(err)}`, "error");
    } finally {
      setBusyImport(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full">
      <header className="px-6 py-4 border-b border-zinc-800/80 shrink-0">
        <h1 className="text-sm font-semibold text-zinc-100">Stats & Backup</h1>
        <p className="text-[11px] text-zinc-500 mt-0.5">
          Reading progress across your libraries and portable path-free JSON backup
        </p>
      </header>

      <div className="flex-1 overflow-y-auto p-6 space-y-6 max-w-4xl">
        {/* Backup & Migration Card */}
        <section className="bg-zinc-900/70 border border-zinc-800/90 rounded-xl p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-lg">
              <h2 className="text-sm font-semibold text-zinc-100">
                Portable Stats & Library Structure Backup (JSON)
              </h2>
              <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                Exports your library names & folder structure, per-comic progress & statistics, favorites, and UI settings — <strong>without saving any local disk paths</strong>. On import, any comic matching by name automatically receives its saved stats & favorite status (even if you add your folders later).
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                onClick={() => void handleExportBackup()}
                disabled={busyExport}
                className="inline-flex items-center gap-2 px-4 py-2 bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-fg text-xs font-medium rounded-lg transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                {busyExport ? "Exporting..." : "Export JSON"}
              </button>

              <button
                onClick={() => void handleImportBackup()}
                disabled={busyImport}
                className="inline-flex items-center gap-2 px-4 py-2 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-100 text-xs font-medium rounded-lg border border-zinc-700 transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                {busyImport ? "Importing..." : "Import JSON"}
              </button>
            </div>
          </div>

          {lastImport && (
            <div className="mt-4 pt-3 border-t border-zinc-800 text-xs text-zinc-300 flex flex-wrap gap-4">
              <span>
                Matched by title now:{" "}
                <strong>{lastImport.comicsMatchedNow}</strong>
              </span>
              <span>
                Queued for future scans:{" "}
                <strong>{lastImport.comicsQueuedForFutureScan}</strong>
              </span>
              <span>
                Favorites restored:{" "}
                <strong>{lastImport.favoritesRestored}</strong>
              </span>
            </div>
          )}
        </section>

        {/* Summary KPI cards */}
        {loading || !stats ? (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="h-24 rounded-xl bg-zinc-900/70 animate-pulse border border-zinc-800/50"
              />
            ))}
          </div>
        ) : (
          <>
            <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
              <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-4">
                <div className="flex items-center justify-between text-zinc-500">
                  <span className="text-[11px] font-medium">Total Comics</span>
                  <LibraryIcon className="w-4 h-4" />
                </div>
                <p className="text-2xl font-semibold text-zinc-100 mt-2">
                  {stats.totalComics}
                </p>
                <p className="text-[11px] text-zinc-500 mt-1">
                  {stats.unreadComics} unread
                </p>
              </div>

              <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-4">
                <div className="flex items-center justify-between text-emerald-400">
                  <span className="text-[11px] font-medium text-zinc-500">
                    Completed
                  </span>
                  <BookCheck className="w-4 h-4" />
                </div>
                <p className="text-2xl font-semibold text-zinc-100 mt-2">
                  {stats.completedComics}
                </p>
                <p className="text-[11px] text-emerald-400/90 mt-1">
                  {stats.overallCompletionPercent}% overall
                </p>
              </div>

              <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-4">
                <div className="flex items-center justify-between text-accent-text">
                  <span className="text-[11px] font-medium text-zinc-500">
                    In Progress
                  </span>
                  <BookOpen className="w-4 h-4" />
                </div>
                <p className="text-2xl font-semibold text-zinc-100 mt-2">
                  {stats.readingComics}
                </p>
                <p className="text-[11px] text-zinc-500 mt-1">Reading now</p>
              </div>

              <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-4">
                <div className="flex items-center justify-between text-amber-400">
                  <span className="text-[11px] font-medium text-zinc-500">
                    Favorites
                  </span>
                  <Star className="w-4 h-4 fill-amber-400" />
                </div>
                <p className="text-2xl font-semibold text-zinc-100 mt-2">
                  {stats.totalFavorites}
                </p>
                <p className="text-[11px] text-zinc-500 mt-1">Starred issues</p>
              </div>

              <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-4">
                <div className="flex items-center justify-between text-zinc-400">
                  <span className="text-[11px] font-medium text-zinc-500">
                    Saved Panels
                  </span>
                  <Crop className="w-4 h-4" />
                </div>
                <p className="text-2xl font-semibold text-zinc-100 mt-2">
                  {stats.totalSavedPanels}
                </p>
                <p className="text-[11px] text-zinc-500 mt-1">Cutouts</p>
              </div>
            </section>

            {/* Per-library breakdown */}
            <section className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-4">
                Progress by Library
              </h2>

              {stats.byLibrary.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  Add a library or open a single issue to start tracking progress.
                </p>
              ) : (
                <div className="space-y-4">
                  {stats.byLibrary.map((lib) => (
                    <div key={lib.libraryId ?? "single-issues"}>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="font-medium text-zinc-200">
                          {lib.libraryName}
                        </span>
                        <span className="text-zinc-400 font-mono text-[11px]">
                          {lib.completed}/{lib.total} completed · {lib.reading}{" "}
                          reading · {lib.completionPercent}%
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-zinc-950 overflow-hidden border border-zinc-800/80">
                        <div
                          className="h-full bg-accent rounded-full transition-all duration-300"
                          style={{ width: `${lib.completionPercent}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
