# Business Copilot History Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax.

**Goal:** Durable tenant-isolated shared Copilot conversations and verified read continuity.
**Architecture:** RLS protected history, service-only append, authenticated route, paginated UI, bounded trusted read context.
**Tech Stack:** PostgreSQL, Supabase, Next.js, TypeScript, React, Node test.
**Spec:** docs/superpowers/specs/2026-12-30-copilot-history.md

## Global Constraints
No cross-business reads; only owner/admin/agent membership; no stored approval tokens; no new mutation authority; no production deployment without approval.
## Review Focus
Forged thread ID, revoked membership, stale read anchor, historical approval replay, database outage and long-history pagination.

### Task 1: History storage and read context
- [ ] Add failing tests for redaction, bounded snapshots, read anchors and schema constraints.
- [ ] Add migration, history helpers, validated read-only follow-ups, and run tests.
### Task 2: API and UI
- [ ] Test history route isolation and persistence, then implement authenticated listing, opening, append and context retrieval.
- [ ] Add business history list/new chat, reopen and older messages; preserve existing approval controls.
- [ ] Run suite, typecheck, production build; validate additive migration in staging.
- [ ] Commit and push feature branch, then create Vercel preview.
