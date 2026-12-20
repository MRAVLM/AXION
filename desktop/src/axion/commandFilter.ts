import type { CommandItem } from "./components/CommandPalette";

/// Simple subsequence match: "ops" matches "Open settings", "set" matches "Settings".
function fuzzy(query: string, text: string): boolean {
  const needle = query.toLowerCase().trim();
  if (!needle) return true;
  const haystack = text.toLowerCase();
  if (haystack.includes(needle)) return true;
  let index = 0;
  for (const char of needle) {
    if (char === " ") continue;
    index = haystack.indexOf(char, index);
    if (index === -1) return false;
    index += 1;
  }
  return true;
}

export function filterCommands(items: CommandItem[], query: string): CommandItem[] {
  if (!query.trim()) return items;
  return items.filter((item) => fuzzy(query, `${item.group} ${item.title} ${item.subtitle ?? ""} ${item.keywords ?? ""}`));
}

