# AXION Design System

Brand: **AXION — ENGINEERED FOR INTELLIGENCE**.

Main logo source: `desktop/src/assets/brand/AXION-logo(mian).svg` (user-provided orbital
"A" with star and wordmark). Clean PNG renders are generated from it:
`axion-logo.png` (full lockup), `axion-mark.png` (mark only), `axion-app-icon.png`
(square app icon; Tauri icons regenerate from it with `npx tauri icon`).

## Fixed design configuration

| Setting | Value |
| --- | --- |
| Style | Glass Subtle |
| Theme | Ambient |
| Density | Balanced |
| Motion | Fluid |

These are fixed product decisions, not user-selectable themes. The UI stores only
presentation preferences (language direction, reduced motion, performance mode, inspector
visibility, workspace/session data).

## Palette tokens

Tokens live in `desktop/src/styles/axion.css` as CSS custom properties.

Ambient state colors:

| State | Token | Value |
| --- | --- | --- |
| Idle | Titanium | `#AEB7C4` |
| Thinking | Violet | `#A78BFA` |
| Executing | Ocean | `#61A9E8` |
| Waiting approval | Champagne | `#E8B96C` |
| Success | Emerald | `#62C99B` |
| Error | Crimson | `#D87580` |
| Accent (Arctic) | Arctic | `#7DD3FC` |

`theme.ts` maps session/agent states to these ambient accents and CSS variables. The
accent is applied to the root element with `style.setProperty`; components never inject
inline `<style>` tags or style attributes containing raw CSS, preserving the strict CSP.

## Typography

- UI: **Inter** variable (`@fontsource-variable/inter`, bundled locally).
- Code, diffs, protocol values: **JetBrains Mono** variable
  (`@fontsource-variable/jetbrains-mono`, bundled locally).

No remote font requests are made; `font-src 'self'` holds.

## Shape and depth (Glass Subtle)

- Translucent layered surfaces with subtle borders and restrained blur, defined by
  `.glass`, panel and card classes.
- Ambient glow derives from the active state color at low opacity.
- Density "Balanced": 8 px spacing scale, compact-but-readable controls, comfortable
  transcript width.

## Motion (Fluid)

- Transitions on state changes, modals, page fades and ambient glow use shared duration
  and easing tokens in `axion.css`.
- `prefers-reduced-motion` and the in-app reduced motion setting disable non-essential
  transitions.
- Performance mode turns off heavy blur/glow effects.
- Focus Mode dims secondary regions; Zen Mode hides chrome for a focused agent surface.

## Components

- Buttons: `.btn`, `.btn-primary`, `.btn-ghost`, icon buttons with `aria-label`.
- Badges: `.badge` with tone variants mapped to ambient state colors.
- Cards/panels, glass surfaces, toolbars, composer, transcript bubbles, receipt cards.
- `Modal` / `ConfirmDialog`, `ApprovalModal` (confirm, ask, choice) with focus handling
  and Escape/overlay safe-deny behavior.
- `DiffViewer` (split/unified model via `lib/splitDiff.ts`, CSP-safe syntax highlighting
  via `lib/highlight.ts` with class-based output).
- `CommandPalette` (`Ctrl+K`), `ToastHost`, `StatusBadge`, `ActivityList`, `CodeBlock`,
  `MarkdownMessage`.

## Accessibility and direction

- RTL/LTR: `text.ts` and `dir` handling on the root, logical CSS properties where
  applicable, and localized labels for English and Persian (RTL).
- Keyboard: Command Center (`Ctrl+K`), Escape closes modals, focus-visible rings, semantic
  buttons and labels.
- Status is always conveyed with text/icon in addition to color.
- `lang` and `dir` are set on the document root.

## Pages

Agent (workspace/composer/receipts/approvals), Activity, Projects, Changes, History,
Browser, Doctor, Settings, About. Shared chrome: TitleBar, Sidebar, Inspector, StatusBar.
