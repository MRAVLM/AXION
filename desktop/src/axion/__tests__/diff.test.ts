import { describe, expect, it } from "vitest";
import { buildSplitRows, collapseContext, hasChanges, isGap } from "../../lib/splitDiff";
import { highlightToHtml } from "../../lib/highlight";

describe("diff model", () => {
  it("reports no changes for identical text", () => {
    const rows = buildSplitRows("same\nlines\n", "same\nlines\n");
    expect(hasChanges(rows)).toBe(false);
    expect(rows.every((row) => row.kind === "context")).toBe(true);
  });

  it("aligns changed lines and marks changed words", () => {
    const rows = buildSplitRows("const accent = oldColor;\nconst stable = 1;\n", "const accent = newColor;\nconst stable = 1;\n");
    expect(hasChanges(rows)).toBe(true);
    const change = rows.find((row) => row.kind === "change");
    expect(change).toBeTruthy();
    expect(change?.left?.segs.some((seg) => seg.kind === "del" && seg.text.includes("oldColor"))).toBe(true);
    expect(change?.right?.segs.some((seg) => seg.kind === "add" && seg.text.includes("newColor"))).toBe(true);
    expect(change?.left?.segs.some((seg) => seg.kind === "same" && seg.text.includes("accent"))).toBe(true);
  });

  it("represents pure additions and deletions", () => {
    const added = buildSplitRows("", "one\ntwo\n");
    expect(added.every((row) => row.kind === "add")).toBe(true);
    const deleted = buildSplitRows("one\ntwo\n", "");
    expect(deleted.every((row) => row.kind === "del")).toBe(true);
  });

  it("folds long unchanged runs into gaps that keep their hidden rows", () => {
    const oldLines = Array.from({ length: 24 }, (_, index) => `line ${index}`).join("\n") + "\n";
    const newLines = oldLines.replace("line 12", "line twelve");
    const collapsed = collapseContext(buildSplitRows(oldLines, newLines), 3);
    const gaps = collapsed.filter(isGap);
    expect(gaps.length).toBeGreaterThanOrEqual(1);
    for (const gap of gaps) {
      expect(gap.count).toBeGreaterThan(0);
      expect(gap.rows).toHaveLength(gap.count);
    }
    // Expanding every gap restores all original aligned rows.
    const expanded = collapsed.flatMap((row) => (isGap(row) ? row.rows : [row]));
    expect(expanded).toHaveLength(buildSplitRows(oldLines, newLines).length);
  });
});

describe("syntax highlighter safety", () => {
  it("escapes HTML from untrusted code for both known and unknown languages", () => {
    const payload = '<script>alert("x")</script><img src=x onerror=alert(1)>';
    for (const lang of ["ts", "unknown-lang", undefined]) {
      const { html, language } = highlightToHtml(payload, lang);
      expect(html).not.toContain("<script");
      expect(html).not.toContain("<img");
      expect(language).toBeTruthy();
    }
    expect(highlightToHtml("const x = 1;", "ts").language).toBe("typescript");
    expect(highlightToHtml("plain", "made-up").language).toBe("plaintext");
  });

  it("falls back to escaped plaintext for empty input", () => {
    expect(highlightToHtml("", "rust")).toEqual({ html: "", language: "rust" });
  });
});
