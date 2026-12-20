import { describe, expect, it } from "vitest";
import { filterCommands } from "../commandFilter";
import type { CommandItem } from "../components/CommandPalette";

const item = (id: string, group: string, title: string, extra: Partial<CommandItem> = {}): CommandItem =>
  ({ id, group, title, icon: (() => null) as unknown as CommandItem["icon"], run: () => undefined, ...extra });

const items: CommandItem[] = [
  item("nav-settings", "Navigate", "Go to Settings", { subtitle: "Open the Settings page", keywords: "page settings" }),
  item("nav-agent", "Navigate", "Go to Agent", { subtitle: "Open the Agent page" }),
  item("act-new", "Actions", "New session", { subtitle: "Clear the composer and start a fresh conversation" }),
  item("project-1", "Projects", "Open AXION-Demo", { subtitle: "C:\\Projects\\AXION-Demo", keywords: "switch project workspace" }),
  item("session-1", "Recorded sessions", "Fix the build", { subtitle: "Demo · Completed" }),
];

describe("Command Center filtering", () => {
  it("returns every command for an empty or whitespace query", () => {
    expect(filterCommands(items, "")).toHaveLength(5);
    expect(filterCommands(items, "   ")).toHaveLength(5);
  });

  it("matches substrings in title, subtitle, group and keywords", () => {
    expect(filterCommands(items, "settings").map((entry) => entry.id)).toEqual(["nav-settings"]);
    expect(filterCommands(items, "workspace").map((entry) => entry.id)).toEqual(["project-1"]);
    expect(filterCommands(items, "new session").map((entry) => entry.id)).toEqual(["act-new"]);
    expect(filterCommands(items, "Go to Agent").map((entry) => entry.id)).toEqual(["nav-agent"]);
  });

  it("matches ordered subsequences like a quick launcher", () => {
    const ids = filterCommands(items, "gts").map((entry) => entry.id);
    expect(ids).toContain("nav-settings");
  });

  it("returns nothing for an unknown query", () => {
    expect(filterCommands(items, "zzzzz")).toEqual([]);
  });
});
