import { useState } from "react";
import { BookOpen, CheckCircle2, FileText, MoreVertical, RotateCcw, Trash2 } from "lucide-react";
import { api, thumbUrl } from "../../services/api";
import { useAppStore } from "../../stores/useAppStore";
import type { Comic, ComicStatus } from "../../types/models";

interface ComicCardProps {
  comic: Comic;
  isSingleIssue?: boolean;
  onMutated: () => void;
}

export function ComicCard({ comic, isSingleIssue, onMutated }: ComicCardProps) {
  const openComicById = useAppStore((s) => s.openComicById);
  const thumbBust = useAppStore((s) => s.thumbBust);
  const notify = useAppStore((s) => s.notify);
  const refreshLibraries = useAppStore((s) => s.refreshLibraries);

  const [imgError, setImgError] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const progressPct =
    comic.status === "completed"
      ? 100
      : comic.pageCount > 0 && comic.currentPage > 0
      ? Math.min(100, Math.round(((comic.currentPage + 1) / comic.pageCount) * 100))
      : 0;

  const handleSetStatus = async (e: React.MouseEvent, status: ComicStatus) => {
    e.stopPropagation();
    setMenuOpen(false);
    try {
      await api.setComicStatus(comic.id, status);
      await refreshLibraries();
      onMutated();
    } catch (err) {
      notify(`Failed to update status: ${String(err)}`, "error");
    }
  };

  const handleRemoveSingle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setMenuOpen(false);
    try {
      await api.removeSingleIssue(comic.id);
      onMutated();
      notify(`Removed "${comic.title}" from Single Issues`, "info");
    } catch (err) {
      notify(`Failed to remove: ${String(err)}`, "error");
    }
  };

  return (
    <div
      onClick={() => void openComicById(comic.id)}
      onMouseLeave={() => setMenuOpen(false)}
      className="group relative flex flex-col cursor-pointer select-none"
    >
      {/* Cover container */}
      <div className="relative aspect-[2/3] w-full rounded-lg overflow-hidden bg-zinc-900 border border-zinc-800/90 group-hover:border-indigo-500/70 transition-all duration-200 shadow-md group-hover:shadow-indigo-950/30">
        {!imgError ? (
          <img
            src={thumbUrl(comic.id, thumbBust)}
            alt={comic.title}
            loading="lazy"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-gradient-to-b from-zinc-900 to-zinc-950">
            {comic.format === "pdf" ? (
              <FileText className="w-9 h-9 text-zinc-600 mb-2" />
            ) : (
              <BookOpen className="w-9 h-9 text-zinc-600 mb-2" />
            )}
            <span className="text-[11px] font-medium text-zinc-500 line-clamp-3">
              {comic.title}
            </span>
          </div>
        )}

        {/* Format badge */}
        <span className="absolute top-2 left-2 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide rounded bg-black/75 text-zinc-300 backdrop-blur-xs border border-white/10">
          {comic.format}
        </span>

        {/* Completed badge */}
        {comic.status === "completed" && (
          <span className="absolute top-2 right-2 p-1 rounded-full bg-emerald-500/90 text-zinc-950 shadow">
            <CheckCircle2 className="w-3 h-3" />
          </span>
        )}

        {/* Quick context menu button */}
        <button
          onClick={(e) => {
            e.stopPropagation();
            setMenuOpen((o) => !o);
          }}
          className="absolute bottom-2 right-2 p-1.5 rounded-md bg-black/75 text-zinc-300 hover:text-white opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-xs"
          title="Comic options"
        >
          <MoreVertical className="w-3.5 h-3.5" />
        </button>

        {/* Dropdown menu */}
        {menuOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-10 right-2 z-20 w-40 bg-zinc-900 border border-zinc-700 rounded-lg shadow-xl py-1 text-xs"
          >
            {comic.status !== "completed" && (
              <button
                onClick={(e) => void handleSetStatus(e, "completed")}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                Mark as Read
              </button>
            )}
            {comic.status !== "unread" && (
              <button
                onClick={(e) => void handleSetStatus(e, "unread")}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800"
              >
                <RotateCcw className="w-3.5 h-3.5 text-zinc-400" />
                Mark as Unread
              </button>
            )}
            {isSingleIssue && (
              <button
                onClick={(e) => void handleRemoveSingle(e)}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-rose-400 hover:bg-zinc-800"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove from List
              </button>
            )}
          </div>
        )}

        {/* Progress bar at bottom of cover */}
        {progressPct > 0 && (
          <div className="absolute bottom-0 inset-x-0 h-1 bg-zinc-950/80">
            <div
              className={`h-full transition-all ${
                comic.status === "completed" ? "bg-emerald-500" : "bg-indigo-500"
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </div>

      {/* Title & metadata */}
      <div className="mt-2 px-0.5">
        <p
          className="text-xs font-medium text-zinc-200 line-clamp-2 leading-snug group-hover:text-white transition-colors"
          title={comic.title}
        >
          {comic.title}
        </p>
        <div className="flex items-center justify-between mt-1 text-[11px] text-zinc-500">
          <span>
            {comic.status === "completed"
              ? "Completed"
              : comic.status === "reading"
              ? comic.pageCount > 0
                ? `Page ${comic.currentPage + 1} / ${comic.pageCount}`
                : `Page ${comic.currentPage + 1}`
              : comic.pageCount > 0
              ? `${comic.pageCount} pages`
              : "Unread"}
          </span>
        </div>
      </div>
    </div>
  );
}
