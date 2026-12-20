import type { AccentId, AgentStatus, AxionSettings, ThemeMode } from "./types";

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

/// Applies the accent on the document root. Keeping this out of React state means changing
/// the ambient color never re-renders the page tree.
export function applyAccentToRoot(accent: AccentId, status: AgentStatus, root: HTMLElement = document.documentElement): void {
  const def = ACCENTS[accent] ?? ACCENTS.titanium;
  root.style.setProperty("--accent", def.hex);
  root.style.setProperty("--accent-rgb", def.rgb.join(", "));
  root.dataset.agentState = status;
  root.dataset.accent = def.id;
}
