# Copilot attachments implementation plan

Goal: approved media attachment experience, with actual provider input, local preview and safe analysis.
Spec: docs/superpowers/specs/2027-01-02-copilot-attachments-design.md

- Write failing tests for strict attachment validation, size/count/type/magic bytes, provider part mapping and video limitations. Implement shared types/limits and server validation/request mapping.
- Write tests for selected workspace/selected model binding, provider errors, no fallback or writes, and history storage. Add read-only attachment-analysis branch to existing authorized Copilot endpoint, dispatch using explicit model token or first enabled key; history stores sanitized text only.
- Write UI source checks and test composer behavior. Implement local file preparation, preview/removal and video still extraction, reject invalid/oversized inputs, Send and keyboard behavior, retry without persisting bytes, clear on conversation change. Keep model and voice positions, use current theme.
- Run focused tests and entire suite, typecheck, production build and mocked browser walkthrough. Review exact diff before requesting publication approval.
