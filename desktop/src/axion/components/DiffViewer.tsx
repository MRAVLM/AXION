import { memo, useMemo, useState } from "react";
import { Columns2, Rows3 } from "lucide-react";
import { highlightToHtml } from "../../lib/highlight";
import { buildSplitRows, collapseContext, isGap, type DiffCell, type DisplayRow, type Seg, type SplitRow } from "../../lib/splitDiff";
import { Segmented } from "./ui";

export type DiffMode = "unified" | "split";
const MAX_VIEW_LINES = 4000;

const EXT_LANG: Record<string, string> = {
  ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  rs: "rust", py: "python", go: "go", json: "json", sh: "bash", bash: "bash", html: "xml", htm: "xml",
  svg: "xml", xml: "xml", css: "css", md: "markdown", sql: "sql", yaml: "yaml", yml: "yaml", toml: "ini", ini: "ini", cs: "plaintext",
};

export function languageForFile(fileName: string): string {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  return EXT_LANG[ext] ?? "plaintext";
}

function highlightLine(text: string, lang: string): string {
  return highlightToHtml(text, lang).html;
}

function Segs({ segs, side, lang }: { segs: Seg[]; side: "left" | "right" | "context"; lang: string }) {
  if (segs.every((seg) => seg.kind === "same") && side === "context") {
    return <span dangerouslySetInnerHTML={{ __html: highlightLine(segs.map((seg) => seg.text).join(""), lang) }} />;
  }
  return (
    <>
      {segs.map((seg, index) => {
        if (seg.kind === "same") {
          if (side === "context") return <span key={index} dangerouslySetInnerHTML={{ __html: highlightLine(seg.text, lang) }} />;
          return <span key={index}>{seg.text}</span>;
        }
        if (seg.kind === "del" && side !== "right") return <span key={index} className="seg-del">{seg.text}</span>;
        if (seg.kind === "add" && side !== "left") return <span key={index} className="seg-add">{seg.text}</span>;
        return <span key={index}>{seg.text}</span>;
      })}
    </>
  );
}

function SplitCell({ cell, side, lang }: { cell: DiffCell | null; side: "left" | "right"; lang: string }) {
  if (!cell) return <div className="diff-cell empty"><span className="diff-num" /><code /></div>;
  return (
    <div className="diff-cell">
      <span className="diff-num">{cell.num}</span>
      <code><Segs segs={cell.segs} side={side} lang={lang} /></code>
    </div>
  );
}

function SplitLine({ row, lang }: { row: SplitRow; lang: string }) {
  return (
    <div className={`diff-row diff-${row.kind}`}>
      <SplitCell cell={row.left} side="left" lang={lang} />
      <SplitCell cell={row.right} side="right" lang={lang} />
    </div>
  );
}

interface UnifiedRow {
  kind: "context" | "add" | "del";
  oldNum: number | null;
  newNum: number | null;
  segs: Seg[];
  side: "context" | "left" | "right";
}

type UnifiedDisplay = { kind: "gap"; count: number; rows: UnifiedRow[]; key: number } | (UnifiedRow & { key: number });

function buildUnifiedRows(rows: SplitRow[]): UnifiedRow[] {
  const out: UnifiedRow[] = [];
  for (const row of rows) {
    if (row.kind === "context") {
      const cell = row.right ?? row.left;
      if (cell) out.push({ kind: "context", oldNum: cell.num, newNum: row.right?.num ?? null, segs: cell.segs, side: "context" });
    } else if (row.kind === "del") {
      if (row.left) out.push({ kind: "del", oldNum: row.left.num, newNum: null, segs: row.left.segs, side: "left" });
    } else if (row.kind === "add") {
      if (row.right) out.push({ kind: "add", oldNum: null, newNum: row.right.num, segs: row.right.segs, side: "right" });
    } else {
      if (row.left) out.push({ kind: "del", oldNum: row.left.num, newNum: null, segs: row.left.segs, side: "left" });
      if (row.right) out.push({ kind: "add", oldNum: null, newNum: row.right.num, segs: row.right.segs, side: "right" });
    }
  }
  return out;
}

function collapseUnified(rows: UnifiedRow[], context = 3): UnifiedDisplay[] {
  const keep = new Array<boolean>(rows.length).fill(false);
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].kind !== "context") {
      for (let j = Math.max(0, i - context); j <= Math.min(rows.length - 1, i + context); j++) keep[j] = true;
    }
  }
  const out: UnifiedDisplay[] = [];
  let i = 0;
  while (i < rows.length) {
    if (keep[i]) {
      out.push({ ...rows[i], key: i });
      i += 1;
      continue;
    }
    const hidden: UnifiedRow[] = [];
    const start = i;
    while (i < rows.length && !keep[i]) {
      hidden.push(rows[i]);
      i += 1;
    }
    out.push({ kind: "gap", count: hidden.length, rows: hidden, key: start });
  }
  return out;
}

function UnifiedLine({ row, lang, hidden = false }: { row: UnifiedRow; lang: string; hidden?: boolean }) {
  const sign = row.kind === "add" ? "+" : row.kind === "del" ? "−" : " ";
  return (
    <div className={`diff-uline diff-u-${row.kind}${hidden ? " diff-uline-hidden" : ""}`}>
      <span className="diff-num">{row.oldNum ?? ""}</span>
      <span className="diff-num">{row.newNum ?? ""}</span>
      <span className="diff-sign">{sign}</span>
      <code><Segs segs={row.segs} side={row.kind === "add" ? "right" : row.kind === "del" ? "left" : "context"} lang={lang} /></code>
    </div>
  );
}

interface DiffViewerProps {
  oldText: string;
  newText: string;
  fileName: string;
  mode?: DiffMode;
  truncatedNote?: string;
  className?: string;
}

export const DiffViewer = memo(function DiffViewer({ oldText, newText, fileName, mode, truncatedNote, className }: DiffViewerProps) {
  const [internalMode, setInternalMode] = useState<DiffMode>(mode ?? "split");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const activeMode = mode ?? internalMode;
  const lang = useMemo(() => languageForFile(fileName), [fileName]);

  const model = useMemo(() => {
    const rows = buildSplitRows(oldText, newText);
    let additions = 0;
    let deletions = 0;
    for (const row of rows) {
      if (row.kind === "add" || row.kind === "change") additions += 1;
      if (row.kind === "del" || row.kind === "change") deletions += 1;
    }
    const truncated = rows.length > MAX_VIEW_LINES;
    const visible = truncated ? rows.slice(0, MAX_VIEW_LINES) : rows;
    return {
      additions,
      deletions,
      truncated,
      split: collapseContext(visible),
      unified: collapseUnified(buildUnifiedRows(visible)),
      rawCount: rows.length,
    };
  }, [oldText, newText]);

  const toggleGap = (key: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className={`diff-viewer ${className ?? ""}`}>
      <div className="diff-toolbar">
        <div className="diff-stats" aria-label="Diff summary">
          <span className="diff-add-count">+{model.additions}</span>
          <span className="diff-del-count">−{model.deletions}</span>
          <span className="diff-total">{model.rawCount} lines compared</span>
        </div>
        <Segmented<DiffMode>
          ariaLabel="Diff layout"
          value={activeMode}
          onChange={(next) => (mode ? setInternalMode(next) : setInternalMode(next))}
          options={[
            { value: "split", label: "Side by side", icon: Columns2 },
            { value: "unified", label: "Unified", icon: Rows3 },
          ]}
        />
      </div>
      {(model.truncated || truncatedNote) && (
        <div className="diff-warning">
          {model.truncated ? `Viewer limited to the first ${MAX_VIEW_LINES} changed lines of ${model.rawCount}. ` : ""}
          {truncatedNote}
        </div>
      )}
      {model.additions === 0 && model.deletions === 0 ? (
        <div className="diff-empty">No textual differences.</div>
      ) : activeMode === "split" ? (
        <div className="diff-scroll" role="table" aria-label={`Side-by-side diff of ${fileName}`}>
          <div className="diff-split">
            {model.split.map((row: DisplayRow, index: number) =>
              isGap(row) ? (
                <div key={`g-${index}`} className="diff-gap-wrap">
                  {expanded.has(`s-${index}`) ? (
                    row.rows.map((inner, innerIndex) => <SplitLine key={`${index}-${innerIndex}`} row={inner} lang={lang} />)
                  ) : (
                    <button type="button" className="diff-gap" onClick={() => toggleGap(`s-${index}`)}>
                      <span>··· {row.count} unchanged line{row.count === 1 ? "" : "s"} · show</span>
                    </button>
                  )}
                  {expanded.has(`s-${index}`) && (
                    <button type="button" className="diff-gap collapse" onClick={() => toggleGap(`s-${index}`)}>
                      <span>Collapse {row.count} unchanged line{row.count === 1 ? "" : "s"}</span>
                    </button>
                  )}
                </div>
              ) : (
                <SplitLine key={`r-${index}`} row={row} lang={lang} />
              ),
            )}
          </div>
        </div>
      ) : (
        <div className="diff-scroll" role="table" aria-label={`Unified diff of ${fileName}`}>
          <div className="diff-unified">
            {model.unified.map((row: UnifiedDisplay) =>
              row.kind === "gap" ? (
                <div key={`ug-${row.key}`} className="diff-gap-wrap">
                  {expanded.has(`u-${row.key}`) ? (
                    row.rows.map((inner, innerIndex) => <UnifiedLine key={`${row.key}-${innerIndex}`} row={inner} lang={lang} hidden />)
                  ) : (
                    <button type="button" className="diff-gap" onClick={() => toggleGap(`u-${row.key}`)}>
                      <span>··· {row.count} unchanged line{row.count === 1 ? "" : "s"} · show</span>
                    </button>
                  )}
                  {expanded.has(`u-${row.key}`) && (
                    <button type="button" className="diff-gap collapse" onClick={() => toggleGap(`u-${row.key}`)}>
                      <span>Collapse {row.count} unchanged line{row.count === 1 ? "" : "s"}</span>
                    </button>
                  )}
                </div>
              ) : (
                <UnifiedLine key={`ur-${row.key}`} row={row} lang={lang} />
              ),
            )}
          </div>
        </div>
      )}
    </div>
  );
});
