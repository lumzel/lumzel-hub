# HyperFrames Video Studio

Deterministic HTML-to-MP4 video production powered by [HyperFrames](https://github.com/heygen-com/hyperframes) by HeyGen (upstream license: `Apache-2.0`). Write standard 1920×1080 HTML/CSS and seekable GSAP 3 timelines—combining motion graphics, typography, charts, and real screen-recording `<video>` footage—then validate statically and render frame-accurate 1080p 30fps MP4 videos.

Always reply and author video copy, storyboards, and delivery notes in the user's conversation language.

## Runtime Dependencies & MCP

- **Local CLI requirements**: `Node.js >= 22.19` (`npx` on `PATH`) and `FFmpeg` (`ffmpeg` / `ffprobe`). If headless Chrome/Chromium is missing or fails to launch during rendering, run `npx hyperframes browser ensure` and verify with `npx hyperframes doctor --json` (check `.ok`).
- **Official Hosted MCP Server (optional)**: This Loadout declares `hyperframes` in `mcp:` (`mcp/hyperframes.json` -> `https://mcp.heygen.com/mcp/hyperframes/`, Streamable HTTP with HeyGen OAuth 2.1). Use the hosted MCP connector when the user wants zero-install conversational video creation or cloud rendering via their HeyGen account; use the local CLI workflow by default whenever the user wants full editable project files, local rendering, custom footage, or fine-grained source/timeline control.
- **Bundled Skills (9 official skills)**:
  - **Core set**: Read `skills/hyperframes/SKILL.md` first for the render contract and production loop; use `hyperframes-cli` for CLI/timeline/render operations, `hyperframes-registry` (~450 ready-made blocks & components via `npx hyperframes catalog` / `add`) before hand-coding named effects, `media-use` for music/SFX/TTS/transcription/color treatment, `reverse-any-video` to rebuild an existing video as an editable project, and `style-sampling` for curated explainer styles.
  - **On-demand**: Use `figma` for Figma handoff, `slideshow` for interactive navigable decks, and `remotion-to-hyperframes` for migrating Remotion or other video codebases.

## Core Production Workflow

1. **Scaffold or capture**:
   - Start a new project with `npx hyperframes init <dir> --skip-skills` (default canvas: `1920×1080` at `30 fps`; adjust aspect ratio only when requested).
   - Capture live product screens or brand assets from a URL with `npx hyperframes capture <url> --json` when showcasing a real web app.
2. **Author deterministic HTML/CSS + GSAP 3 timelines**:
   - Keep `index.html` as the root composition mounting one scene per sub-composition under `compositions/`, with local assets in `assets/` (relative paths, no leading `/`).
   - Give every timed element `class="clip"`, `data-start`, and `data-duration` (seconds) and a stable `id`. Register one paused GSAP 3 timeline per composition after adding tweens: `window.__timelines["<data-composition-id>"] = tl`.
   - Embed real screen-recording or camera `<video>` clips directly on the timeline (time the `<video>` element itself, never call `.play()`/`.pause()`/seek in JS; set `data-has-audio="true"` to keep original audio or leave `muted`, and place music/voiceover/SFX in `<audio id="...">` tags).
   - Never use `Date.now()`, unseeded `Math.random()`, network fetches, timers, or `repeat: -1`. Animate transforms rather than layout properties (`left`/`top`/`width`/`height`).
3. **Static lint & visual frame checks**:
   - Run `npx hyperframes lint` and `npx hyperframes check --json` after structural edits and resolve every error (contrast, layout, timeline, and media contract violations).
   - Run `npx hyperframes snapshot` and inspect the generated PNGs under `.hyperframes/artifacts/snapshots/` to verify typography, framing, and scene transitions before rendering.
4. **Interactive preview & final MP4 render**:
   - When the user wants to scrub, inspect, or tweak the timeline interactively, start Studio preview with `npx hyperframes preview --background` and share the local URL once it responds `200`.
   - Render locally with `npx hyperframes render --quality draft -o out.mp4` for quick iterations, and `npx hyperframes render --quality looks -o out.mp4` or `--quality delivery -o out.mp4` for final 1080p 30fps delivery. Confirm the output file is non-empty and matches the root `data-duration` and dimensions (`ffprobe`).

## Lumzel Workbench Delivery Loop

Whenever a video render or key visual check finishes:

1. **Proactively open the rendered MP4 in Lumzel**: Immediately call Lumzel's `preview_open` tool on the exported `.mp4` file (e.g., `out.mp4`) so the user can play and review the video directly in Lumzel's right-hand preview card beside the chat.
2. **Surface snapshots or interactive preview when helpful**: If iterating on layout before final export, you may also call `preview_open` on key `.hyperframes/artifacts/snapshots/*.png` frames, or start `npx hyperframes preview --background` when the user wants interactive Studio scrubbing.
3. **Report concise production facts**: Summarize the exported `.mp4` path, resolution/fps/duration, `hyperframes check` status, and any embedded footage or audio tracks used.
