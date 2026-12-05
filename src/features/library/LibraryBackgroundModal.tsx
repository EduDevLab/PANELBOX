import { useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { Image as ImageIcon, Trash2, X } from "lucide-react";
import { api, libraryBgUrl } from "../../services/api";
import { useAppStore } from "../../stores/useAppStore";
import type { Library } from "../../types/models";

interface LibraryBackgroundModalProps {
  library: Library;
  onClose: () => void;
}

export function LibraryBackgroundModal({
  library,
  onClose,
}: LibraryBackgroundModalProps) {
  const settings = useAppStore((s) => s.settings);
  const bgBust = useAppStore((s) => s.bgBust);
  const bumpBgBust = useAppStore((s) => s.bumpBgBust);
  const refreshLibraries = useAppStore((s) => s.refreshLibraries);
  const notify = useAppStore((s) => s.notify);

  const [bgPath, setBgPath] = useState<string>(library.backgroundImage ?? "");
  const [saving, setSaving] = useState(false);

  const handleChooseImage = async () => {
    const selected = await openDialog({
      multiple: false,
      directory: false,
      title: `Select Reader Background for "${library.name}"`,
      filters: [
        {
          name: "Images",
          extensions: ["png", "jpg", "jpeg", "webp", "bmp", "avif"],
        },
      ],
    });
    if (typeof selected === "string" && selected) {
      setSaving(true);
      try {
        await api.setLibraryBackground(library.id, selected);
        setBgPath(selected);
        await refreshLibraries();
        bumpBgBust();
        notify(`Updated reader background for "${library.name}"`, "success");
      } catch (err) {
        notify(`Failed to set background: ${String(err)}`, "error");
      } finally {
        setSaving(false);
      }
    }
  };

  const handleClear = async () => {
    setSaving(true);
    try {
      await api.setLibraryBackground(library.id, null);
      setBgPath("");
      await refreshLibraries();
      bumpBgBust();
      notify(`Background cleared — reader will use pure black`, "info");
    } catch (err) {
      notify(`Failed to clear background: ${String(err)}`, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-zinc-900 border border-zinc-800 rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Reader Background
            </h2>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Library: <span className="text-zinc-300">{library.name}</span>
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-zinc-500 hover:text-zinc-200 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Live blurred reader preview */}
          <div className="relative h-44 w-full rounded-xl overflow-hidden bg-black border border-zinc-800 flex items-center justify-center">
            {bgPath ? (
              <>
                <img
                  key={bgBust}
                  src={libraryBgUrl(library.id, bgBust)}
                  alt="Reader background preview"
                  style={{ filter: `blur(${settings.readerBgBlur}px)` }}
                  className="absolute inset-0 w-full h-full object-cover scale-110"
                />
                <div className="absolute inset-0 bg-black/45" />
              </>
            ) : null}

            {/* Mock mini comic page in center */}
            <div className="relative z-10 w-20 h-30 rounded bg-zinc-900 border border-zinc-700/80 shadow-2xl flex flex-col items-center justify-center text-[10px] text-zinc-400">
              <span>Comic Page</span>
              {!bgPath && (
                <span className="text-[9px] text-zinc-600 mt-1">Pure Black</span>
              )}
            </div>
          </div>

          <div className="text-[11px] text-zinc-400 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 truncate">
            {bgPath ? bgPath : "No image selected (pure black background)"}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            {bgPath ? (
              <button
                onClick={() => void handleClear()}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-400 hover:bg-rose-500/10 border border-rose-500/20 rounded-lg transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear (Black)
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                onClick={onClose}
                className="px-3 py-2 text-xs font-medium text-zinc-400 hover:text-zinc-200 rounded-lg"
              >
                Done
              </button>
              <button
                onClick={() => void handleChooseImage()}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-fg text-xs font-medium rounded-lg transition-colors"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                {bgPath ? "Change Image" : "Choose Image"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
