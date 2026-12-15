import { useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, FilePlus2, Image as ImageIcon, Search, X } from "lucide-react";
import { api, singleIssueBgUrl } from "../../services/api";
import { useAppStore } from "../../stores/useAppStore";
import type { Comic } from "../../types/models";
import { ComicCard } from "./ComicCard";
import { GridZoomControl, getCardMinWidth } from "../../components/GridZoomControl";

const STATUS_FILTERS = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "reading", label: "Reading" },
  { id: "completed", label: "Completed" },
] as const;

export function SingleIssuesView() {
  const openSingleIssueFile = useAppStore((s) => s.openSingleIssueFile);
  const gridZoom = useAppStore((s) => s.settings.gridZoom);
  const singleIssueBgImage = useAppStore((s) => s.settings.singleIssueBgImage);
  const readerBgBlur = useAppStore((s) => s.settings.readerBgBlur);
  const bgBust = useAppStore((s) => s.bgBust);
  const setGridZoom = useAppStore((s) => s.setGridZoom);
  const setView = useAppStore((s) => s.setView);
  const notify = useAppStore((s) => s.notify);

  const [comics, setComics] = useState<Comic[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [bgError, setBgError] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setBgError(false);
  }, [singleIssueBgImage, bgBust]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listSingleIssues(search, statusFilter);
      setComics(list);
    } catch (err) {
      notify(`Failed to load single issues: ${String(err)}`, "error");
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, notify]);

  useEffect(() => {
    void load();
  }, [load]);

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

  const cardMinWidth = getCardMinWidth(gridZoom);
  const gridStyle = {
    gridTemplateColumns: `repeat(auto-fill, minmax(${cardMinWidth}px, 1fr))`,
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full relative bg-black overflow-hidden">
      {singleIssueBgImage && !bgError && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden z-0">
          <img
            src={singleIssueBgUrl(bgBust)}
            alt=""
            onError={() => setBgError(true)}
            style={{ filter: `blur(${readerBgBlur}px)` }}
            className="w-full h-full object-cover scale-110"
          />
          <div className="absolute inset-0 bg-black/68" />
        </div>
      )}

      <header className="relative z-10 px-6 py-3.5 border-b border-zinc-800/80 flex flex-wrap items-center gap-3 justify-between shrink-0 bg-black/65 backdrop-blur-md">
        <div>
          <h1 className="text-sm font-semibold text-zinc-100">Single Issues</h1>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Standalone comics opened directly without adding a library folder
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search issues..."
              className="w-40 bg-zinc-900 border border-zinc-800 rounded-lg pl-8 pr-7 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-accent"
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

          <GridZoomControl />

          <button
            onClick={() => setView({ type: "settings" })}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 border rounded-lg text-xs font-medium transition-colors ${
              singleIssueBgImage
                ? "bg-accent-soft border-accent-border text-accent-text hover:opacity-90"
                : "bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-300"
            }`}
            title="Configure default Single Issue background in Settings"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            Background
          </button>
        </div>
      </header>

      <div ref={scrollContainerRef} className="relative z-10 flex-1 overflow-y-auto p-6">
        {loading ? (
          <div className="grid gap-5" style={gridStyle}>
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="aspect-[2/3] rounded-lg bg-zinc-900/70 animate-pulse border border-zinc-800/50"
              />
            ))}
          </div>
        ) : comics.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-16">
            <BookOpen className="w-12 h-12 text-zinc-700 mb-3" />
            <p className="text-sm font-medium text-zinc-300">
              No single issues opened yet
            </p>
            <p className="text-xs text-zinc-500 mt-1 max-w-sm">
              Drop any .cbz, .cbr, .cb7, or .pdf file onto this window or click below to open a standalone comic. Progress is tracked automatically.
            </p>
            <button
              onClick={() => void openSingleIssueFile()}
              className="mt-5 inline-flex items-center gap-2 px-4 py-2 bg-accent hover:bg-accent-hover text-accent-fg text-xs font-medium rounded-lg transition-colors"
            >
              <FilePlus2 className="w-4 h-4" />
              Open Comic File
            </button>
          </div>
        ) : (
          <div className="grid gap-5" style={gridStyle}>
            {comics.map((comic) => (
              <ComicCard
                key={comic.id}
                comic={comic}
                isSingleIssue
                onMutated={() => void load()}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
