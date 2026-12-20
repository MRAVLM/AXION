import { describe, expect, it } from "vitest";
import { SETTINGS_KEY, loadSettings, sanitizeSettings, saveSettings } from "../useSettings";
import { DEFAULT_SETTINGS } from "../types";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    data,
  };
}

describe("settings persistence and migration", () => {
  it("returns defaults for empty, corrupt or non-object data", () => {
    expect(loadSettings(memoryStorage())).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(memoryStorage({ [SETTINGS_KEY]: "{not json" }))).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(memoryStorage({ [SETTINGS_KEY]: "42" }))).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it("migrates the earlier field names and drops invalid values", () => {
    const migrated = sanitizeSettings({
      version: 0,
      theme: "fixed",
      fixedAccent: "ocean",
      pace: "Batch",
      dryRun: true,
      density: "compact",
      fontSize: 99,
      inspectorWidth: 10,
      language: "fa",
      reduceMotion: true,
      themeMode: "nonsense",
    });
    expect(migrated.themeMode).toBe("fixed");
    expect(migrated.accent).toBe("ocean");
    expect(migrated.defaultPace).toBe("Batch");
    expect(migrated.dryRunDefault).toBe(true);
    expect(migrated.density).toBe("compact");
    expect(migrated.fontSize).toBe(18);
    expect(migrated.inspectorWidth).toBe(240);
    expect(migrated.language).toBe("fa");
    expect(migrated.reduceMotion).toBe(true);
    expect(migrated.version).toBe(1);
    // Explicit themeMode wins over the legacy theme key when both are valid.
    expect(sanitizeSettings({ theme: "fixed", themeMode: "ambient" }).themeMode).toBe("ambient");
  });

  it("sanitizes background theme and custom background color", () => {
    expect(sanitizeSettings({ background: "aurora", customBackground: "#112233" })).toMatchObject({ background: "aurora", customBackground: "#112233" });
    expect(sanitizeSettings({ background: "neon", customBackground: "bad" })).toMatchObject({ background: "midnight", customBackground: "#0A0C16" });
  });

  it("falls back per field for unknown accents and clamps ranges", () => {
    const cleaned = sanitizeSettings({ accent: "neon", themeMode: "ambient", fontSize: 6, inspectorWidth: 9999, density: "tiny" });
    expect(cleaned.accent).toBe("titanium");
    expect(cleaned.fontSize).toBe(12);
    expect(cleaned.inspectorWidth).toBe(520);
    expect(cleaned.density).toBe("comfortable");
  });

  it("round-trips through storage and always saves version 1", () => {
    const storage = memoryStorage();
    const custom = { ...DEFAULT_SETTINGS, themeMode: "fixed" as const, accent: "emerald" as const, fontSize: 16 };
    saveSettings(custom, storage);
    expect(JSON.parse(storage.data.get(SETTINGS_KEY) ?? "{}").version).toBe(1);
    expect(loadSettings(storage)).toEqual(custom);
  });

  it("survives a storage that throws", () => {
    const broken = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("quota"); },
    };
    expect(loadSettings(broken)).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings(DEFAULT_SETTINGS, broken)).not.toThrow();
  });
});
