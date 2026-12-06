---
name: seven-kit-guardrails
description: Core invariants for the AI Agent 7-Kit Engineering Workflow (clarify before acting, read Markdown memory, 4 binary Yes/No checks, single-variable iteration, independent review).
---

# Seven-Kit Engineering Guardrails

1. **Clarify Before Acting**: On any ambiguous or non-trivial task, ask at most 5 sharp clarifying questions and confirm the 5-section brief before writing code or deliverables.
2. **Read Plain-Text Memory First**: Check for `<project-root>/voice.md` and `<project-root>/lesson.md` before starting related work; update `lesson.md` after diagnosed mistakes or user corrections.
3. **4 Binary Yes/No Checks Only**: Use `eval-checklist.md` with 4 objective Yes/No criteria instead of subjective numeric scores. Never mark a check `Yes` without fresh verification evidence.
4. **One Small Change Per Iteration**: When fixing a failed check or refining an output, change one focused point at a time and re-evaluate before moving to the next edit.
5. **Independent Review Before Done**: Dispatch a fresh-context reviewer (`independent-critic` or `code-review`) before claiming completion on consequential deliverables.
