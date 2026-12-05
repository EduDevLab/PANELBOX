import { useState } from "react";
import { ZoomIn, ZoomOut } from "lucide-react";
import { useAppStore } from "../stores/useAppStore";

const PRESETS = [
  { label: "S", value: 70 },
  { label: "M", value: 100 },
  { label: "L", value: 130 },
  { label: "XL", value: 165 },
] as const;

export function getCardMinWidth(gridZoom: number): number {
  return Math.max(90, Math.min(340, Math.round(165 * (gridZoom / 100))));
}

export function GridZoomControl() {
  const gridZoom = useAppStore((s) => s.settings.gridZoom);
  const setGridZoom = useAppStore((s) => s.setGridZoom);
  const [openPopover, setOpenPopover] = useState(false);

  return (
    <div className="relative">
      <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-lg px-1.5 py-0.5">
        <button
          onClick={() => setGridZoom(gridZoom - 10)}
          disabled={gridZoom <= 50}
          className="p-1 text-zinc-400 hover:text-zinc-100 disabled:opacity-30 rounded transition-colors"
          title="Smaller covers"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>

        <input
          type="range"
          min={50}
          max={200}
          step={5}
          value={gridZoom}
          onChange={(e) => setGridZoom(Number(e.target.value))}
          className="w-20 accent-indigo-500 h-1 cursor-pointer"
          title={`Cover size: ${gridZoom}% (also Ctrl + Wheel)`}
        />

        <button
          onClick={() => setGridZoom(gridZoom + 10)}
          disabled={gridZoom >= 200}
          className="p-1 text-zinc-400 hover:text-zinc-100 disabled:opacity-30 rounded transition-colors"
          title="Larger covers"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={() => setOpenPopover((o) => !o)}
          className="px-1.5 py-0.5 text-[11px] font-mono text-zinc-300 hover:text-white hover:bg-zinc-800 rounded transition-colors min-w-[40px] text-center"
          title="Choose zoom preset"
        >
          {gridZoom}%
        </button>
      </div>

      {openPopover && (
        <>
          <div
            className="fixed inset-0 z-20"
            onClick={() => setOpenPopover(false)}
          />
          <div className="absolute right-0 top-full mt-1.5 z-30 bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl p-3 w-52 space-y-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-zinc-300">Cover Zoom Size</span>
              <span className="font-mono text-indigo-400">{gridZoom}%</span>
            </div>

            <div className="grid grid-cols-4 gap-1">
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  onClick={() => {
                    setGridZoom(p.value);
                    setOpenPopover(false);
                  }}
                  className={`py-1.5 rounded-md text-xs font-medium border transition-colors ${
                    Math.abs(gridZoom - p.value) <= 5
                      ? "bg-indigo-600/20 border-indigo-500 text-indigo-300"
                      : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-100"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <p className="text-[10px] text-zinc-500">
              Tip: Hold <kbd className="px-1 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono">Ctrl</kbd> + Scroll anywhere in the grid.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
