import { useCallback, useEffect, useRef, useState } from "react";
import { Search, Star, X } from "lucide-react";
import { api } from "../../services/api";
import { useAppStore } from "../../stores/useAppStore";
import type { Comic } from "../../types/models";
import { ComicCard } from "../library/ComicCard";
import { GridZoomControl, getCardMinWidth } from "../../components/GridZoomControl";

const STATUS_FILTERS = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "reading", label: "Reading" },
  { id: "completed", label: "Completed" },
] as const;

export function FavoritesView() {
  const gridZoom = useAppStore((s) => s.settings.gridZoom);
  const setGridZoom = useAppStore((s) => s.setGridZoom);
  const notify = useAppStore((s) => s.notify);

  const [comics, setComics] = useState<Comic[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listFavorites(search, statusFilter);
      setComics(list);
    } catch (err) {
      notify(`Failed to load favorites: ${String(err)}`, "error");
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
    <div className="flex-1 flex flex-col min-w-0 h-full bg-black">
      <header className="px-6 py-3.5 border-b border-zinc-800/80 flex flex-wrap items-center gap-3 justify-between shrink-0 bg-black/70 backdrop-blur-md">
        <div>
          <h1 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
            <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
            Favorites
          </h1>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Your starred comics across all libraries and single issues
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search favorites..."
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
        </div>
      </header>

      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto p-6">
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
            <Star className="w-12 h-12 text-zinc-700 mb-3" />
            <p className="text-sm font-medium text-zinc-300">
              {search || statusFilter !== "all"
                ? "No favorite comics match your filter"
                : "No favorite comics yet"}
            </p>
            <p className="text-xs text-zinc-500 mt-1 max-w-sm">
              Click the star icon on any comic cover or inside the reader toolbar to pin your favorite issues here.
            </p>
          </div>
        ) : (
          <div className="grid gap-5" style={gridStyle}>
            {comics.map((comic) => (
              <ComicCard
                key={comic.id}
                comic={comic}
                isSingleIssue={comic.libraryId === null}
                onMutated={() => void load()}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
