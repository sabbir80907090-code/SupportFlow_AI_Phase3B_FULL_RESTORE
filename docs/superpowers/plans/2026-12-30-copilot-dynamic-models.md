# Copilot Dynamic Model Picker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Show up to four suggestions based on the actual enabled API key, and route explicitly selected Copilot model calls to it alone.
**Architecture:** Server model discovery (existing provider adapter), bounded model ranking and actor-scoped HMAC choice; UI selects API key and model in the Copilot header.
**Tech Stack:** Next.js, React, TypeScript, provider APIs.
**Spec:** docs/superpowers/specs/2026-12-30-copilot-dynamic-models.md
- [x] Test exact key/model routing, actor/business token binding, top-four ranking, provider errors.
- [x] Implement live discovery and picker with explicit Auto option; no new schema.
- [ ] Verify role/key scoping through route tests and complete suite; build and deploy approved update.
