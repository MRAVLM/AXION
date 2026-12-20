import { useEffect, useMemo, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { CornerDownLeft, Search } from "lucide-react";
import { filterCommands } from "../commandFilter";
import { Kbd, cx } from "./ui";

export interface CommandItem {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  icon: LucideIcon;
  shortcut?: string;
  keywords?: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  items: CommandItem[];
  onClose: () => void;
}

export function CommandPalette({ open, items, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const filtered = useMemo(() => filterCommands(items, query), [items, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    node?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  if (!open) return null;

  const execute = (item: CommandItem | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };

  return (
    <div
      className="palette-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="palette glass"
        role="dialog"
        aria-modal="true"
        aria-label="Command Center"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          } else if (event.key === "ArrowDown") {
            event.preventDefault();
            setActive((index) => (filtered.length === 0 ? 0 : (index + 1) % filtered.length));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((index) => (filtered.length === 0 ? 0 : (index - 1 + filtered.length) % filtered.length));
          } else if (event.key === "Enter") {
            event.preventDefault();
            execute(filtered[active]);
          }
        }}
      >
        <div className="palette-input-row">
          <Search size={17} aria-hidden />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search actions, pages, projects and sessions…"
            aria-label="Search commands"
            spellCheck={false}
          />
          <Kbd>Esc</Kbd>
        </div>
        <div className="palette-list" ref={listRef} role="listbox" aria-label="Commands">
          {filtered.length === 0 && (
            <div className="palette-empty">
              <strong>No matching actions</strong>
              <span>Try a page name, "new session", "stop", or "settings".</span>
            </div>
          )}
          {filtered.map((item, index) => {
            const Icon = item.icon;
            const showGroup = index === 0 || filtered[index - 1].group !== item.group;
            return (
              <div key={item.id}>
                {showGroup && <div className="palette-group">{item.group}</div>}
                <button
                  type="button"
                  role="option"
                  aria-selected={index === active}
                  data-index={index}
                  className={cx("palette-item", index === active && "active")}
                  onMouseMove={() => setActive(index)}
                  onClick={() => execute(item)}
                >
                  <span className="palette-icon"><Icon size={15} strokeWidth={1.8} aria-hidden /></span>
                  <span className="palette-copy">
                    <strong>{item.title}</strong>
                    {item.subtitle && <small>{item.subtitle}</small>}
                  </span>
                  {item.shortcut && <span className="palette-shortcut">{item.shortcut}</span>}
                  {index === active && <CornerDownLeft size={14} className="palette-enter" aria-hidden />}
                </button>
              </div>
            );
          })}
        </div>
        <div className="palette-foot">
          <span><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span>
          <span><Kbd>Enter</Kbd> run</span>
          <span><Kbd>Ctrl</Kbd>+<Kbd>K</Kbd> toggle</span>
        </div>
      </div>
    </div>
  );
}
