import { useCallback, useEffect, useMemo, useState } from "react";
import { Crop, Folder, Trash2, X } from "lucide-react";
import { api, savedPanelUrl } from "../../services/api";
import { useAppStore } from "../../stores/useAppStore";
import type { SavedPanel } from "../../types/models";

export function SavedPanelsView() {
  const notify = useAppStore((s) => s.notify);

  const [panels, setPanels] = useState<SavedPanel[]>([]);
  const [selectedFolder, setSelectedFolder] = useState<string>("__ALL__");
  const [preview, setPreview] = useState<SavedPanel | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listSavedPanels();
      setPanels(list);
    } catch (err) {
      notify(`Failed to load saved panels: ${String(err)}`, "error");
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const subfolders = useMemo(() => {
    const set = new Set<string>();
    panels.forEach((p) => {
      set.add(p.subfolder || "(Root)");
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [panels]);

  const filtered = useMemo(() => {
    if (selectedFolder === "__ALL__") return panels;
    return panels.filter((p) => (p.subfolder || "(Root)") === selectedFolder);
  }, [panels, selectedFolder]);

  const handleDelete = async (panel: SavedPanel, deleteFile: boolean) => {
    try {
      await api.deleteSavedPanel(panel.id, deleteFile);
      if (preview?.id === panel.id) setPreview(null);
      await load();
      notify(
        deleteFile ? "Panel file and record deleted" : "Panel removed from gallery",
        "info"
      );
    } catch (err) {
      notify(`Failed to delete panel: ${String(err)}`, "error");
    }
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full">
      <header className="px-6 py-4 border-b border-zinc-800/80 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-sm font-semibold text-zinc-100">Saved Panels</h1>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Cropped high-resolution panels saved while reading
          </p>
        </div>

        {subfolders.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              onClick={() => setSelectedFolder("__ALL__")}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                selectedFolder === "__ALL__"
                  ? "bg-zinc-800 border-zinc-700 text-zinc-100"
                  : "bg-zinc-900 border-zinc-800 text-zinc-500 hover:text-zinc-300"
              }`}
            >
              All ({panels.length})
            </button>
            {subfolders.map((sf) => (
              <button
                key={sf}
                onClick={() => setSelectedFolder(sf)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                  selectedFolder === sf
                    ? "bg-indigo-600/20 border-indigo-500/50 text-indigo-300"
                    : "bg-zinc-900 border-zinc-800 text-zinc-500 hover:text-zinc-300"
                }`}
              >
                <Folder className="w-3 h-3" />
                {sf}
              </button>
            ))}
          </div>
        )}
      </header>

      <div className="flex-1 overflow-y-auto p-6">
        {loading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="aspect-video rounded-lg bg-zinc-900/70 animate-pulse border border-zinc-800/50"
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-16">
            <Crop className="w-12 h-12 text-zinc-700 mb-3" />
            <p className="text-sm font-medium text-zinc-300">
              No saved panels yet
            </p>
            <p className="text-xs text-zinc-500 mt-1 max-w-sm">
              While reading any comic, press <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-200 font-mono text-[11px]">C</kbd> or click <strong>Save Panel</strong> to crop and save your favorite moments.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {filtered.map((panel) => (
              <div
                key={panel.id}
                onClick={() => setPreview(panel)}
                className="group bg-zinc-900/70 border border-zinc-800/80 hover:border-indigo-500/60 rounded-xl overflow-hidden cursor-pointer transition-all flex flex-col"
              >
                <div className="aspect-[16/10] bg-zinc-950 flex items-center justify-center overflow-hidden relative">
                  <img
                    src={savedPanelUrl(panel.id)}
                    alt={panel.label || panel.comicTitle}
                    loading="lazy"
                    className="w-full h-full object-contain group-hover:scale-[1.03] transition-transform duration-300"
                  />
                  {panel.subfolder && (
                    <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-black/75 text-[10px] text-zinc-300 backdrop-blur-xs border border-white/10">
                      <Folder className="w-2.5 h-2.5 text-indigo-400" />
                      {panel.subfolder}
                    </span>
                  )}
                </div>
                <div className="p-3 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-zinc-100 truncate">
                      {panel.label || panel.comicTitle}
                    </p>
                    <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                      {panel.comicTitle} · Page {panel.pageNumber}
                    </p>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      const delDisk = window.confirm(
                        "Remove this panel? Click OK to also delete the PNG file from disk, or Cancel to keep it."
                      );
                      void handleDelete(panel, delDisk);
                    }}
                    className="p-1.5 rounded text-zinc-500 hover:text-rose-400 hover:bg-zinc-800 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Delete panel"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Lightbox preview */}
      {preview && (
        <div
          onClick={() => setPreview(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-5xl max-h-[90vh] w-full bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden flex flex-col shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-zinc-100 truncate">
                  {preview.label || preview.comicTitle}
                </p>
                <p className="text-[11px] text-zinc-500 truncate">
                  {preview.comicTitle} · Page {preview.pageNumber} · {preview.filePath}
                </p>
              </div>
              <button
                onClick={() => setPreview(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-zinc-950 flex items-center justify-center p-4">
              <img
                src={savedPanelUrl(preview.id)}
                alt={preview.label || preview.comicTitle}
                className="max-w-full max-h-[75vh] object-contain rounded"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
