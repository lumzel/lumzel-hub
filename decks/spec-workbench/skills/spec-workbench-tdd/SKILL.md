---
name: spec-workbench-tdd
description: Test-driven development in vertical slices, tied to Visual Doc Nodes. Use when building a feature or fixing a bug test-first, or the user mentions red-green, TDD, or 先写测试.
---

# Test-driven development

When the project has a `GLOSSARY.md`, read it so test names use the domain language.

## Seams first

A **seam** is the public interface where you observe behavior without reaching inside. Before any test, list the seams you will test, one line each on what it catches and misses. Seams already named in `#tests` or Node `data-doc-note` of a confirmed `design.html` / ticket are pre-confirmed; if a required seam is still missing or unconfirmed, confirm it with the user first. Prefer existing seams and the highest one possible. No test at an unconfirmed seam.

If a test baseline is supplied, use each relevant case ID to connect the rule, its counterexample and its observed result. Derive expected values independently from the confirmed behavior. Verify one case at a time, including what should change when a single condition is reversed. For a repair, explain why earlier tests missed the defect and which related paths need a regression check. Keep edits within the authorized scope.

## The loop

One slice = one Node (or part of one).

1. **Red.** Write one failing test at a confirmed seam. Name it after the behavior: "cached invoice is returned without a DB read".
2. **Green.** Write only enough code to pass. Tag the main symbol with `// lumzel:<doc-id>#<node-id>`.
3. Add the test file to the Node's `links` as `test:<path>`.
4. Repeat for the next slice. Do not write tests ahead.

## Good tests

- Verify behavior through public interfaces; they survive refactors.
- Expected values come from an independent source (a literal, a worked example, the spec), never recomputed the way the code does.
- Mock only at system boundaries (network, clock, third-party), never internal collaborators.

Refactoring is not part of the loop. It belongs to review.
