import { useEffect, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { Check, Folder, FolderOpen, X } from "lucide-react";
import { api } from "../../services/api";
import { useAppStore } from "../../stores/useAppStore";

interface PanelCropPopoverProps {
  comicTitle: string;
  pageNumber: number;
  anchorX: number;
  anchorY: number;
  saving: boolean;
  onConfirm: (opts: {
    subfolder: string;
    label: string;
    customBaseDir?: string;
  }) => void;
  onCancel: () => void;
}

export function PanelCropPopover({
  comicTitle,
  pageNumber,
  anchorX,
  anchorY,
  saving,
  onConfirm,
  onCancel,
}: PanelCropPopoverProps) {
  const settings = useAppStore((s) => s.settings);

  const [subfolder, setSubfolder] = useState("");
  const [label, setLabel] = useState("");
  const [customBaseDir, setCustomBaseDir] = useState<string>("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void api
      .listPanelSubfolders()
      .then(setSuggestions)
      .catch(() => setSuggestions([]));
    inputRef.current?.focus();
  }, []);

  const effectiveBase = customBaseDir || settings.panelsBaseDir;

  // Keep popover comfortably within viewport bounds
  const popWidth = 340;
  const popHeight = 310;
  const left = Math.max(
    16,
    Math.min(anchorX + 12, window.innerWidth - popWidth - 16)
  );
  const top = Math.max(
    64,
    Math.min(anchorY, window.innerHeight - popHeight - 16)
  );

  const handleChooseCustomDir = async () => {
    const selected = await openDialog({
      directory: true,
      multiple: false,
      title: "Choose Folder for This Panel",
    });
    if (typeof selected === "string" && selected) {
      setCustomBaseDir(selected);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm({
      subfolder: subfolder.trim(),
      label: label.trim(),
      customBaseDir: customBaseDir || undefined,
    });
  };

  return (
    <div
      style={{ left, top, width: popWidth }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed z-50 bg-zinc-900/98 border border-zinc-700/90 rounded-xl shadow-2xl backdrop-blur-md overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
        <div>
          <h3 className="text-xs font-semibold text-zinc-100">Save Panel</h3>
          <p className="text-[11px] text-zinc-500 truncate max-w-[240px]">
            {comicTitle} · Page {pageNumber}
          </p>
        </div>
        <button
          onClick={onCancel}
          className="text-zinc-500 hover:text-zinc-200 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-4 space-y-3.5">
        <div>
          <label className="block text-[11px] font-medium text-zinc-400 mb-1">
            Subfolder (optional)
          </label>
          <input
            ref={inputRef}
            type="text"
            value={subfolder}
            onChange={(e) => setSubfolder(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                onCancel();
              }
            }}
            placeholder="e.g. Batman/Covers or leave empty"
            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500"
          />

          {suggestions.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1.5 max-h-16 overflow-y-auto">
              {suggestions.slice(0, 8).map((sf) => (
                <button
                  key={sf}
                  type="button"
                  onClick={() => setSubfolder(sf)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] border transition-colors ${
                    subfolder === sf
                      ? "bg-indigo-600/20 border-indigo-500/50 text-indigo-300"
                      : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Folder className="w-2.5 h-2.5" />
                  {sf}
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <label className="block text-[11px] font-medium text-zinc-400 mb-1">
            Panel Name (optional)
          </label>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                onCancel();
              }
            }}
            placeholder={`Auto: ${comicTitle.slice(0, 22)}_p${String(pageNumber).padStart(3, "0")}`}
            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500"
          />
        </div>

        {/* Base destination preview */}
        <div className="flex items-center justify-between gap-2 bg-zinc-950/70 border border-zinc-800/80 rounded-lg px-2.5 py-1.5">
          <div className="min-w-0">
            <p className="text-[10px] text-zinc-500 uppercase tracking-wide">
              Destination
            </p>
            <p
              className="text-[11px] text-zinc-300 truncate"
              title={
                subfolder.trim()
                  ? `${effectiveBase}/${subfolder.trim()}`
                  : effectiveBase
              }
            >
              {subfolder.trim()
                ? `${effectiveBase}/${subfolder.trim()}`
                : effectiveBase}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleChooseCustomDir()}
            className="p-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 shrink-0"
            title="Pick another folder"
          >
            <FolderOpen className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200 rounded-lg transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg transition-colors"
          >
            <Check className="w-3.5 h-3.5" />
            {saving ? "Saving..." : "Save Panel"}
          </button>
        </div>
      </form>
    </div>
  );
}
