import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

import { bootstrap, call, isDemo, isTauriRuntime, normalizeBridgeError } from "../bridge";
import { BridgeError } from "../types";

describe("typed bridge", () => {
  it("detects the plain Node/browser test environment as non-Tauri and non-demo", () => {
    expect(isTauriRuntime).toBe(false);
    expect(isDemo()).toBe(false);
  });

  it("normalizes structured, string, JSON-string and unknown errors", () => {
    const structured = normalizeBridgeError({ code: "AXION_INVALID_INPUT", message: "Bad mode." });
    expect(structured).toBeInstanceOf(BridgeError);
    expect(structured.code).toBe("AXION_INVALID_INPUT");
    expect(structured.message).toBe("Bad mode.");

    expect(normalizeBridgeError('{"code":"KA_BUSY","message":"Turn running"}')).toMatchObject({ code: "KA_BUSY", message: "Turn running" });
    expect(normalizeBridgeError("plain failure")).toMatchObject({ code: "AXION_UNEXPECTED", message: "plain failure" });
    expect(normalizeBridgeError(new Error("boom"))).toMatchObject({ code: "AXION_UNEXPECTED", message: "boom" });
    expect(normalizeBridgeError(null)).toMatchObject({ code: "AXION_UNEXPECTED" });

    const original = new BridgeError("X", "already normalized");
    expect(normalizeBridgeError(original)).toBe(original);
  });

  it("fails safely outside the desktop runtime instead of faking a backend", async () => {
    await expect(call("host.ping")).rejects.toMatchObject({ code: "AXION_DESKTOP_REQUIRED" });
    await expect(bootstrap()).rejects.toMatchObject({ code: "AXION_DESKTOP_REQUIRED" });
  });
});
