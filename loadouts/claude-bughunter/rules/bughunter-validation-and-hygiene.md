---
name: bughunter-validation-and-hygiene
description: 'Require concrete exploit completion proof, the 7-Question Gate before reporting, and strict PII/token redaction in captured evidence.'
---

# BugHunter Validation Gate & Evidence Hygiene

- **Exploit Completion Before Claiming Proof**: Never declare a vulnerability confirmed—or dead—one step early. Inspect and follow `3xx` redirects to read the final response/DOM, define one concrete expected observable before sending a payload, diff the actual response against it, and change approach after repeated identical failures instead of looping the same request.
- **Mandatory 7-Question Gate Before Any Report**: Before drafting a submission, verify all 7 questions from `triage-validation`:
  1. Can an attacker trigger this right now with a real HTTP request?
  2. Is the impact on the program's accepted impact list?
  3. Is the asset explicitly in scope?
  4. Does it work without privileged access an attacker cannot obtain?
  5. Is it distinct from known/documented/intended behavior?
  6. Can impact be proven beyond "technically possible"?
  7. Is it off the program's never-submit / out-of-scope list?
  Route every candidate to **PASS**, **KILL**, **CHAIN-REQUIRED**, or **DOWNGRADE**—never "exploit further out of scope" to manufacture impact.
- **Evidence Hygiene & Redaction**: Before saving or attaching screenshots, HAR files, curl outputs, or PoC transcripts, redact session cookies, authorization headers, API keys, and any other-user PII (masking non-owned data to the minimum needed to prove impact). Remind the user to rotate test-account credentials and tokens after submission.
- **Never Auto-Submit**: Always present drafted reports for explicit operator review and approval.
