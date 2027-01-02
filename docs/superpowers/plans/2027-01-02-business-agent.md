# Business Agent Implementation Plan
> Execute tests first, then implement and review.
Goal: natural language business actions with signed review and verified execution.
Architecture: extend BusinessInput and existing preview/approval engine, route validated model intents through workspace validation, expose guided product forms.
Spec: docs/superpowers/specs/2027-01-02-business-agent-design.md
- [x] Tests: add product creation/edit, unknown stock, idempotent same approval, stale and cross-workspace refusal, moderator restrictions.
- [x] Extend product preview/approval; preserve existing fields; no migrations or new RLS.
- [x] Tests: model interpreter allowlist and explicit copied values, unknown or injected fields and scope rejected.
- [x] Extend typed intent and provider guidance; route to existing signed preview; add local Bengali product help and common complete instruction.
- [x] Add guided product fields and validate layout; test full suite and TypeScript/build.
Review: missing price, numeric boundaries, partial IDs, tampered/replayed approval, workspace mismatch, role change, optional fields, no implicit modification.
