import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronRight,
  FolderOpen,
  Image as ImageIcon,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { api, libraryBgUrl } from "../../services/api";
import { useAppStore } from "../../stores/useAppStore";
import type { LibraryBrowseResult } from "../../types/models";
import { ComicCard } from "./ComicCard";
import { FolderCard } from "./FolderCard";
import { LibraryBackgroundModal } from "./LibraryBackgroundModal";
import { GridZoomControl, getCardMinWidth } from "../../components/GridZoomControl";

interface LibraryViewProps {
  libraryId: number;
  subpath: string;
}

const STATUS_FILTERS = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "reading", label: "Reading" },
  { id: "completed", label: "Completed" },
] as const;

export function LibraryView({ libraryId, subpath }: LibraryViewProps) {
  const libraries = useAppStore((s) => s.libraries);
  const gridZoom = useAppStore((s) => s.settings.gridZoom);
  const readerBgBlur = useAppStore((s) => s.settings.readerBgBlur);
  const bgBust = useAppStore((s) => s.bgBust);
  const setGridZoom = useAppStore((s) => s.setGridZoom);
  const setLibrarySubpath = useAppStore((s) => s.setLibrarySubpath);
  const refreshLibraries = useAppStore((s) => s.refreshLibraries);
  const notify = useAppStore((s) => s.notify);

  const library = libraries.find((l) => l.id === libraryId);
  const [bgError, setBgError] = useState(false);

  useEffect(() => {
    setBgError(false);
  }, [library?.backgroundImage, bgBust, libraryId]);

  const [data, setData] = useState<LibraryBrowseResult>({
    folders: [],
    comics: [],
  });
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [showBgModal, setShowBgModal] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const fetchContent = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.browseLibrary(
        libraryId,
        subpath,
        search,
        statusFilter
      );
      setData(res);
    } catch (err) {
      notify(`Failed to browse library: ${String(err)}`, "error");
    } finally {
      setLoading(false);
    }
  }, [libraryId, subpath, search, statusFilter, notify]);

  useEffect(() => {
    void fetchContent();
  }, [fetchContent]);

  useEffect(() => {
    setSearch("");
  }, [libraryId]);

  // Support Ctrl + Wheel & trackpad pinch zoom right inside the main menu grid
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const isDiscrete =
          e.deltaMode !== 0 ||
          (Math.abs(e.deltaY) >= 40 && Number.isInteger(e.deltaY));
        const delta = isDiscrete
          ? e.deltaY < 0
            ? 10
            : -10
          : Math.round(-e.deltaY * 0.6);
        if (delta !== 0) {
          setGridZoom(gridZoom + delta);
        }
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [gridZoom, setGridZoom]);

  const handleRescan = async () => {
    if (!library) return;
    setScanning(true);
    try {
      const report = await api.scanLibrary(library.id);
      await refreshLibraries();
      await fetchContent();
      notify(
        `Scanned "${library.name}": ${report.comicsFound} comics found`,
        "success"
      );
    } catch (err) {
      notify(`Scan failed: ${String(err)}`, "error");
    } finally {
      setScanning(false);
    }
  };

  if (!library) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-zinc-500">
        Library not found.
      </div>
    );
  }

  const breadcrumbs = subpath ? subpath.split("/").filter(Boolean) : [];
  const isEmpty = data.folders.length === 0 && data.comics.length === 0;
  const cardMinWidth = getCardMinWidth(gridZoom);
  const gridStyle = {
    gridTemplateColumns: `repeat(auto-fill, minmax(${cardMinWidth}px, 1fr))`,
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full relative bg-black overflow-hidden">
      {/* Blurred library background behind menu (pure black when none selected) */}
      {library.backgroundImage && !bgError && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden z-0">
          <img
            src={libraryBgUrl(library.id, bgBust)}
            alt=""
            onError={() => setBgError(true)}
            style={{ filter: `blur(${readerBgBlur}px)` }}
            className="w-full h-full object-cover scale-110"
          />
          <div className="absolute inset-0 bg-black/68" />
        </div>
      )}

      {/* Header & controls */}
      <header className="relative z-10 px-6 py-3.5 border-b border-zinc-800/80 flex flex-wrap items-center gap-3 justify-between shrink-0 bg-black/65 backdrop-blur-md">
        <div className="min-w-0">
          {/* Breadcrumbs */}
          <div className="flex items-center gap-1 text-sm font-semibold text-zinc-100 flex-wrap">
            <button
              onClick={() => setLibrarySubpath("")}
              className={`hover:text-accent-text transition-colors ${
                breadcrumbs.length === 0 ? "text-zinc-100" : "text-zinc-400"
              }`}
            >
              {library.name}
            </button>
            {breadcrumbs.map((seg, idx) => {
              const target = breadcrumbs.slice(0, idx + 1).join("/");
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <div key={target} className="flex items-center gap-1">
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-600" />
                  <button
                    onClick={() => setLibrarySubpath(target)}
                    className={`hover:text-accent-text transition-colors ${
                      isLast ? "text-zinc-100" : "text-zinc-400"
                    }`}
                  >
                    {seg}
                  </button>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-zinc-500 mt-0.5 truncate max-w-xl">
            {library.path}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search in library..."
              className="w-44 bg-zinc-900 border border-zinc-800 rounded-lg pl-8 pr-7 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-accent"
            />
            {search && (
              <button
                onClick={() => setSearch("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Status filter pills */}
          <div className="flex items-center bg-zinc-900 border border-zinc-800 rounded-lg p-0.5">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.id}
                onClick={() => setStatusFilter(f.id)}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors ${
                  statusFilter === f.id
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Grid Zoom control */}
          <GridZoomControl />

          {/* Library Reader Background button */}
          <button
            onClick={() => setShowBgModal(true)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 border rounded-lg text-xs font-medium transition-colors ${
              library.backgroundImage
                ? "bg-accent-soft border-accent-border text-accent-text hover:opacity-90"
                : "bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-300"
            }`}
            title="Configure blurred background image for this library (Reader & Menu)"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            Background
          </button>

          <button
            onClick={() => void handleRescan()}
            disabled={scanning}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-xs font-medium text-zinc-300 transition-colors"
            title="Rescan folder for new or removed comics"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${scanning ? "animate-spin text-accent-text" : ""}`}
            />
            Scan
          </button>
        </div>
      </header>

      {/* Content */}
      <div ref={scrollContainerRef} className="relative z-10 flex-1 overflow-y-auto p-6">
        {loading ? (
          <div className="grid gap-5" style={gridStyle}>
            {Array.from({ length: 12 }).map((_, i) => (
              <div
                key={i}
                className="aspect-[2/3] rounded-lg bg-zinc-900/70 animate-pulse border border-zinc-800/50"
              />
            ))}
          </div>
        ) : isEmpty ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-16">
            <FolderOpen className="w-12 h-12 text-zinc-700 mb-3" />
            <p className="text-sm font-medium text-zinc-300">
              {search || statusFilter !== "all"
                ? "No comics match your filter"
                : "No comics found in this folder"}
            </p>
            <p className="text-xs text-zinc-500 mt-1 max-w-sm">
              {search || statusFilter !== "all"
                ? "Try clearing your search or switching the status filter."
                : "Supported formats: .cbz, .cbr, .cb7, and .pdf. Drop files into this folder and click Scan."}
            </p>
          </div>
        ) : (
          <div className="space-y-8">
            {data.folders.length > 0 && (
              <section>
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-3">
                  Series & Folders ({data.folders.length})
                </h3>
                <div className="grid gap-5" style={gridStyle}>
                  {data.folders.map((folder) => (
                    <FolderCard
                      key={folder.relativePath}
                      folder={folder}
                      onOpen={(rel) => setLibrarySubpath(rel)}
                    />
                  ))}
                </div>
              </section>
            )}

            {data.comics.length > 0 && (
              <section>
                {data.folders.length > 0 && (
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-3">
                    Issues ({data.comics.length})
                  </h3>
                )}
                <div className="grid gap-5" style={gridStyle}>
                  {data.comics.map((comic) => (
                    <ComicCard
                      key={comic.id}
                      comic={comic}
                      onMutated={() => void fetchContent()}
                    />
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {showBgModal && (
        <LibraryBackgroundModal
          library={library}
          onClose={() => setShowBgModal(false)}
        />
      )}
    </div>
  );
}
