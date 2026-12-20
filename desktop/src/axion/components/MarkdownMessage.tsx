import { memo, type ReactNode } from "react";
import Markdown from "markdown-to-jsx";
import { CodeBlock } from "./CodeBlock";

/// Agent output is untrusted text: a repository file can contain HTML or prompt injection.
/// Raw HTML is never parsed into elements, remote images never become <img> (which would
/// beacon on render), and fenced code is handed to the safe highlighter. markdown-to-jsx
/// produces a React element tree, never an HTML string, so `dangerouslySetInnerHTML` is
/// used only inside CodeBlock for highlight.js output built from escaped source text.

function MarkdownLink({ href, children }: { href?: string; children?: ReactNode }) {
  const safe = typeof href === "string" && /^https?:\/\//i.test(href) ? href : null;
  if (!safe) return <span className="md-link-disabled">{children}</span>;
  return (
    <a href={safe} target="_blank" rel="noopener noreferrer nofollow">
      {children}
    </a>
  );
}

function MarkdownImage({ alt }: { alt?: string }) {
  const label = (alt ?? "").trim();
  return <span className="md-dead-link">{label ? `image: ${label}` : "image"}</span>;
}

function MarkdownTable({ children }: { children?: ReactNode }) {
  return (
    <div className="md-table-wrap">
      <table>{children}</table>
    </div>
  );
}

function MarkdownPre({ children }: { children?: ReactNode }) {
  const codeEl = Array.isArray(children) ? children[0] : children;
  if (!codeEl || typeof codeEl !== "object" || !("props" in codeEl)) return <pre>{children}</pre>;
  const props = (codeEl as { props: { children?: unknown; className?: string } }).props;
  const code = Array.isArray(props.children) ? props.children.join("") : String(props.children ?? "");
  const match = /(?:^|\s)lang-(\S+)/.exec(props.className ?? "");
  return <CodeBlock code={code} lang={match?.[1]} />;
}

const OPTIONS = {
  disableParsingRawHTML: true,
  forceBlock: true,
  overrides: { a: MarkdownLink, table: MarkdownTable, img: MarkdownImage, pre: MarkdownPre },
} as const;

export const MarkdownMessage = memo(function MarkdownMessage({ text }: { text: string }) {
  return (
    <div className="md-body">
      <Markdown options={OPTIONS}>{text}</Markdown>
    </div>
  );
});
