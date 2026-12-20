import { describe, expect, it } from "vitest";
import { resolveLang, translate } from "../i18n";

describe("Persian / English interface dictionary", () => {
  it("resolves Auto from the browser language and honours explicit choices", () => {
    expect(resolveLang("auto", "fa-IR")).toBe("fa");
    expect(resolveLang("auto", "en-US")).toBe("en");
    expect(resolveLang("auto", undefined)).toBe("en");
    expect(resolveLang("fa", "en-US")).toBe("fa");
    expect(resolveLang("en", "fa-IR")).toBe("en");
  });

  it("translates shell, session, settings and about keys in both languages", () => {
    expect(translate("en", "sessions.new")).toBe("New session");
    expect(translate("fa", "sessions.new")).toBe("نشست جدید");
    expect(translate("fa", "settings.background")).toBe("تم پس‌زمینه");
    expect(translate("fa", "about.connectTitle")).toBe("اتصال به DeepSeek");
    expect(translate("en", "nav.about")).toBe("About");
  });

  it("interpolates variables and falls back to the key when missing", () => {
    expect(translate("en", "agent.heroSub", { name: "Demo", branch: "main" })).toBe("Work in Demo · branch main");
    expect(translate("fa", "agent.heroSub", { name: "Demo", branch: "main" })).toContain("Demo");
    expect(translate("fa", "agent.heroSub", { name: "Demo", branch: "main" })).toContain("main");
    expect(translate("en", "missing.key")).toBe("missing.key");
  });
});
