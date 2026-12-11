# AutoClip Video Clipper

Local-first AI long-video clipping and short-form production powered by [AutoClip](https://github.com/zhouxiaoka/autoclip) by `zhouxiaoka` (upstream license: `MIT`). Turn YouTube/Bilibili links, local long-form videos (podcasts, interviews, lectures, courses), or OBS live-stream replays into platform-ready clips with speaker-tracked 9:16 reframing, burned-in dynamic captions, covers, post copy, and ZIP release kits.

Always reply and author titles, captions, and delivery summaries in the user's conversation language (and match the target platform's language: Chinese for `douyin` / `xiaohongshu` / `bilibili`, English for `tiktok` / `instagram_reels` / `youtube_shorts` / `youtube_long`).

## Runtime Prerequisites & MCP Setup

- **Local dependencies**:
  - `Python >= 3.11` and `uv` / `uvx` on `PATH` (for zero-install `uvx autoclip-mcp`).
  - `FFmpeg` (`ffmpeg` and `ffprobe` on `PATH`, e.g., `brew install ffmpeg`).
  - Optional local speech-to-text for videos without subtitles: `faster-whisper` (`pip install faster-whisper`) or AutoClip Desktop's one-click Whisper/SenseVoice setup.
- **MCP server (preferred)**: This Loadout configures the local stdio `autoclip` MCP server (`mcp/autoclip.json` -> `uvx autoclip-mcp`). Prefer MCP tools over ad-hoc shell commands whenever available.
- **CLI fallback**: If MCP tools are unavailable in the current session, use the `autoclip` CLI (`autoclip doctor`, `autoclip produce <source> --json`, `autoclip outputs <project_id> --export-kits`).
- **Model credentials & zero-API-key options**:
  - `AUTOCLIP_API_KEY` is **optional**. Never ask the user to paste keys into tool arguments or echo secret values in output.
  - AutoClip works via any of three paths: (1) `AUTOCLIP_API_KEY` or saved AutoClip Desktop settings, (2) local offline models via **Ollama / LM Studio** (`autoclip doctor --provider ollama`), or (3) **zero-API-key host-Agent mode** (`prepare_media` -> host Agent plans clips from the transcript -> `render_from_plan`).
- **Bundled Skills (2 official skills)**:
  - `skills/autoclip/SKILL.md`: End-to-end clipping, platform presets, style selection, OBS highlight detection, batching, zero-API-key pipeline, and legacy/Upload-Post references.
  - `skills/template-cloner/SKILL.md`: Reverse-engineer a viral reference clip or screenshots into a deterministic AutoClip TemplateSpec v2 template pack.

## Core Production Workflows

1. **Preflight check (first run or on error)**:
   - Call `get_version` (or `autoclip --version`) and `check_environment` (or `autoclip doctor`) to verify `ffmpeg`, `ffprobe`, Whisper, and model readiness before starting long jobs.
2. **Link or local video -> multi-platform release kits**:
   - Resolve local video paths to absolute paths; pass HTTPS YouTube/Bilibili URLs directly.
   - Optionally call `list_styles` to let the user pick from built-in styles (`editorial`, `street`, `news`, `cinema`, `classic`) and installed catalog templates (including 3D ONNX depth templates). Never invent template IDs not returned by `list_styles`.
   - Call `start_quick_output` with `source`, `platforms` (default `["douyin"]` if unspecified), and optional `template`, `srt_path`, or `portrait_style` (`auto` / `interview` / `podcast`).
   - Poll `get_quick_output_status` according to `poll_after_sec` (default 10s), reporting concise `progress`, `stage`, and `eta` updates until a terminal state (`completed`, `partial`, `failed`, `interrupted`, `cancelled`).
   - Once terminal, call `get_quick_output_status` with `export_kits=true` to generate ZIP release kits.
3. **Zero-API-key mode (no `AUTOCLIP_API_KEY` configured)**:
   - Run `prepare_media(source=...)` (or `autoclip ingest <source>`) to download and transcribe locally without calling any external LLM.
   - Read the returned `srt_path` / transcript directly, plan clips (`start`, `end`, `title`, `hook`, `cover_title`, `caption`, `tags`), and call `render_from_plan(project_id=..., clips=[...], platforms=[...], template=...)`.
4. **OBS gaming / live-stream highlights**:
   - Call `list_recordings(since_hours=24, limit=10)` to discover recent OBS recordings, then submit `start_quick_output` with `goal="highlight"`, `replay_source="obs"`, `max_clips`, and `instruction`.
5. **Sequential batching**:
   - Submit one source at a time—wait for terminal status and export kits before starting the next source. Summarize all items in a single table at the end; never re-run already-completed items.

## Verification & Lumzel Workbench Delivery Loop

Before finishing any clipping task:

1. **Verify deliverables**: Confirm each finished platform version has all 4 deliverables (rendered `.mp4` clip, cover image, post title/caption, and ZIP release kit); if `partial` or any artifact is missing, state clearly which platform or asset is absent.
2. **Proactively open previews in Lumzel**: Call Lumzel's `preview_open` tool on the exported `.mp4` clip(s) and cover image(s) so the user can watch and inspect them directly in the right-hand preview card beside the chat.
3. **Report complete paths cleanly**: List platform, status, full video path, cover path, post title/copy summary, and ZIP kit path—never print API keys or environment variable values.
