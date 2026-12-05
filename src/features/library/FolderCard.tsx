import { useState } from "react";
import { Folder } from "lucide-react";
import { thumbUrl } from "../../services/api";
import { useAppStore } from "../../stores/useAppStore";
import type { FolderItem } from "../../types/models";

interface FolderCardProps {
  folder: FolderItem;
  onOpen: (relativePath: string) => void;
}

export function FolderCard({ folder, onOpen }: FolderCardProps) {
  const thumbBust = useAppStore((s) => s.thumbBust);
  const [imgError, setImgError] = useState(false);

  const pct =
    folder.comicCount > 0
      ? Math.round((folder.completedCount / folder.comicCount) * 100)
      : 0;

  return (
    <div
      onClick={() => onOpen(folder.relativePath)}
      className="group flex flex-col cursor-pointer select-none"
    >
      {/* Stacked folder cover effect */}
      <div className="relative pt-1.5">
        <div className="absolute top-0 left-2 right-2 h-2 rounded-t-md bg-zinc-800/80 border-t border-x border-zinc-700/60" />
        <div className="relative aspect-[2/3] w-full rounded-lg overflow-hidden bg-zinc-950 ring-1 ring-zinc-700/80 group-hover:ring-accent transition-all shadow-md">
          {folder.coverComicId && !imgError ? (
            <>
              <img
                src={thumbUrl(folder.coverComicId, thumbBust)}
                alt={folder.name}
                loading="lazy"
                decoding="async"
                onError={() => setImgError(true)}
                className="absolute inset-0 w-full h-full object-contain bg-black opacity-85 group-hover:opacity-100 group-hover:scale-[1.03] transition-all duration-300"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent pointer-events-none" />
            </>
          ) : (
            <div className="absolute inset-0 w-full h-full flex items-center justify-center bg-gradient-to-b from-zinc-900 to-zinc-950">
              <Folder className="w-12 h-12 text-zinc-700 group-hover:text-accent-text transition-colors" />
            </div>
          )}

          {/* Folder badge */}
          <div className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-black/75 border border-white/10 backdrop-blur-xs text-[10px] font-medium text-zinc-200">
            <Folder className="w-3 h-3 text-accent-text" />
            <span>{folder.comicCount}</span>
          </div>

          {/* Series progress bar */}
          {pct > 0 && (
            <div className="absolute bottom-0 inset-x-0 h-1 bg-zinc-950/80">
              <div
                className={`h-full ${
                  pct === 100 ? "bg-emerald-500" : "bg-accent"
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
          )}
        </div>
      </div>

      <div className="mt-2 px-0.5">
        <p
          className="text-xs font-semibold text-zinc-100 line-clamp-2 leading-snug group-hover:text-accent-text transition-colors"
          title={folder.name}
        >
          {folder.name}
        </p>
        <p className="text-[11px] text-zinc-500 mt-0.5">
          {folder.completedCount}/{folder.comicCount} read
        </p>
      </div>
    </div>
  );
}
