# Forma 3D Modeling

Headless parametric 3D polyhedral modeling powered by [Forma](https://github.com/wrong-nebula/forma) by `wrong-nebula` (upstream license: `GPL-3.0-or-later`). This Loadout invokes the external zero-install WASM MCP server (`npx -y -p forma-3d forma-3d-mcp`) and bundles the upstream `forma` Agent Skill without vendoring upstream Rust source code.

Always reply and annotate engineering deliverables in the user's conversation language.

## Runtime & MCP Setup

- **Runtime requirement**: `Node.js >= 18` (`npx` on `PATH`) for the zero-install WASM MCP server (`forma-3d-mcp`) and CLI (`npx -y forma-3d`). If a local native `forma` / `forma-mcp` binary is already installed, the CLI commands work identically with lower latency.
- **MCP server**: This Loadout declares `forma` in `mcp:` (`mcp/forma.json` -> `npx -y -p forma-3d forma-3d-mcp`), exposing 4 tools (`eval`, `inspect`, `tx`, `export`). Prefer the MCP tools for iterative modeling; fall back to `npx -y forma-3d` CLI only when shell piping or batch scripting is explicitly needed.
- **Skill reference**: Read `skills/forma/SKILL.md` for `Forma-Pipe` syntax, Z-up coordinates, `units("mm")` vs. meters, parametric macros/comprehensions, semantic edge/face selectors, verified mechanical recipes, and troubleshooting.

## Modeling & Verification Discipline

1. **Batch parametrically**: Write complete parts or assemblies in 1–2 `eval` calls using persistent scalars, `def` macros, list comprehensions, and `_`-prefixed local helpers (`_cut`, `_tmp`) so intermediate cutters never pollute `scene.parts` or `scene: true` exports.
2. **Set units & coordinates upfront**: Default is Z-up meters. For mechanical CAD or 3D printing (`.3mf`, `.step`, `.stl`), start scripts with `units("mm")` so exported dimensions are exact.
3. **Enforce strict watertightness**: Keep `strict: true` enabled on `eval` (never bypass manifold checks). Confirm `WT=ok`, `NM=0`, `B=0`, expected `size`, `vol`, and Euler genus `g` in the returned diff before delivering.
4. **Run assembly craftsmanship lint**: For multi-part assemblies or thin-walled enclosures, run `inspect({ lint: true })` (or `forma lint --json` / `--critique` in CLI) to catch floating shells, paper-thin walls, grazing gaps, or unintended part interpenetration.
5. **Respect `sync:` staleness**: If `eval` reports stale renders or exports after an edit, re-export all deliverables before concluding.
6. **Multi-part scenes**: Always pass `scene: true` (MCP) or `--scene` (CLI) when rendering or exporting multi-part assemblies—never boolean-merge separate objects just to preview them together.

## Lumzel Workbench Delivery Loop

Whenever a 3D model or revision is complete:

1. **Export deliverables in one fused call** (via `eval(out=[...], scene=true, view="quad")` or `export(paths=[...], scene=true, view="quad")`):
   - **4-view studio PNG render** (e.g., `<name>-preview.png` with `view: "quad"` for Front / Right / Top / Iso, or a user-requested angle such as `iso`).
   - **Dimensioned SVG engineering blueprint** (e.g., `<name>-blueprint.svg`) for mechanical/CAD parts or whenever dimensions/drawings are helpful.
   - **Target 3D mesh/CAD file(s)** matching the user's goal: `.glb` (web/Three.js/Blender with PBR materials & UVs), `.3mf` or `.stl` (3D printing), `.step` (faceted ISO 10303-21 CAD), `.obj`, or `.blend`.
2. **Proactively open the preview card**: Immediately call Lumzel's `preview_open` tool on the exported 4-view `.png` studio render (and on the `.svg` blueprint when generated) so the user can inspect the result directly in the right-hand preview pane beside the chat.
3. **Report concise engineering facts**: Summarize the exported file paths, final dimensions (`size`), volume (`vol`), watertight status (`WT=ok, NM=0, B=0`), and any lint/clearance findings.
