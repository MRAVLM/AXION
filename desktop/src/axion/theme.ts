import type { AccentId, AgentStatus, AxionSettings, BackgroundId, ThemeMode } from "./types";

export interface AccentDefinition {
  id: AccentId;
  label: string;
  hex: string;
  rgb: [number, number, number];
  description: string;
}

export const ACCENTS: Record<AccentId, AccentDefinition> = {
  titanium: { id: "titanium", label: "Titanium", hex: "#AEB7C4", rgb: [174, 183, 196], description: "Neutral, calm" },
  violet: { id: "violet", label: "Violet", hex: "#A78BFA", rgb: [167, 139, 250], description: "Thinking" },
  ocean: { id: "ocean", label: "Ocean", hex: "#61A9E8", rgb: [97, 169, 232], description: "Executing" },
  champagne: { id: "champagne", label: "Champagne", hex: "#E8B96C", rgb: [232, 185, 108], description: "Approval" },
  emerald: { id: "emerald", label: "Emerald", hex: "#62C99B", rgb: [98, 201, 155], description: "Success" },
  crimson: { id: "crimson", label: "Crimson", hex: "#D87580", rgb: [216, 117, 128], description: "Error" },
  arctic: { id: "arctic", label: "Arctic", hex: "#7DD3FC", rgb: [125, 211, 252], description: "Cool light blue" },
};

export const ACCENT_ORDER: AccentId[] = ["titanium", "champagne", "ocean", "violet", "emerald", "crimson", "arctic"];

/// The Ambient Theme Engine table. Only real agent states map to an accent.
export const STATUS_ACCENT: Record<AgentStatus, AccentId> = {
  idle: "titanium",
  starting: "violet",
  thinking: "violet",
  executing: "ocean",
  waiting_approval: "champagne",
  completed: "emerald",
  failed: "crimson",
  stopped: "titanium",
};

export const STATUS_LABEL: Record<AgentStatus, string> = {
  idle: "Idle",
  starting: "Starting",
  thinking: "Thinking",
  executing: "Executing",
  waiting_approval: "Waiting approval",
  completed: "Completed",
  failed: "Error",
  stopped: "Stopped",
};

export function resolveAccent(mode: ThemeMode, fixed: AccentId, status: AgentStatus): AccentId {
  return mode === "ambient" ? STATUS_ACCENT[status] : fixed;
}

export function accentForSettings(settings: AxionSettings, status: AgentStatus): AccentId {
  return resolveAccent(settings.themeMode, settings.accent, status);
}

export interface BackgroundDefinition {
  id: BackgroundId;
  label: string;
  faLabel: string;
  base: string;
  top: string;
  glow: string;
}

/// Background themes are derived from the logo palette (violet #A78BFA → cyan #7DD3FC).
export const BACKGROUNDS: Record<BackgroundId, BackgroundDefinition> = {
  midnight: { id: "midnight", label: "Midnight", faLabel: "نیمه‌شب", base: "#0A0C16", top: "#17143A", glow: "#A78BFA" },
  nebula: { id: "nebula", label: "Nebula", faLabel: "سحابی", base: "#0D0A1C", top: "#2A1650", glow: "#C084FC" },
  aurora: { id: "aurora", label: "Aurora", faLabel: "شفق", base: "#06121A", top: "#0D3445", glow: "#7DD3FC" },
  abyss: { id: "abyss", label: "Abyss", faLabel: "اقیانوس", base: "#060A14", top: "#0F2147", glow: "#61A9E8" },
  forest: { id: "forest", label: "Forest", faLabel: "جنگل", base: "#07130F", top: "#103128", glow: "#62C99B" },
  ember: { id: "ember", label: "Ember", faLabel: "ذغال", base: "#140B0E", top: "#341A20", glow: "#E8B96C" },
  custom: { id: "custom", label: "Custom", faLabel: "دلخواه", base: "#0A0C16", top: "#15142E", glow: "#A78BFA" },
};

export const BACKGROUND_ORDER: BackgroundId[] = ["midnight", "nebula", "aurora", "abyss", "forest", "ember", "custom"];

export function isHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value);
}

function rgbOf(hex: string): [number, number, number] {
  const clean = isHexColor(hex) ? hex.slice(1) : "0A0C16";
  return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
}

function mix(a: string, b: string, amount: number): string {
  const ra = rgbOf(a);
  const rb = rgbOf(b);
  const to = (index: number) => Math.round(ra[index] + (rb[index] - ra[index]) * amount).toString(16).padStart(2, "0");
  return `#${to(0)}${to(1)}${to(2)}`.toUpperCase();
}

/// Resolves the active background pair. Presets use the logo colors; custom derives a
/// lighter top tone from the chosen base color so the gradient still reads as glass.
export function backgroundForSettings(settings: Pick<AxionSettings, "background" | "customBackground">): { base: string; top: string; glow: string } {
  if (settings.background === "custom") {
    const base = isHexColor(settings.customBackground) ? settings.customBackground : BACKGROUNDS.custom.base;
    return { base, top: mix(base, "#A78BFA", 0.28), glow: "#A78BFA" };
  }
  const def = BACKGROUNDS[settings.background] ?? BACKGROUNDS.midnight;
  return { base: def.base, top: def.top, glow: def.glow };
}

export function applyBackgroundToRoot(settings: Pick<AxionSettings, "background" | "customBackground">, root: HTMLElement = document.documentElement): void {
  const { base, top, glow } = backgroundForSettings(settings);
  root.style.setProperty("--bg-main", base);
  root.style.setProperty("--bg-top", top);
  root.style.setProperty("--bg-sidebar", mix(base, "#0B0D16", 0.35));
  root.style.setProperty("--bg-glow", glow);
  root.dataset.background = settings.background;
}

/// Applies the accent on the document root. Keeping this out of React state means changing
/// the ambient color never re-renders the page tree.
export function applyAccentToRoot(accent: AccentId, status: AgentStatus, root: HTMLElement = document.documentElement): void {
  const def = ACCENTS[accent] ?? ACCENTS.titanium;
  root.style.setProperty("--accent", def.hex);
  root.style.setProperty("--accent-rgb", def.rgb.join(", "));
  root.dataset.agentState = status;
  root.dataset.accent = def.id;
}
