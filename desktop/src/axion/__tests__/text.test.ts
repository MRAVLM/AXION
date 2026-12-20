import { describe, expect, it } from "vitest";
import { basename, buildReceipt, detectDirection, messageDirection, sanitizeExportText, titleFromRequest, truncate } from "../text";
import type { SessionRecord } from "../types";

describe("RTL / LTR handling", () => {
  it("detects Persian, Arabic and Hebrew text as RTL and English as LTR", () => {
    expect(detectDirection("سلام، وضعیت پروژه چطور است؟")).toBe("rtl");
    expect(detectDirection("Review the theme engine")).toBe("ltr");
    expect(detectDirection("مرحبا")).toBe("rtl");
    expect(detectDirection("שלום")).toBe("rtl");
  });

  it("uses the first strong character so mixed messages follow their leading language", () => {
    expect(detectDirection("AXION را باز کن")).toBe("ltr");
    expect(detectDirection("سلام AXION")).toBe("rtl");
    expect(detectDirection("1234 ... !!!")).toBe("ltr");
  });

  it("honours an explicit language override", () => {
    expect(messageDirection("Hello", "fa")).toBe("rtl");
    expect(messageDirection("سلام", "en")).toBe("ltr");
    expect(messageDirection("سلام", "auto")).toBe("rtl");
    expect(messageDirection("Hello", "auto")).toBe("ltr");
  });
});

describe("text helpers", () => {
  it("extracts basenames on Windows and POSIX paths", () => {
    expect(basename("C:\\Projects\\AXION\\src\\main.ts")).toBe("main.ts");
    expect(basename("/home/dev/axion/")).toBe("axion");
    expect(basename("plain")).toBe("plain");
  });

  it("builds concise titles and truncates with an ellipsis", () => {
    expect(titleFromRequest("  Fix\n the   build  ")).toBe("Fix the build");
    expect(titleFromRequest("")).toBe("Untitled session");
    expect(truncate("abcdefgh", 5)).toBe("abcd…");
    expect(truncate("abc", 10)).toBe("abc");
  });
});

describe("execution receipts and redaction", () => {
  const session: SessionRecord = {
    id: "s-1",
    workspacePath: "C:\\Projects\\Demo",
    workspaceName: "Demo",
    title: "Fix the build",
    createdAt: "2026-12-20T10:00:00.000Z",
    updatedAt: "2026-12-20T10:01:00.000Z",
    status: "completed",
    pace: "Balanced",
    dryRun: false,
    messages: [
      { id: "u1", sessionId: "s-1", role: "user", content: "Fix the build", createdAt: "2026-12-20T10:00:00.000Z" },
      { id: "a1", sessionId: "s-1", role: "assistant", content: "Done.\n\n```ts\nconst ok = true;\n```", createdAt: "2026-12-20T10:00:20.000Z" },
    ],
    activities: [
      { id: "act1", sessionId: "s-1", type: "ExecutingCommand", status: "completed", description: "Executing command", detail: "#1 npm test", createdAt: "2026-12-20T10:00:30.000Z" },
    ],
    previews: [],
    result: {
      branch: "agent/20261220-1000-fix",
      turn: 2,
      commits: ["abc1234 fix build"],
      summary: "Fixed the build and verified the test run.",
      completedByDone: true,
      stoppedReason: null,
      errorMessage: null,
      errorCode: null,
      dryRun: false,
      changeSet: [{ path: "src/main.ts", kind: "update" }],
      timings: null,
      autoApprovedCommands: 1,
      confirmedCommands: 0,
      diffStat: " src/main.ts | 2 +-\n 1 file changed",
    },
    error: null,
  };

  it("includes only recorded data with the required sections", () => {
    const receipt = buildReceipt(session);
    expect(receipt).toContain("# AXION Execution Receipt");
    expect(receipt).toContain("**Workspace:** Demo (C:\\Projects\\Demo)");
    expect(receipt).toContain("**Outcome:** completed");
    expect(receipt).toContain("## Conversation");
    expect(receipt).toContain("### User");
    expect(receipt).toContain("### Agent");
    expect(receipt).toContain("## Final summary");
    expect(receipt).toContain("## Activity summary");
    expect(receipt).toContain("## Changed files");
    expect(receipt).toContain("- `update` src/main.ts");
    expect(receipt).toContain("abc1234 fix build");
    expect(receipt).toContain("Browser cookies, tokens and credentials are never included.");
    expect(receipt).not.toMatch(/password\s*=/i);
  });

  it("states when no file changes were reported and records failures", () => {
    const failed: SessionRecord = {
      ...session,
      status: "failed",
      result: null,
      activities: [],
      error: { code: "KA_CANCELLED", message: "Stopped by user." },
    };
    const receipt = buildReceipt(failed);
    expect(receipt).toContain("No activity was recorded.");
    expect(receipt).toContain("## Error");
    expect(receipt).toContain("`KA_CANCELLED` — Stopped by user.");
  });

  it("redacts private keys and bearer-style tokens before export", () => {
    const privateKey = "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA1234567890abcdef\n-----END RSA PRIVATE KEY-----";
    const redacted = sanitizeExportText(`token: Bearer abcdefghijklmnopqrstuvwxyz0123456789\n${privateKey}\nAuthorization: abcdefghijklmnopqrstuvwxyz`);
    expect(redacted).not.toContain("MIIEowIBAAKCAQEA");
    expect(redacted).not.toContain("abcdefghijklmnopqrstuvwxyz0123456789");
    expect(redacted).toContain("[redacted private key]");
    expect(redacted).toContain("[redacted]");
  });
});
