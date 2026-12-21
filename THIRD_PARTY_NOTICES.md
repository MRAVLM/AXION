# Third-party notices

AXION © 2026 Amir Ali Marjani (MRAVLM) — امیرعلی مرجانی. AXION is distributed under
Apache-2.0. The components below are included in, or are required by, the source tree or
the built application. Full license texts for upstream repositories in this tree are
preserved in place.

## Upstream repositories included in this tree

| Component | Copyright | License | Location |
| --- | --- | --- | --- |
| Grok Build Desktop (`Rushour0/grok-build-desktop`) | 2026 Grok Build Desktop contributors | Apache-2.0 (`desktop/LICENSE`, `desktop/NOTICE`) | `desktop/legacy/` (full upstream tree), adapted shell code in `desktop/src/` and `desktop/src-tauri/` |
| KeylessAgent (`ImanEstiri/KeylessAgent`) | 2026 Iman Estiri | MIT (`engine/KeylessAgent/LICENSE`) | `engine/KeylessAgent/` |

Attribution for adapted files copied from Grok Build Desktop:

- `desktop/src/lib/splitDiff.ts` — split-view diff model adapted from Grok Build Desktop (Apache-2.0).
- `desktop/src/lib/highlight.ts` — CSP-safe highlight.js wrapper adapted from Grok Build Desktop (Apache-2.0).

## JavaScript/TypeScript packages (desktop)

Installed via npm; see `desktop/package-lock.json` for exact versions.

| Package | License |
| --- | --- |
| React, React DOM | MIT |
| Tauri API, plugins (`@tauri-apps/api`, plugin-dialog, plugin-opener, CLI) | MIT / Apache-2.0 |
| `diff` | BSD-3-Clause |
| `highlight.js` | BSD-3-Clause |
| `lucide-react` (Lucide icons) | ISC |
| `markdown-to-jsx` | MIT |
| `@fontsource-variable/inter` (Inter typeface, SIL Open Font License 1.1) | OFL-1.1 |
| `@fontsource-variable/jetbrains-mono` (JetBrains Mono, SIL Open Font License 1.1) | OFL-1.1 |
| `@fontsource-variable/vazirmatn` (Vazirmatn, SIL Open Font License 1.1) | OFL-1.1 |
| Vite, Vitest, TypeScript, `@vitejs/plugin-react` (development only) | MIT / Apache-2.0 |

## Rust crates (desktop/src-tauri)

Resolved in `desktop/src-tauri/Cargo.lock`. Principal components:

| Crate family | License |
| --- | --- |
| Tauri, tauri-runtime, tauri-runtime-wry, wry, tao, tauri-build, tauri-winres | MIT / Apache-2.0 |
| tokio | MIT |
| serde, serde_json | MIT / Apache-2.0 |
| tauri-plugin-dialog (rfd), tauri-plugin-opener, window-vibrancy | MIT / Apache-2.0 |
| Windows bindings (`windows`, `windows-sys`, `webview2-com`) | MIT / Apache-2.0 |

## .NET / KeylessAgent

- KeylessAgent Core and dependent NuGet packages are resolved by the engine projects and
  `Directory.Packages.props`; see the KeylessAgent repository for its dependency list.
- The published `AxionHost` is self-contained and bundles the **.NET 10 runtime**
  (MIT, © .NET Foundation and contributors).

## Brand and visual assets

- AXION logo and mark: derived from the user-provided `desktop/src/assets/brand/AXION-logo(mian).svg`.
- Icons: generated from `desktop/src/assets/brand/axion-app-icon.png`.
