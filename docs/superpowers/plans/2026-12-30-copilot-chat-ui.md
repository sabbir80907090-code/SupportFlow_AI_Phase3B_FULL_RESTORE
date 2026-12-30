# Copilot Chat UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A polished responsive chat experience inspired by ChatGPT.
**Architecture:** Existing component and API remain authoritative; presentation and small pure UI helpers change only.
**Tech Stack:** Next.js, React, Tailwind, CSS, Node tests.
**Spec:** docs/superpowers/specs/2026-12-30-copilot-chat-ui.md

## Constraints
No change to signed approval behavior, workspace membership, history APIs, or database. Preserve Bangla, English, mobile, desktop, and dark mode.
## Tasks
- [x] Write failing tests for grouping/filtering and keyboard submission.
- [x] Implement history grouping/filter, responsive history rail, clean message and composer layout, collapsible tools.
- [x] Preserve loading/error states and explicit approval; check old-message pagination and responsive overflow.
- [x] Run tests, typecheck and browser smoke tests (desktop, mobile, and dark mode; synthetic data).
- [ ] Verify production build, push and deploy Preview.
