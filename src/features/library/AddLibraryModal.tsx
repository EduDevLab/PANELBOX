import { useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { FolderOpen, Image as ImageIcon, X } from "lucide-react";
import { api } from "../../services/api";
import { useAppStore } from "../../stores/useAppStore";

interface AddLibraryModalProps {
  onClose: () => void;
}

export function AddLibraryModal({ onClose }: AddLibraryModalProps) {
  const [name, setName] = useState("");
  const [path, setPath] = useState("");
  const [bgPath, setBgPath] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshLibraries = useAppStore((s) => s.refreshLibraries);
  const setView = useAppStore((s) => s.setView);
  const notify = useAppStore((s) => s.notify);

  const handleBrowseFolder = async () => {
    const selected = await openDialog({
      directory: true,
      multiple: false,
      title: "Select Comic Library Folder",
    });
    if (typeof selected === "string" && selected) {
      setPath(selected);
      if (!name.trim()) {
        const parts = selected.split(/[/\\]/).filter(Boolean);
        const suggested = parts[parts.length - 1] ?? "";
        setName(suggested);
      }
      setError(null);
    }
  };

  const handleBrowseBg = async () => {
    const selected = await openDialog({
      directory: false,
      multiple: false,
      title: "Select Reader Background Image (Optional)",
      filters: [
        {
          name: "Images",
          extensions: ["png", "jpg", "jpeg", "webp", "bmp", "avif"],
        },
      ],
    });
    if (typeof selected === "string" && selected) {
      setBgPath(selected);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!path.trim()) {
      setError("Please select a folder first.");
      return;
    }
    if (!name.trim()) {
      setError("Please choose a name for this library.");
      return;
    }

    setIsSaving(true);
    setError(null);
    try {
      const created = await api.addLibrary(
        name.trim(),
        path.trim(),
        bgPath.trim() || null
      );
      await refreshLibraries();
      setView({ type: "library", libraryId: created.id, subpath: "" });
      notify(
        `Added "${created.name}" (${created.comicCount} comics found)`,
        "success"
      );
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
      <div className="w-full max-w-md bg-zinc-900 border border-zinc-800 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800/80">
          <h2 className="text-sm font-semibold text-zinc-100">Add Library</h2>
          <button
            onClick={onClose}
            className="text-zinc-500 hover:text-zinc-200 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">
              Folder Location
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={path}
                onChange={(e) => setPath(e.target.value)}
                placeholder="/path/to/your/comics"
                className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={handleBrowseFolder}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm font-medium rounded-lg transition-colors shrink-0"
              >
                <FolderOpen className="w-4 h-4" />
                Browse
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">
              Library Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Daredevil, Batman, Indies..."
              autoFocus
              className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500"
            />
            <p className="text-[11px] text-zinc-500 mt-1.5">
              Choose any display name you want — independent of the folder name on disk.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">
              Reader Background Image (optional)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={bgPath}
                onChange={(e) => setBgPath(e.target.value)}
                placeholder="Leave empty for pure black"
                className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={handleBrowseBg}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium rounded-lg transition-colors shrink-0"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                Image
              </button>
            </div>
            <p className="text-[11px] text-zinc-500 mt-1">
              Shown softly blurred behind comic pages when reading from this library.
            </p>
          </div>

          {error && (
            <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-zinc-400 hover:text-zinc-200 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-4 py-2 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg transition-colors"
            >
              {isSaving ? "Scanning..." : "Add Library"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
