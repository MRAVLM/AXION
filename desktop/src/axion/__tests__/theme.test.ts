import { describe, expect, it } from "vitest";
import { ACCENTS, ACCENT_ORDER, BACKGROUNDS, BACKGROUND_ORDER, STATUS_ACCENT, STATUS_LABEL, accentForSettings, applyAccentToRoot, applyBackgroundToRoot, backgroundForSettings, isHexColor, resolveAccent } from "../theme";
import { DEFAULT_SETTINGS, type AgentStatus } from "../types";

describe("Ambient Theme Engine", () => {
  it("maps every real agent state to the approved accent", () => {
    expect(STATUS_ACCENT).toEqual({
      idle: "titanium",
      starting: "violet",
      thinking: "violet",
      executing: "ocean",
      waiting_approval: "champagne",
      completed: "emerald",
      failed: "crimson",
      stopped: "titanium",
    });
    expect(ACCENTS.titanium.hex).toBe("#AEB7C4");
    expect(ACCENTS.violet.hex).toBe("#A78BFA");
    expect(ACCENTS.ocean.hex).toBe("#61A9E8");
    expect(ACCENTS.champagne.hex).toBe("#E8B96C");
    expect(ACCENTS.emerald.hex).toBe("#62C99B");
    expect(ACCENTS.crimson.hex).toBe("#D87580");
    expect(ACCENTS.arctic.hex).toBe("#7DD3FC");
  });

  it("has a label for every state and offers all seven user accents", () => {
    const states: AgentStatus[] = ["idle", "starting", "thinking", "executing", "waiting_approval", "completed", "failed", "stopped"];
    for (const state of states) expect(STATUS_LABEL[state]).toBeTruthy();
    expect(ACCENT_ORDER).toEqual(["titanium", "champagne", "ocean", "violet", "emerald", "crimson", "arctic"]);
  });

  it("resolves ambient colors from state and fixed colors from the user setting", () => {
    expect(resolveAccent("ambient", "arctic", "thinking")).toBe("violet");
    expect(resolveAccent("ambient", "arctic", "executing")).toBe("ocean");
    expect(resolveAccent("ambient", "arctic", "waiting_approval")).toBe("champagne");
    expect(resolveAccent("fixed", "arctic", "thinking")).toBe("arctic");
    expect(resolveAccent("fixed", "arctic", "failed")).toBe("arctic");
    expect(accentForSettings({ ...DEFAULT_SETTINGS, themeMode: "fixed", accent: "emerald" }, "failed")).toBe("emerald");
    expect(accentForSettings({ ...DEFAULT_SETTINGS, themeMode: "ambient" }, "completed")).toBe("emerald");
  });

  it("writes the accent to the root element without React state", () => {
    const props: Record<string, string> = {};
    const root = {
      dataset: {} as Record<string, string>,
      style: {
        setProperty(key: string, value: string) {
          props[key] = value;
        },
      },
    } as unknown as HTMLElement;
    applyAccentToRoot("champagne", "waiting_approval", root);
    expect(props["--accent"]).toBe("#E8B96C");
    expect(props["--accent-rgb"]).toBe("232, 185, 108");
    expect(root.dataset.agentState).toBe("waiting_approval");
    expect(root.dataset.accent).toBe("champagne");
  });

  it("offers logo-palette background presets plus a validated custom color", () => {
    expect(BACKGROUND_ORDER).toEqual(["midnight", "nebula", "aurora", "abyss", "forest", "ember", "custom"]);
    for (const id of BACKGROUND_ORDER) expect(BACKGROUNDS[id].base).toMatch(/^#[0-9A-F]{6}$/i);
    expect(backgroundForSettings({ background: "aurora", customBackground: "#000000" })).toEqual({ base: BACKGROUNDS.aurora.base, top: BACKGROUNDS.aurora.top, glow: BACKGROUNDS.aurora.glow });
    expect(backgroundForSettings({ background: "custom", customBackground: "#112233" })).toMatchObject({ base: "#112233" });
    expect(backgroundForSettings({ background: "custom", customBackground: "not-a-color" }).base).toBe(BACKGROUNDS.custom.base);
    expect(isHexColor("#A1B2C3")).toBe(true);
    expect(isHexColor("#12345")).toBe(false);
    expect(isHexColor("red")).toBe(false);
  });

  it("writes background variables and the background dataset on the root", () => {
    const props: Record<string, string> = {};
    const root = {
      dataset: {} as Record<string, string>,
      style: {
        setProperty(key: string, value: string) {
          props[key] = value;
        },
      },
    } as unknown as HTMLElement;
    applyBackgroundToRoot({ background: "forest", customBackground: "#000000" }, root);
    expect(props["--bg-main"]).toBe("#07130F");
    expect(props["--bg-top"]).toBe("#103128");
    expect(props["--bg-glow"]).toBe("#62C99B");
    expect(root.dataset.background).toBe("forest");
  });
});
