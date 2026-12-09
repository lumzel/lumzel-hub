# Lumzel Hub Repository Instructions

## Loadout & Deck Versioning (`marketplace.json`)

Every Loadout and Deck entry in `marketplace.json` carries a `version` string following **Semantic Versioning (`MAJOR.MINOR.PATCH`)**. Lumzel compares this catalog version against installed items to surface updates.

Whenever you modify a Loadout under `loadouts/<id>/` (or a Deck under `decks/<id>/`), bump its `version` in `marketplace.json` according to the scope of change:

- **PATCH (`x.y.Z`)** — Small, backwards-compatible tweaks and fixes:
  - Wording clarifications, typo or documentation fixes in `AGENTS.md`, `rules/`, or `skills/`
  - Minor hook script fixes or metadata/i18n refinements
  - Routine upstream bugfix syncs that do not add, remove, or break capabilities
- **MINOR (`x.Y.0`)** — Backwards-compatible feature or capability additions:
  - Adding new bundled `skills/`, `agents/`, `rules/`, `hooks/`, `mcp/`, or `env` defaults
  - Meaningful workflow or UI enhancements that preserve existing usage expectations
- **MAJOR (`X.0.0`)** — Breaking or structural changes:
  - Removing bundled `skills/`, `agents/`, `mcp/` servers, or core capabilities users may rely on
  - Renaming IDs, entrypoints, or slash commands, or fundamentally changing how an integration works (for example, replacing an MCP integration with a CLI-only workflow or changing required permissions/runtime dependencies)

When multiple changes are batched into one update, bump by the highest applicable level and reset lower segments to `0`.

## Loadout Language Policy (`loadouts/<id>/`)

All Lumzel-authored Loadout content **must** default to English:

1. **Manifests (`loadout.yaml`)**: Top-level `name`, `description`, and `env_schema.<KEY>` fields (`label`, `description`, `placeholder`, `options[].label`) must be authored in English. Place localized translations (such as `zh-CN`) inside `i18n.<locale>` blocks.
2. **Lumzel-Authored Components**: Author `AGENTS.md`, `rules/`, `skills/`, and `agents/` in English by default (bilingual trigger keywords in `SKILL.md` descriptions are acceptable when helpful for discovery).
3. **Exceptions**: Preserve upstream-synced components verbatim and keep intentionally language-specific skills (such as `humanizer-zh`) untouched.

## Deck Theme Requirements (`decks/<id>/`)

Every Deck in `decks/<id>/` **must** adapt automatically to both Lumzel `'light'` and `'dark'` themes:

1. **CSS Tokens & Live Host Inheritance**: Either link `/lib/v1/base.css` (`--deck-*`) or define `:root` / `:root[data-theme="dark"]` fallbacks (with `@media (prefers-color-scheme: dark)` and `color-scheme: light` / `dark`) using Lumzel's injected token names (`--shell`, `--canvas`, `--surface`, `--surface-hover`, `--surface-selected`, `--border`, `--border-strong`, `--fg`, `--muted`, `--faint`, `--brand`, `--brand-soft`, `--done`, `--gate`, `--changed`, `--drift`). Lumzel pushes `ui/notifications/host-context-changed` (`styles.variables`) onto `<html>` inline styles on boot and theme/preset/accent switches, so derive primary fills and soft tints from `var(--brand)` / status tokens via `color-mix()` instead of hardcoding fixed accent or background colors.
2. **No Single-Theme Hardcoding**: Do not hardcode fixed light/dark colors (`#fff`, `#000`, etc.) on page backgrounds, card surfaces, borders, text, or inline SVG fills (`currentColor` or `var(--...)` only).
3. **Runtime Sync**: Call `window.deck.context()` at startup (which `/sdk.js` uses to mirror `theme` onto `<html data-theme>` and update on live `ui/notifications/host-context-changed` pushes). Use `window.deck.ui.onThemeChange(theme => ...)` if Canvas/charts/subframes hold JS theme state.
4. **Cover Previews**: Verify both `preview/cover-light.webp` and `preview/cover-dark.webp` render legibly with distinct light/dark palettes via `node tools/render-previews.mjs <deck-id>`.

## Deck Responsive & Narrow-Screen Requirements (`decks/<id>/`)

Every Deck in `decks/<id>/` **must** adapt cleanly to mobile and narrow split-pane viewports (`<= 900px` and `<= 640px`):

1. **Collapsible Menu / Sidebar**: Any Deck with a sidebar, navigation rail, or menu bar must provide a collapse/expand toggle button. On narrow viewports (`<= 900px`), the sidebar/menu must collapse by default and open as a slide-over drawer with a backdrop scrim (closing on backdrop click, item selection, or `Escape`).
2. **No Horizontal Overflow**: Use `min-width: 0` on flex/grid children, wrap or compact header toolbars cleanly, clamp popovers/dialogs to `calc(100vw - 16px)`, and switch multi-column list/detail or inspector layouts into single-column or toggleable views on narrow viewports.

## Deck Performance & List Lazy-Loading Requirements (`decks/<id>/`)

Every Deck in `decks/<id>/` **must** keep interaction fast and avoid full-list eager loading:

1. **Scroll Lazy Loading (No Full-List Dumps)**: Any scrollable list (issues, PRs, runs, files, docs, history, comments, logs, cards) must render incrementally in small batches (e.g. 20–40 items) and load/append more on scroll down via an `IntersectionObserver` sentinel or passive scroll-near-bottom handler (or viewport windowing). For paginated backends/CLI/DB queries, fetch page by page rather than pulling unbounded lists up front.
2. **Bounded DOM Updates**: Avoid rebuilding whole list/graph/timeline DOM trees on periodic timers or single-item interactions; patch changed text/attributes in place and keep scroll/resize work `rAF`-throttled.

## Deck Storage & SQLite Resilience Requirements (`decks/<id>/`)

Every project-scoped Deck in `decks/<id>/` **must** remain fully usable and error-free even if its local SQLite database (`.lumzel/store/<id>.db`, gitignored) is deleted, empty, or absent on a new machine:

1. **File-First Source of Truth for Deliverables**: Store user-created project deliverables (design docs, prototypes, tickets, diagrams, generated HTML/assets, shared configs) as real files in the repository via `deck.files.*` or Agent file writes, and always discover/rebuild the Deck's primary view from disk on boot (`deck.docs.index()`, `deck.files.list()`, etc.). Losing `.db` must never hide previously created work.
2. **SQLite for Rebuildable/Auxiliary State Only**: Limit `deck.db` / `deck.store` in project Decks to caches, UI preferences, unsent drafts, run/session history, and auxiliary metadata (such as archive flags or local annotations). For standalone `store.scope: "user"` Decks without a repository, provide export/backup via `deck.files.saveAs`.
3. **Graceful Empty-DB Degradation**: Guard every `deck.db.*` / `deck.store.*` call with safe defaults and error handling, keep `store.migrations` strictly idempotent (`CREATE TABLE IF NOT EXISTS`), and never throw uncaught errors or render a broken/empty screen when SQLite has no rows.

## Deck Multi-Language Requirements (`decks/<id>/`)

Every Deck in `decks/<id>/` **must** support multiple languages (English default + localized translations such as `zh-CN`):

1. **English Default Manifest & Static HTML**: Keep top-level `deck.json` fields (`title`, `description`, `params[]` `label`/`description`/`placeholder`/`options[].label`) and static HTML fallbacks (`index.html`, `<html lang="en">`) in English.
2. **Manifest `i18n`**: Declare `i18n` blocks (including `en` and `zh-CN`) on `deck.json` and localized parameter labels/descriptions/placeholders under `params[].i18n`.
3. **Runtime Locale Adaptation**: Read `ctx.locale` from `window.deck.context()` at startup (falling back to English for non-matching locales). Adapt all rendered UI strings, dynamic labels, generated Agent prompts, embedded iframe runtimes (`runtime/*.js`), and Market Preview sample data (`preview: true`) to the active locale—never leave hardcoded Chinese strings in English mode.
4. **Bundled Skills & Agents**: Author bundled Deck `skills/` and `agents/` in English by default, and instruct Agents to author generated workspace artifacts in the user's conversation language.

## Deck Workflow Autonomy & Context Rules (`decks/<id>/workflows/`)

Workflow Agent nodes already execute inside the project worktree as their default working directory. When authoring Deck workflows, helper scripts, or skills:

1. **Do Not Hardcode Project File Lists**: Do not prescribe or probe a fixed list of filenames (such as `README.md`, `package.json`, `project.yml`, `Cargo.toml`, etc.) in `code` nodes or prompts to infer what a project is. Stacks and repository layouts vary widely.
2. **Let Agents Inspect Autonomously**: Instead of dumping partial repo excerpts via `code` nodes, explicitly instruct Agent nodes (when grounding in the current project) to explore the working directory on their own using their native file, search, and read tools before planning, generating, or critiquing.
3. **Keep `code` Nodes Deterministic**: Restrict `code` nodes to deterministic contract/artifact checks (reading explicit input/contract paths such as `DESIGN.md`, `tokens.css`, or target artifact paths, linting, or validating outputs) and external network/URL fetches where needed.
4. **Preserve Scope Opt-Out**: Always allow user briefs that explicitly specify a standalone or greenfield target outside the current repository to override repository grounding.
5. **Plain-Text Agent Prompts**: For interactive Deck actions calling `window.deck.agent.run` or `window.deck.agent.compose`, keep prompts concise plain text that instructs the Agent to perform the task directly rather than asking it to return raw JSON payloads.

## Validation Before Commit

After editing `loadouts/`, `decks/`, `upstreams.json`, or `marketplace.json`:

1. Run `node tools/sync-upstreams.mjs --counts` if component counts may have changed.
2. Run `node tools/sync-upstreams.mjs --verify` and ensure all Loadouts and Decks pass count, JSON, language/i18n, theme, subagent tier, and Lumzel Market preview limits.
3. If you modified a Deck's UI, run `node tools/render-previews.mjs <deck-id>` (when Playwright/cwebp are available) to verify both `light` and `dark` covers render with clear theme contrast.

