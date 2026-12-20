import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { highlightToHtml } from "../../lib/highlight";

interface CodeBlockProps {
  code: string;
  lang?: string;
  title?: string;
}

export const CodeBlock = memo(function CodeBlock({ code, lang, title }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  const highlighted = useMemo(() => highlightToHtml(code, lang), [code, lang]);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="code-block">
      <div className="code-head">
        <span>{title ?? highlighted.language}</span>
        <button type="button" className="code-copy" onClick={() => void copy()} aria-label="Copy code">
          {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre>
        <code dangerouslySetInnerHTML={{ __html: highlighted.html }} />
      </pre>
    </div>
  );
});
