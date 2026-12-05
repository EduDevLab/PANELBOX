import { useEffect, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { FolderOpen, Image as ImageIcon, Save, Trash2 } from "lucide-react";
import { api, singleIssueBgUrl } from "../../services/api";
import { useAppStore } from "../../stores/useAppStore";
import type { FitMode } from "../../types/models";

const SHORTCUTS = [
  { keys: "Ctrl + Wheel", desc: "Zoom in/out (in Reader or Main Menu grid)" },
  { keys: "← / → or A / D", desc: "Previous / Next page" },
  { keys: "Space / Shift+Space", desc: "Next / Previous page" },
  { keys: "W / F", desc: "Fit Width / Fit Height" },
  { keys: "0 / + / -", desc: "Reset zoom / Zoom in / Zoom out" },
  { keys: "C", desc: "Capture & save a specific panel" },
  { keys: "H", desc: "Toggle reader toolbar visibility" },
  { keys: "Ctrl + O", desc: "Open a standalone Single Issue file" },
  { keys: "Esc", desc: "Cancel crop or return to library" },
];

const ZOOM_PRESETS = [
  { label: "Small (70%)", value: 70 },
  { label: "Medium (100%)", value: 100 },
  { label: "Large (130%)", value: 130 },
  { label: "XL (165%)", value: 165 },
];

export function SettingsView() {
  const settings = useAppStore((s) => s.settings);
  const bgBust = useAppStore((s) => s.bgBust);
  const bumpBgBust = useAppStore((s) => s.bumpBgBust);
  const refreshSettings = useAppStore((s) => s.refreshSettings);
  const notify = useAppStore((s) => s.notify);

  const [panelsBaseDir, setPanelsBaseDir] = useState(settings.panelsBaseDir);
  const [defaultFitMode, setDefaultFitMode] = useState<FitMode>(
    settings.defaultFitMode
  );
  const [gridZoom, setGridZoom] = useState(settings.gridZoom);
  const [singleIssueBgImage, setSingleIssueBgImage] = useState(
    settings.singleIssueBgImage
  );
  const [readerBgBlur, setReaderBgBlur] = useState(settings.readerBgBlur);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPanelsBaseDir(settings.panelsBaseDir);
    setDefaultFitMode(settings.defaultFitMode);
    setGridZoom(settings.gridZoom);
    setSingleIssueBgImage(settings.singleIssueBgImage);
    setReaderBgBlur(settings.readerBgBlur);
  }, [settings]);

  const handleBrowsePanelsDir = async () => {
    const selected = await openDialog({
      directory: true,
      multiple: false,
      title: "Select Default Folder for Saved Panels",
    });
    if (typeof selected === "string" && selected) {
      setPanelsBaseDir(selected);
    }
  };

  const handleChooseSingleIssueBg = async () => {
    const selected = await openDialog({
      directory: false,
      multiple: false,
      title: "Select Default Background Image for Single Issues",
      filters: [
        {
          name: "Images",
          extensions: ["png", "jpg", "jpeg", "webp", "bmp", "avif"],
        },
      ],
    });
    if (typeof selected === "string" && selected) {
      setSingleIssueBgImage(selected);
      try {
        await api.updateSettings({
          panelsBaseDir: panelsBaseDir.trim(),
          defaultFitMode,
          gridZoom,
          singleIssueBgImage: selected,
          readerBgBlur,
        });
        await refreshSettings();
        bumpBgBust();
        notify("Updated default Single Issue reader background", "success");
      } catch (err) {
        notify(`Failed to save background: ${String(err)}`, "error");
      }
    }
  };

  const handleClearSingleIssueBg = async () => {
    setSingleIssueBgImage("");
    try {
      await api.updateSettings({
        panelsBaseDir: panelsBaseDir.trim(),
        defaultFitMode,
        gridZoom,
        singleIssueBgImage: "",
        readerBgBlur,
      });
      await refreshSettings();
      bumpBgBust();
      notify("Cleared default Single Issue background (pure black)", "info");
    } catch (err) {
      notify(`Failed to clear background: ${String(err)}`, "error");
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateSettings({
        panelsBaseDir: panelsBaseDir.trim(),
        defaultFitMode,
        gridZoom,
        singleIssueBgImage: singleIssueBgImage.trim(),
        readerBgBlur,
      });
      await refreshSettings();
      bumpBgBust();
      notify("Settings saved", "success");
    } catch (err) {
      notify(`Failed to save settings: ${String(err)}`, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full">
      <header className="px-6 py-4 border-b border-zinc-800/80 shrink-0">
        <h1 className="text-sm font-semibold text-zinc-100">Settings</h1>
        <p className="text-[11px] text-zinc-500 mt-0.5">
          Configure reader backgrounds, main menu zoom, panel capture destination, and reader behavior
        </p>
      </header>

      <div className="flex-1 overflow-y-auto p-6 space-y-6 max-w-3xl">
        <form
          onSubmit={handleSave}
          className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-6"
        >
          {/* Default Single Issue Reader Background */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <label className="block text-xs font-medium text-zinc-200">
                  Default Single Issue Reader Background
                </label>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  Shown blurred behind standalone Single Issues. If cleared, the reader background is pure black. Per-library backgrounds can be set from each library.
                </p>
              </div>
            </div>

            {/* Live blurred preview */}
            <div className="relative h-36 w-full rounded-xl overflow-hidden bg-black border border-zinc-800 flex items-center justify-center">
              {singleIssueBgImage ? (
                <>
                  <img
                    key={bgBust}
                    src={singleIssueBgUrl(bgBust)}
                    alt="Single Issue background preview"
                    style={{ filter: `blur(${readerBgBlur}px)` }}
                    className="absolute inset-0 w-full h-full object-cover scale-110"
                  />
                  <div className="absolute inset-0 bg-black/45" />
                </>
              ) : null}

              <div className="relative z-10 w-16 h-24 rounded bg-zinc-900 border border-zinc-700/80 shadow-2xl flex flex-col items-center justify-center text-[9px] text-zinc-400">
                <span>Comic Page</span>
                {!singleIssueBgImage && (
                  <span className="text-[8px] text-zinc-600 mt-0.5">Black</span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={singleIssueBgImage || "No image selected (pure black)"}
                className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-400 focus:outline-none truncate"
              />
              <button
                type="button"
                onClick={() => void handleChooseSingleIssueBg()}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium rounded-lg transition-colors shrink-0"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                {singleIssueBgImage ? "Change" : "Choose Image"}
              </button>
              {singleIssueBgImage && (
                <button
                  type="button"
                  onClick={() => void handleClearSingleIssueBg()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 text-xs font-medium rounded-lg transition-colors shrink-0"
                  title="Reset to pure black"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear
                </button>
              )}
            </div>

            {/* Blur slider */}
            <div className="pt-1">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-zinc-400">Background Blur Strength</span>
                <span className="font-mono text-[11px] text-indigo-400">
                  {readerBgBlur}px
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={44}
                step={2}
                value={readerBgBlur}
                onChange={(e) => setReaderBgBlur(Number(e.target.value))}
                className="w-full accent-indigo-500 h-1.5 cursor-pointer"
              />
            </div>
          </div>

          <hr className="border-zinc-800/80" />

          {/* Main Menu Grid Zoom */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-medium text-zinc-200">
                Main Menu Cover Zoom Size
              </label>
              <span className="text-xs font-mono text-indigo-400">
                {gridZoom}%
              </span>
            </div>
            <input
              type="range"
              min={50}
              max={200}
              step={5}
              value={gridZoom}
              onChange={(e) => setGridZoom(Number(e.target.value))}
              className="w-full accent-indigo-500 h-1.5 cursor-pointer"
            />
            <div className="flex flex-wrap gap-1.5">
              {ZOOM_PRESETS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => setGridZoom(p.value)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                    Math.abs(gridZoom - p.value) <= 5
                      ? "bg-indigo-600/20 border-indigo-500 text-indigo-300"
                      : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <hr className="border-zinc-800/80" />

          {/* Panels Destination Folder */}
          <div>
            <label className="block text-xs font-medium text-zinc-200 mb-1.5">
              Default Saved Panels Folder
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={panelsBaseDir}
                onChange={(e) => setPanelsBaseDir(e.target.value)}
                className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={() => void handleBrowsePanelsDir()}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium rounded-lg transition-colors"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Browse
              </button>
            </div>
            <p className="text-[11px] text-zinc-500 mt-1.5">
              Cropped panels are saved here in lossless PNG format. You can still pick a subfolder or override the folder from the quick popover when cropping.
            </p>
          </div>

          {/* Default Fit Mode */}
          <div>
            <label className="block text-xs font-medium text-zinc-200 mb-1.5">
              Default Reader Fit Mode
            </label>
            <div className="grid grid-cols-2 gap-3 max-w-sm">
              {(
                [
                  { id: "fit-width", label: "Fit Width", sub: "Best for reading detail" },
                  { id: "fit-height", label: "Fit Height", sub: "See full page at once" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDefaultFitMode(opt.id)}
                  className={`text-left p-3 rounded-lg border transition-colors ${
                    defaultFitMode === opt.id
                      ? "bg-indigo-600/15 border-indigo-500 text-zinc-100"
                      : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:border-zinc-700"
                  }`}
                >
                  <p className="text-xs font-medium">{opt.label}</p>
                  <p className="text-[11px] text-zinc-500 mt-0.5">{opt.sub}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? "Saving..." : "Save Settings"}
            </button>
          </div>
        </form>

        {/* Keyboard shortcuts card */}
        <section className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-3">
            Keyboard Shortcuts
          </h2>
          <div className="divide-y divide-zinc-800/70">
            {SHORTCUTS.map((s) => (
              <div
                key={s.keys}
                className="py-2.5 flex items-center justify-between gap-4 text-xs"
              >
                <span className="text-zinc-300">{s.desc}</span>
                <kbd className="px-2 py-1 rounded bg-zinc-950 border border-zinc-800 font-mono text-[11px] text-zinc-300 shrink-0">
                  {s.keys}
                </kbd>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
