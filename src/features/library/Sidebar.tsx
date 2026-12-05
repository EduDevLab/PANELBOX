import { useState } from "react";
import {
  BarChart3,
  BookOpen,
  Crop,
  FilePlus2,
  Folder,
  Image as ImageIcon,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  Star,
  Trash2,
  Check,
  X,
} from "lucide-react";
import { api } from "../../services/api";
import { useAppStore } from "../../stores/useAppStore";
import type { Library } from "../../types/models";
import { AddLibraryModal } from "./AddLibraryModal";
import { LibraryBackgroundModal } from "./LibraryBackgroundModal";

export function Sidebar() {
  const libraries = useAppStore((s) => s.libraries);
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);
  const openSingleIssueFile = useAppStore((s) => s.openSingleIssueFile);
  const refreshLibraries = useAppStore((s) => s.refreshLibraries);
  const notify = useAppStore((s) => s.notify);

  const [showAddModal, setShowAddModal] = useState(false);
  const [bgModalLib, setBgModalLib] = useState<Library | null>(null);
  const [scanningId, setScanningId] = useState<number | null>(null);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  const handleScan = async (e: React.MouseEvent, id: number, name: string) => {
    e.stopPropagation();
    setScanningId(id);
    try {
      const report = await api.scanLibrary(id);
      await refreshLibraries();
      notify(
        `Scanned "${name}": ${report.comicsFound} comics indexed`,
        "success"
      );
    } catch (err) {
      notify(`Scan failed: ${String(err)}`, "error");
    } finally {
      setScanningId(null);
    }
  };

  const startRename = (e: React.MouseEvent, id: number, currentName: string) => {
    e.stopPropagation();
    setRenamingId(id);
    setRenameDraft(currentName);
  };

  const confirmRename = async (id: number) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setRenamingId(null);
      return;
    }
    try {
      await api.renameLibrary(id, trimmed);
      await refreshLibraries();
      notify(`Renamed library to "${trimmed}"`, "success");
    } catch (err) {
      notify(`Rename failed: ${String(err)}`, "error");
    } finally {
      setRenamingId(null);
    }
  };

  const handleDelete = async (e: React.MouseEvent, id: number, name: string) => {
    e.stopPropagation();
    const ok = window.confirm(
      `Remove library "${name}" from Panelbox? Your comic files on disk will NOT be deleted.`
    );
    if (!ok) return;
    try {
      await api.deleteLibrary(id);
      await refreshLibraries();
      if (view.type === "library" && view.libraryId === id) {
        setView({ type: "single-issues" });
      }
      notify(`Removed library "${name}"`, "info");
    } catch (err) {
      notify(`Failed to remove library: ${String(err)}`, "error");
    }
  };

  return (
    <>
      <aside className="w-60 shrink-0 h-full bg-[#111114] border-r border-zinc-800/80 flex flex-col select-none">
        {/* Brand */}
        <div className="px-4 h-14 flex items-center gap-2.5 border-b border-zinc-800/70">
          <div className="w-7 h-7 rounded-lg bg-zinc-900 border border-zinc-700/70 p-1 grid grid-cols-2 grid-rows-2 gap-0.5 shrink-0">
            <div className="bg-accent rounded-[2px]" />
            <div className="bg-zinc-200 rounded-[2px]" />
            <div className="col-span-2 bg-zinc-200 rounded-[2px]" />
          </div>
          <span className="font-semibold tracking-tight text-zinc-100 text-[15px]">
            Panelbox
          </span>
        </div>

        {/* Open Single Issue */}
        <div className="p-3">
          <button
            onClick={() => void openSingleIssueFile()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-accent hover:bg-accent-hover text-accent-fg text-xs font-medium rounded-lg transition-colors shadow-sm"
            title="Open a standalone comic file (Ctrl+O)"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            Open Single Issue
            <span className="ml-auto text-[10px] opacity-75 font-mono">
              Ctrl+O
            </span>
          </button>
        </div>

        {/* Primary nav */}
        <div className="px-2 space-y-0.5">
          <button
            onClick={() => setView({ type: "single-issues" })}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
              view.type === "single-issues"
                ? "bg-zinc-800/90 text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40"
            }`}
          >
            <BookOpen className="w-4 h-4 shrink-0" />
            <span>Single Issues</span>
          </button>

          <button
            onClick={() => setView({ type: "favorites" })}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
              view.type === "favorites"
                ? "bg-zinc-800/90 text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40"
            }`}
          >
            <Star
              className={`w-4 h-4 shrink-0 ${
                view.type === "favorites"
                  ? "text-amber-400 fill-amber-400"
                  : ""
              }`}
            />
            <span>Favorites</span>
          </button>

          <button
            onClick={() => setView({ type: "panels" })}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
              view.type === "panels"
                ? "bg-zinc-800/90 text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40"
            }`}
          >
            <Crop className="w-4 h-4 shrink-0" />
            <span>Saved Panels</span>
          </button>
        </div>

        {/* Libraries section */}
        <div className="mt-5 px-4 flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Libraries
          </span>
          <button
            onClick={() => setShowAddModal(true)}
            className="p-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
            title="Add Library Folder"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-2 py-1.5 space-y-0.5">
          {libraries.length === 0 ? (
            <button
              onClick={() => setShowAddModal(true)}
              className="w-full text-left px-3 py-2.5 rounded-lg border border-dashed border-zinc-800 text-xs text-zinc-500 hover:text-zinc-300 hover:border-zinc-700 transition-colors"
            >
              + Add your first comic folder
            </button>
          ) : (
            libraries.map((lib) => {
              const isActive =
                view.type === "library" && view.libraryId === lib.id;
              const isRenaming = renamingId === lib.id;

              if (isRenaming) {
                return (
                  <div
                    key={lib.id}
                    className="flex items-center gap-1 px-2 py-1.5 bg-zinc-800 rounded-lg"
                  >
                    <input
                      type="text"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void confirmRename(lib.id);
                        if (e.key === "Escape") setRenamingId(null);
                      }}
                      autoFocus
                      className="flex-1 min-w-0 bg-zinc-950 text-xs text-zinc-100 px-2 py-1 rounded border border-accent focus:outline-none"
                    />
                    <button
                      onClick={() => void confirmRename(lib.id)}
                      className="p-1 text-emerald-400 hover:text-emerald-300"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setRenamingId(null)}
                      className="p-1 text-zinc-400 hover:text-zinc-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              }

              return (
                <div
                  key={lib.id}
                  onClick={() =>
                    setView({ type: "library", libraryId: lib.id, subpath: "" })
                  }
                  className={`group flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                    isActive
                      ? "bg-zinc-800/90 text-zinc-100"
                      : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40"
                  }`}
                >
                  <Folder
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? "text-accent-text" : "text-zinc-500"
                    }`}
                  />
                  <span className="truncate flex-1">{lib.name}</span>

                  <span className="text-[10px] text-zinc-500 font-mono group-hover:hidden">
                    {lib.comicCount}
                  </span>

                  <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setBgModalLib(lib);
                      }}
                      className={`p-1 rounded hover:bg-zinc-700 ${
                        lib.backgroundImage
                          ? "text-accent-text"
                          : "text-zinc-400 hover:text-zinc-100"
                      }`}
                      title="Set reader background image"
                    >
                      <ImageIcon className="w-3 h-3" />
                    </button>
                    <button
                      onClick={(e) => void handleScan(e, lib.id, lib.name)}
                      className="p-1 rounded hover:bg-zinc-700 text-zinc-400 hover:text-zinc-100"
                      title="Rescan folder"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${
                          scanningId === lib.id ? "animate-spin text-accent-text" : ""
                        }`}
                      />
                    </button>
                    <button
                      onClick={(e) => startRename(e, lib.id, lib.name)}
                      className="p-1 rounded hover:bg-zinc-700 text-zinc-400 hover:text-zinc-100"
                      title="Rename library"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      onClick={(e) => void handleDelete(e, lib.id, lib.name)}
                      className="p-1 rounded hover:bg-zinc-700 text-zinc-400 hover:text-rose-400"
                      title="Remove library"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer nav */}
        <div className="p-2 border-t border-zinc-800/70 space-y-0.5">
          <button
            onClick={() => setView({ type: "stats" })}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
              view.type === "stats"
                ? "bg-zinc-800/90 text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40"
            }`}
          >
            <BarChart3 className="w-4 h-4 shrink-0" />
            <span>Stats & Backup</span>
          </button>

          <button
            onClick={() => setView({ type: "settings" })}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
              view.type === "settings"
                ? "bg-zinc-800/90 text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40"
            }`}
          >
            <Settings className="w-4 h-4 shrink-0" />
            <span>Settings</span>
          </button>
        </div>
      </aside>

      {showAddModal && (
        <AddLibraryModal onClose={() => setShowAddModal(false)} />
      )}

      {bgModalLib && (
        <LibraryBackgroundModal
          library={libraries.find((l) => l.id === bgModalLib.id) ?? bgModalLib}
          onClose={() => setBgModalLib(null)}
        />
      )}
    </>
  );
}
