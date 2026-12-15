---
name: spec-workbench-to-design
description: Turn the settled Session into a reviewed, confirmed Visual Doc design. No interview, just synthesis.
disable-model-invocation: true
---

You orchestrate; subagents read and write. Keep your own context to their short replies. Never open the design doc yourself.

1. Spawn the `spec-workbench-writer` subagent with this brief:
   > Synthesize `docs/features/<id>/design.html` from its settled `decisions` block. Do not interview. Fill these blocks in order, skipping any that do not apply:
   > - `kpi`: scope at a glance (Nodes, endpoints, tables, risks)
   > - Record the original goal, in-scope behavior, exclusions, required evidence and exit conditions. Map each source requirement to a stable Node. For UI requirements link the reference screenshot and the action it illustrates when available. Flag missing required references. Keep unapproved changes open, including omissions and proposed substitutions. Record who accepted each change and which checks it affects.
   > - `flow`: the user-facing path, with `data-doc-gate` on human checkpoints
   > - `architecture`: modules and edges; new modules `data-doc-status="planned"`, touched ones `"changed"`
   > - `sequence`: the one interaction that is hardest to get right
   > - `er`, `api-table`: data and contract
   > - `decisions`: keep the settled tree from grilling
   > - `table` of risks (risk, likelihood, impact, response), then a `callout` for the single biggest one
   >
   > Give every code-bound Node `data-doc-status="planned"` and `data-doc-links` to the files, `table:` and `test:` it will touch. Write it as a self-contained HTML doc (call the Skill tool with "spec-workbench-html" for the contract). Name the test seams in the Node's `data-doc-note`; prefer few, high seams.

   Paste any decisions settled in this Session or via the Deck UI into the brief. If it returns open decisions, stop and show them.
2. Spawn the `spec-workbench-reviewer` subagent: "Review `docs/features/<id>/design.html` and return findings directly (do not write any result file)."
3. If it reports any `blocker`, spawn the `spec-workbench-writer` again with the findings and "fix every blocker, then majors where cheap". Then re-run step 2. At most 2 fix rounds; carry what is left to the gate.
4. **GATE.** Show `docs/features/<id>/design.html` and the remaining findings by severity. Ask the human to confirm. On yes, have `spec-workbench-writer` (or do the minimal targeted edit directly) set `<html data-doc-status="confirmed">` and sync the hero `<span class="pill s-confirmed">confirmed</span>` + `data-doc-date`, then run `pnpm lumzel check docs/features/<id>/design.html` if configured.
