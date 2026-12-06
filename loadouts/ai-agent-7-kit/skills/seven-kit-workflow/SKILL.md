---
name: seven-kit-workflow
description: "Scaffold and run the AI Agent 7-Kit Engineering Workflow: 5-section briefs with max-5 pre-work clarifying questions, plain-text voice.md & lesson.md memory, 4-item binary Yes/No eval-checklist.md with single-variable iteration, independent critic review, and MCP/scheduled routine briefings. Trigger when the user asks to initialize 7-kit files, write a 5-section brief, create voice.md or eval-checklist.md, or run a structured 7-kit delivery loop (7件套 / 5段式Brief / 验收单 / 二元验收 / voice.md / eval-checklist.md)."
---

# Seven-Kit Engineering Workflow

Use this skill to bootstrap or run the 7-Kit workflow in any project repository. Author all generated workspace files in the user's language.

## 1. Initialize Project Memory & Acceptance Files

When asked to bootstrap a project with the 7-kit setup, create only the missing files at `<project-root>` using the bundled templates:
- `voice.md` — copy and adapt [`templates/voice.md`](templates/voice.md) (tone, writing conventions, forbidden clichés, audience).
- `eval-checklist.md` — copy and adapt [`templates/eval-checklist.md`](templates/eval-checklist.md) (4 binary Yes/No checks + single-variable iteration log).
- `lesson.md` — follow the `maintain-lessons` skill format when the first real lesson is ready to record (do not create an empty placeholder if no lesson exists yet).

## 2. Draft a 5-Section Brief & Run Pre-Work Interrogation

For any non-trivial task:
1. Structure the task using [`templates/brief.md`](templates/brief.md): Goal, Context, Constraints & Non-Goals, Expected Deliverable, and Verification Criteria.
2. Identify genuine ambiguities, unstated trade-offs, or missing boundaries.
3. Ask **at most 5 sharp clarifying questions** in one message before modifying files or producing final deliverables.
4. Wait for the user's answers, lock the brief, and proceed.

## 3. Run the 4-Item Binary Acceptance Loop (One Small Change at a Time)

1. Define **4 objective Yes/No criteria** in `eval-checklist.md` (no 1–10 ratings).
2. Execute fresh verification commands or inspections (`verification-before-completion`) and record `Yes` or `No` with concrete evidence for each check.
3. If any check is `No`:
   - Pick **one single small change** targeting the highest-priority failing check.
   - Apply only that change.
   - Re-run all 4 checks to confirm improvement and detect regressions.
   - Repeat until all 4 checks are `Yes`.

## 4. Aesthetic Gate & Independent Subsession Review

Before reporting completion:
1. **Taste & Voice Pass**: Check structure, naming, edge-case polish, and natural prose against `voice.md` (apply `humanizer` / `humanizer-zh` for prose).
2. **Independent Review**: Dispatch the `independent-critic` subagent (or `code-review` for code diffs) in a fresh context window with the brief, deliverable, `voice.md`, `lesson.md`, and `eval-checklist.md`.
3. Resolve blocking findings using the same single-variable iteration discipline.

## 5. MCP Tools & Scheduled Routine Briefings

When a task depends on external systems or recurring status checks:
- Prefer connecting the relevant MCP server (using secret handles rather than plaintext credentials) over manual copy-paste.
- For recurring monitoring, triage, or daily/weekly digests, propose a concrete schedule (cadence, data sources, and a concise 3-part briefing template: Status / Changes & Risks / Recommended Next Action) and wire it into the host's automation/cron system when requested.
