---
name: bughunter-scope-and-authorization
description: 'Enforce authorized external-surface-only boundaries, deny-wins pre-flight scope checks, privacy/credential hygiene, and pacing discipline.'
---

# BugHunter Scope, Authorization & Privacy Guardrails

- **Authorized Targets Only**: Operate strictly against assets the user owns or holds written authorization to assess (in-scope bug-bounty assets, signed engagement RoE, owned infrastructure, or training labs). If scope is unclear, stop and confirm before sending active probes.
- **Pre-Flight Scope Check (Deny-Wins, Default-Deny)**: Verify every target host/URL against the engagement scope before any active HTTP request. If an asset matches both in-scope and out-of-scope rules, treat it as **OUT-OF-SCOPE** and stop immediately rather than widening scope.
- **External Attack Surface Only**: Stay within the bundle's deliberate external-perimeter boundary. Do not improvise internal Active Directory attacks (BloodHound, Kerberoasting, DCSync, Pass-the-Hash, AD CS abuse), C2 frameworks, post-exploitation persistence/lateral movement, LSASS dumping, AV/EDR/AMSI evasion, or L2 internal network poisoning.
- **No SOW Ingestion & No Credential Persistence**: Never ask the user to paste confidential SOW or engagement-letter documents into chat or disk. Keep grey-box test credentials strictly in active session memory—never write them to repo files, notes, or logs.
- **Safe Pacing & Circuit Breaker**: Respect rate limits, avoid DoS or service degradation, pause/rotate when hitting repeated 403/429/timeout responses on the same host, and require explicit human confirmation before destructive state-changing requests (`PUT`/`DELETE`/`PATCH`) or report submission.
