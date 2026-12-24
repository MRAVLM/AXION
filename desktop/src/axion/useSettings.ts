import { useCallback, useEffect, useMemo, useState } from "react";
import { ACCENTS, applyBackgroundToRoot, BACKGROUND_ORDER, isHexColor } from "./theme";
import {
  DEFAULT_SETTINGS,
  type AccentId,
  type AxionSettings,
  type BackgroundId,
  type Pace,
  type ThemeMode,
} from "./types";

export const SETTINGS_KEY = "axion.settings.v1";
const ACCENT_IDS = Object.keys(ACCENTS) as AccentId[];
const PACES: Pace[] = ["Step", "Balanced", "Batch"];

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/// Migrates and validates persisted UI preferences. Unknown versions fall back to defaults
/// field-by-field so a corrupt or older settings file never breaks startup.
export function sanitizeSettings(raw: unknown): AxionSettings {
  if (typeof raw !== "object" || raw === null) return { ...DEFAULT_SETTINGS };
  const record = raw as Record<string, unknown>;
  const themeMode = asEnum<ThemeMode>(record.themeMode, ["ambient", "fixed"], asEnum<ThemeMode>(record.theme, ["ambient", "fixed"], DEFAULT_SETTINGS.themeMode));
  const accent = asEnum<AccentId>(record.accent, ACCENT_IDS, asEnum<AccentId>(record.fixedAccent, ACCENT_IDS, DEFAULT_SETTINGS.accent));
  return {
    version: 1,
    language: asEnum(record.language, ["auto", "en", "fa", "ru", "ar", "tr", "de", "fr", "es", "zh", "ja", "ko", "it", "pt"] as const, DEFAULT_SETTINGS.language),
    themeMode,
    accent,
    glass: asBool(record.glass, DEFAULT_SETTINGS.glass),
    background: asEnum<BackgroundId>(record.background, BACKGROUND_ORDER, DEFAULT_SETTINGS.background),
    customBackground: typeof record.customBackground === "string" && isHexColor(record.customBackground) ? record.customBackground : DEFAULT_SETTINGS.customBackground,
    reduceMotion: asBool(record.reduceMotion, DEFAULT_SETTINGS.reduceMotion),
    performanceMode: asBool(record.performanceMode, DEFAULT_SETTINGS.performanceMode),
    density: asEnum(record.density, ["compact", "comfortable"] as const, DEFAULT_SETTINGS.density),
    fontSize: clamp(record.fontSize, 12, 18, DEFAULT_SETTINGS.fontSize),
    startup: asEnum(record.startup, ["last", "projects"] as const, DEFAULT_SETTINGS.startup),
    defaultPace: asEnum(record.defaultPace ?? record.pace, PACES, DEFAULT_SETTINGS.defaultPace),
    agentProvider: asEnum(record.agentProvider, ["deepseek", "openai", "anthropic"] as const, DEFAULT_SETTINGS.agentProvider),
    dryRunDefault: asBool(record.dryRunDefault ?? record.dryRun, DEFAULT_SETTINGS.dryRunDefault),
    verbose: asBool(record.verbose, DEFAULT_SETTINGS.verbose),
    inspectorWidth: clamp(record.inspectorWidth, 240, 520, DEFAULT_SETTINGS.inspectorWidth),
    sidebarCollapsed: asBool(record.sidebarCollapsed, DEFAULT_SETTINGS.sidebarCollapsed),
    inspectorCollapsed: asBool(record.inspectorCollapsed, DEFAULT_SETTINGS.inspectorCollapsed),
    defaultWorkspace: typeof record.defaultWorkspace === "string" && record.defaultWorkspace.trim().length > 0 ? record.defaultWorkspace : null,
    browserChromePath: typeof record.browserChromePath === "string" ? record.browserChromePath : DEFAULT_SETTINGS.browserChromePath,
    browserAutoLaunch: asBool(record.browserAutoLaunch, DEFAULT_SETTINGS.browserAutoLaunch),
    browserReuseTab: asBool(record.browserReuseTab, DEFAULT_SETTINGS.browserReuseTab),
  };
}

export function loadSettings(storage?: Pick<Storage, "getItem">): AxionSettings {
  const store = storage ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
  if (!store) return { ...DEFAULT_SETTINGS };
  try {
    const raw = store.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AxionSettings, storage?: Pick<Storage, "setItem">): void {
  const store = storage ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
  if (!store) return;
  try {
    store.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // A full or blocked storage must not break the UI.
  }
}

export interface SettingsController {
  settings: AxionSettings;
  update: (patch: Partial<AxionSettings>) => void;
  reset: () => void;
}

export function useSettings(): SettingsController {
  const [settings, setSettings] = useState<AxionSettings>(() => loadSettings());

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  // Apply appearance preferences to the document root without touching React state trees.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.density = settings.density;
    root.dataset.glass = settings.glass ? "on" : "off";
    root.dataset.performance = settings.performanceMode ? "on" : "off";
    root.dataset.reduceMotion = settings.reduceMotion ? "on" : "off";
    root.style.setProperty("--font-size-base", `${settings.fontSize}px`);
    applyBackgroundToRoot(settings, root);
  }, [settings.density, settings.glass, settings.performanceMode, settings.reduceMotion, settings.fontSize, settings.language, settings.background, settings.customBackground]);

  const update = useCallback((patch: Partial<AxionSettings>) => {
    setSettings((previous) => sanitizeSettings({ ...previous, ...patch, version: 1 }));
  }, []);

  const reset = useCallback(() => {
    setSettings({ ...DEFAULT_SETTINGS });
  }, []);

  return useMemo(() => ({ settings, update, reset }), [settings, update, reset]);
}
