import { useEffect, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { Check, FolderOpen, Image as ImageIcon, Palette, Save, Trash2 } from "lucide-react";
import { api, singleIssueBgUrl } from "../../services/api";
import { useAppStore } from "../../stores/useAppStore";
import type { FitMode } from "../../types/models";
import { ACCENT_PRESETS } from "../../utils/theme";

const SHORTCUTS = [
  { keys: "Ctrl + Wheel / Trackpad Pinch", desc: "Smooth cursor-anchored zoom (Reader & Main Menu)" },
  { keys: "Ctrl + + / - / 0", desc: "Zoom in / Zoom out / Reset zoom" },
  { keys: "j / k or ↓ / ↑", desc: "Scroll down / up inside the current page (Vim)" },
  { keys: "h / l", desc: "Pan left/right when zoomed, or Previous / Next page (Vim)" },
  { keys: "Shift + H / L", desc: "Always Previous / Next page (Vim)" },
  { keys: "Ctrl + d / u", desc: "Half-page scroll down / up (Vim)" },
  { keys: "gg / G", desc: "Top / First page, or Last page (Vim)" },
  { keys: "← / → or A / D or Space", desc: "Previous / Next page" },
  { keys: "W / F", desc: "Fit Width / Fit Height" },
  { keys: "C", desc: "Capture & save a specific panel" },
  { keys: "T", desc: "Toggle reader toolbar visibility" },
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
  const setAccentColor = useAppStore((s) => s.setAccentColor);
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
  const [accentHex, setAccentHex] = useState(settings.accentColor);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPanelsBaseDir(settings.panelsBaseDir);
    setDefaultFitMode(settings.defaultFitMode);
    setGridZoom(settings.gridZoom);
    setSingleIssueBgImage(settings.singleIssueBgImage);
    setReaderBgBlur(settings.readerBgBlur);
    setAccentHex(settings.accentColor);
  }, [settings]);

  const handleSelectAccent = (hex: string) => {
    setAccentHex(hex);
    if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
      setAccentColor(hex);
    }
  };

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
          accentColor: accentHex,
        });
        await refreshSettings();
        bumpBgBust();
        notify("Updated default Single Issue background", "success");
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
        accentColor: accentHex,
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
        accentColor: /^#[0-9a-fA-F]{6}$/.test(accentHex)
          ? accentHex
          : settings.accentColor,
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
          Customize accent color, blurred reader & menu backgrounds, cover zoom, and panel capture
        </p>
      </header>

      <div className="flex-1 overflow-y-auto p-6 space-y-6 max-w-3xl">
        <form
          onSubmit={handleSave}
          className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-6"
        >
          {/* Accent Color Picker */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                  <Palette className="w-3.5 h-3.5 text-accent-text" />
                  Accent Color
                </label>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  Pick a preset or choose any custom color for buttons, progress bars, highlights, and selection frames.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {ACCENT_PRESETS.map((preset) => {
                const selected =
                  accentHex.toLowerCase() === preset.hex.toLowerCase();
                return (
                  <button
                    key={preset.hex}
                    type="button"
                    onClick={() => handleSelectAccent(preset.hex)}
                    title={preset.name}
                    style={{ backgroundColor: preset.hex }}
                    className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform hover:scale-110 ${
                      selected
                        ? "ring-2 ring-white ring-offset-2 ring-offset-zinc-900 scale-110"
                        : "ring-1 ring-white/15"
                    }`}
                  >
                    {selected && (
                      <Check
                        className="w-3.5 h-3.5"
                        style={{
                          color:
                            preset.hex === "#e4e4e7" ||
                            preset.hex === "#84cc16" ||
                            preset.hex === "#f59e0b"
                              ? "#09090b"
                              : "#ffffff",
                        }}
                      />
                    )}
                  </button>
                );
              })}

              {/* Custom color picker */}
              <div className="flex items-center gap-2 ml-2 pl-3 border-l border-zinc-800">
                <label className="relative cursor-pointer inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 hover:border-zinc-700 text-xs text-zinc-300">
                  <span
                    className="w-4 h-4 rounded-sm border border-white/20 shrink-0"
                    style={{ backgroundColor: accentHex }}
                  />
                  <span>Custom</span>
                  <input
                    type="color"
                    value={
                      /^#[0-9a-fA-F]{6}$/.test(accentHex) ? accentHex : "#3b82f6"
                    }
                    onChange={(e) => handleSelectAccent(e.target.value)}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                  />
                </label>

                <input
                  type="text"
                  value={accentHex}
                  onChange={(e) => handleSelectAccent(e.target.value)}
                  maxLength={7}
                  className="w-20 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs font-mono text-zinc-200 focus:outline-none focus:border-accent"
                  placeholder="#3b82f6"
                />
              </div>
            </div>
          </div>

          <hr className="border-zinc-800/80" />

          {/* Default Single Issue Reader & Menu Background */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-zinc-200">
                Default Single Issue Background (Reader & Menu)
              </label>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Shown blurred behind standalone Single Issues in the reader and Single Issues menu. If cleared, pure black is used. Per-library backgrounds can be set from each library or directly inside the reader.
              </p>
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
                <span className="font-mono text-[11px] text-accent-text">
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
                className="w-full accent-accent h-1.5 cursor-pointer"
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
              <span className="text-xs font-mono text-accent-text">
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
              className="w-full accent-accent h-1.5 cursor-pointer"
            />
            <div className="flex flex-wrap gap-1.5">
              {ZOOM_PRESETS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => setGridZoom(p.value)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                    Math.abs(gridZoom - p.value) <= 5
                      ? "bg-accent-soft border-accent text-accent-text"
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
                className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-accent"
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
                      ? "bg-accent-soft border-accent text-zinc-100"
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
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-fg text-xs font-medium rounded-lg transition-colors"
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
