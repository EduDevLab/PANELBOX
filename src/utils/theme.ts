export const ACCENT_PRESETS = [
  { name: "Cobalt", hex: "#3b82f6" },
  { name: "Crimson", hex: "#ef4444" },
  { name: "Emerald", hex: "#10b981" },
  { name: "Amber", hex: "#f59e0b" },
  { name: "Cyan", hex: "#06b6d4" },
  { name: "Orange", hex: "#f97316" },
  { name: "Rose", hex: "#f43f5e" },
  { name: "Lime", hex: "#84cc16" },
  { name: "Silver", hex: "#e4e4e7" },
] as const;

function parseHex(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [59, 130, 246]; // fallback Cobalt #3b82f6
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

function toHex(r: number, g: number, b: number): string {
  const clamp = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

function mix(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

export function applyAccentColor(hex: string): void {
  const [r, g, b] = parseHex(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

  const hoverRgb =
    luminance > 0.72
      ? mix([r, g, b], [0, 0, 0], 0.14)
      : mix([r, g, b], [255, 255, 255], 0.15);

  const textRgb: [number, number, number] =
    luminance < 0.45
      ? mix([r, g, b], [255, 255, 255], 0.32)
      : [r, g, b];

  const fg = luminance > 0.56 ? "#09090b" : "#ffffff";

  const root = document.documentElement.style;
  root.setProperty("--accent", toHex(r, g, b));
  root.setProperty("--accent-hover", toHex(...hoverRgb));
  root.setProperty("--accent-soft", `rgba(${r}, ${g}, ${b}, 0.16)`);
  root.setProperty("--accent-border", `rgba(${r}, ${g}, ${b}, 0.5)`);
  root.setProperty("--accent-text", toHex(...textRgb));
  root.setProperty("--accent-fg", fg);
}
