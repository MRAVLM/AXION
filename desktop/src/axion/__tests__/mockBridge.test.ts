import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_WORKSPACE, isDemoMode, mockCall, mockListen, mockPickFiles } from "../mockBridge";
import type { BrowserStatus, HostEvent, HostStatus, TurnEnvelope, WorkspaceInfo } from "../types";

afterEach(() => {
  vi.useRealTimers();
});

describe("demo preview bridge (development only)", () => {
  it("is disabled when there is no window or no ?demo=1 flag", () => {
    expect(isDemoMode()).toBe(false);
  });

  it("returns workspace file paths for the demo composer", () => {
    const files = mockPickFiles();
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) expect(file.startsWith(DEMO_WORKSPACE)).toBe(true);
  });

  it("answers host.ping, workspace.inspect and browser.status with clearly marked demo data", async () => {
    const host = await mockCall<HostStatus>("host.ping", {});
    expect(host.running).toBe(true);
    expect(host.hostPath).toBe("demo-preview");
    expect(host.probe?.capabilities.fakeChat).toBe(false);

    const workspace = await mockCall<WorkspaceInfo>("workspace.inspect", { path: DEMO_WORKSPACE });
    expect(workspace.path).toBe(DEMO_WORKSPACE);
    expect(workspace.name).toBe("AXION-Demo");
    expect(workspace.config.mode).toBe("Ask");
    expect(workspace.capabilities?.gitInstalled).toBe(true);

    const browser = await mockCall<BrowserStatus>("browser.status", { path: DEMO_WORKSPACE });
    expect(browser.connected).toBe(false);
    expect(browser.verified).toBe(true);
    expect(browser.deepSeekSession).toBe("not_verified");
    expect(browser.profileDir).toContain("KeylessAgent");
  });

  it("streams a scripted demo turn only through the mock", async () => {
    vi.useFakeTimers();
    const events: HostEvent[] = [];
    const off = mockListen<HostEvent>("event", (event) => events.push(event));
    const promise = mockCall<TurnEnvelope>("turn.run", { path: DEMO_WORKSPACE, request: "Update the theme", sessionId: "s-demo" });
    await vi.advanceTimersByTimeAsync(10000);
    const envelope = await promise;
    off();

    expect(envelope.status).toBe("completed");
    expect(envelope.result?.changeSet.map((change) => change.path)).toEqual(["src/lib/theme.ts", "src/app/settings.ts"]);
    const types = events.map((event) => event.type);
    expect(types[0]).toBe("turn.started");
    expect(types).toContain("message.assistant");
    expect(types).toContain("activity.progress");
    expect(types[types.length - 1]).toBe("turn.completed");

    const assistant = events.find((event) => event.type === "message.assistant");
    expect(assistant && "payload" in assistant && assistant.payload.message.content).toContain("demo preview");
  });

  it("cancels a demo turn cleanly and rejects unknown methods", async () => {
    vi.useFakeTimers();
    const promise = mockCall<TurnEnvelope>("turn.run", { path: DEMO_WORKSPACE, request: "Wait", sessionId: "s-demo-2" });
    await vi.advanceTimersByTimeAsync(50);
    await mockCall("turn.cancel", { sessionId: "s-demo-2" });
    await vi.advanceTimersByTimeAsync(5000);
    const envelope = await promise;
    expect(envelope.status).toBe("stopped");
    expect(envelope.error?.code).toBe("KA_CANCELLED");
    await expect(mockCall("does.not.exist", {})).rejects.toThrow(/does not implement/);
  });
});
