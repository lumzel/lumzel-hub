---
name: spec-workbench-guide
description: Which Spec Workbench skill fits now? A router over the design-to-delivery flow.
disable-model-invocation: true
---

# Spec Workbench Guide

Before recommending a skill, read its `SKILL.md`: the summaries here are orientation only.

## Main flow: idea → shipped

Every arrow into a GATE waits for the human. **Prototype and tickets are both optional.**

1. **`spec-workbench-grilling`** sharpens the idea by interview. The decision tree lives in `docs/features/<id>/design.html`, and can be answered in chat or directly inside the Deck UI.
2. **`/spec-workbench-to-design`** turns the settled tree into the design: flow, architecture, data, API, risks. A reviewer checks it first. **GATE: the human confirms the doc.**
3. **Optional: `/spec-workbench-to-prototype`** draws the screens as one clickable, offline `docs/features/<id>/prototype.html`. Triggered one-click from the Deck whenever UI preview is helpful.
   Before ticketing or direct implementation, a confirmed Feature can use **Test Design** in the Deck. Analyze project evidence and change risks, then inspect the rules, expected results and counterexamples in the panel. Enhanced and Critical plans need an independent review. Resolve unanswered questions or rejected cases before continuing. Workbench keeps revisions in `docs/features/<id>/test-design.json`. Only the Deck manages this file. A design approval does not grant permission to publish, merge or sign off for the user.
4. **Optional: `/spec-workbench-to-tickets`** cuts the design into vertical-slice tickets under `docs/features/<id>/tickets/`, each linking the Nodes it delivers. Users can implement tickets one-by-one, next-ready, or all at once (`all <id>`), or skip tickets and run **`/spec-workbench-implement`** directly from `design.html`.
   Both build through `spec-workbench-tdd` and keep `design.html` / `tickets/*.html` true through `spec-workbench-html`.
5. **`/spec-workbench-review`** reviews either a **Feature** or a **Ticket** (plus `prototype.html` whenever generated) and prints findings directly in chat without generating `docs/results/` files.

## Reading the workflow (2.10)

Use the highlighted step above the tabs to identify the current task. A completed step in the history may still show a previous failure. When Test Design is waiting on you, the feature's repair can be paused even after an assessment finished.

| What happened | Next action |
| --- | --- |
| A draft needs independent review | Use **Review test design** in the action area. |
| A review requested changes | Use **Revise test design** for a clear gap. For repeated or disputed objections, use **Cross-Model Review** before changing the cases. |
| External feedback is available for a decision | Compare it with the original objections under **Evidence and cases**. Record a choice before starting a same-version review. |
| A saved result can be recovered | Recover the original response first to avoid duplicate work. |
| An action is running | Wait or open its session. Changing tabs does not start a new run. |
| The baseline is ready | Continue with the eligible feature action. A passed design review does not prove the implementation passed its tests. |

When explaining the workflow, distinguish the latest test-design result from the feature review history. Report only counts present in the evidence. A test-design revision never substitutes for running the agreed tests.

## Cross-Model Review for Test Design (2.10)

1. Open **Reviewer Settings** in the Test Design area. Choose the order of Gemini 4 Neon High and Claude Opus 5.5 High, or select just one model. Set the required number of external reviewers and the timeout per call. The original reviewer does not count toward this number. Save changes before checking availability.
2. On a saved **CHANGES** review, **Cross-Model Review** checks the local `agy` model list and account quota. Check the selected reviewers and the material that will leave the project before starting. A missing reviewer stops dispatch. Changing the count is a deliberate user choice.
3. Each selected reviewer first reads the same test plan independently. Once all replies are available, each reviewer compares the shared list of objections. Allow up to two model calls per reviewer. A timeout or an incomplete answer is never a vote for approval.
4. **Auto Escalation** is off by default. Enabling it authorizes future external calls for this feature when a live independent review reaches the configured number of consecutive returns in the same scope. The default is two. Opening an existing feature, retrying a notification or reading earlier versions never triggers a paid batch. The decision remains with the human.

### Deciding what to do

After a completed **CHANGES** verdict, look at **Test Design**. With a matching independent cross-review, compare the original objections, reviewers' reasoning and the proposed checks. Explain the practical consequence of each choice in the user's conversation language. If a reviewer lacks evidence or the consequences are unclear, defer or request a targeted revision. Never decide on the user's behalf.

- Keeping the cases records the human's decision and the required checks. It does not run a review or approve the baseline.
- A separate one-time re-review uses a fresh session on the unchanged version. Only an independently saved PASS can unblock work. A second CHANGES requires revision. HOLD needs clarification. Never turn a retry into another review.
- To change a test, record the reason and use **Revise test design**. A changed version needs its own review. Old opinions are history.
- A Test Design PASS does not establish that tests ran. Run the required checks during implementation or repair. Acceptance and release remain separate.

### Supplying existing opinions

Previously collected opinions can also be imported. With authorization to record an existing review, save `cross-review-vN.json` next to `test-design.json`, replacing N with the current version number. Check the original review actually used those inputs. Never edit the baseline to make evidence match, invent missing opinions, or reuse an old report on a new version.

- Copy `feature` and `seal` from the unchanged baseline, `basis` from the latest version, and `branch` from the active worktree. Use `schema` 1, `stage` "test-design" and numeric `version` N.
- End `rounds` with the current `version`, original review session ID as `session`, numeric case count as `cases` and `verdict` "CHANGES".
- List `findings` in a stable order. Give each a unique `id`, a short `issue`, affected `cases` as text, the `proposedStage` and the observable `acceptance` condition. Include `impact` in plain language. Describe the mistake someone could make and how they would notice it.
- In `reviewers`, identify each distinct external `model` and `session`. Supply `status` "completed", `blindVerdict`, `finalVerdict` and a `comparison` with matching `initial`, `final`, `why` and `items`. Every reviewer must address every finding in order using its `id`, disposition as `class` and a specific `reason`. Preserve the original source separately. The keep option requires a final PASS from every reviewer and a clear disposition for every item. Supported clear dispositions include `Implementation`, `Optional`, `Out of scope` and `Covered`. Do not relabel unresolved issues to enable a button.
- Refresh the Deck and check the displayed version, original verdict and findings. A matching file links opinions to the baseline. It does not authenticate the author or grant approval.

## Pointed edits & syncing

- **"Change this"**: a message with a Node ref (`<doc-id>#<node-id>`) is a pointed edit; `spec-workbench-html` handles it.
- **"Is the doc still true?"**: `spec-workbench-html` › Keep the doc true, then `pnpm lumzel check` (when configured) or the `spec-workbench-html` checklist.
- **Never generate `docs/results/*.html` files**: this workbench only manages feature designs (`design.html`), tickets (`tickets/*.html`), and prototypes (`prototype.html`).

## Where things live

| What | Path |
|---|---|
| Design of a Feature | `docs/features/<id>/design.html` |
| Its tickets (optional) | `docs/features/<id>/tickets/<NN-slug>.html` |
| Its prototype (optional) | `docs/features/<id>/prototype.html` |

## Who does what

| Step | Writes | Reviews |
|---|---|---|
| `spec-workbench-grilling` | the main Session (interview); `spec-workbench-scout` for facts | — |
| `/spec-workbench-to-design` | `spec-workbench-writer` | `spec-workbench-reviewer` |
| `/spec-workbench-to-prototype` | `spec-workbench-writer` | the human |
| `/spec-workbench-to-tickets` | `spec-workbench-writer` | `spec-workbench-reviewer` |
| `/spec-workbench-implement` | `spec-workbench-builder` per ticket (`spec-workbench-scout` reads choices) | the main Session (reviews each subagent result & final diff) |
| `/spec-workbench-review` | — | `spec-workbench-reviewer` |

The four subagents ship with this Deck. A Session that cannot spawn subagents does each brief itself, one at a time.
