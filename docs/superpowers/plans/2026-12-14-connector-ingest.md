# Connector Ingest Implementation Plan

> **For agentic workers:** execute task by task with TDD (superpowers:executing-plans).

**Goal:** Replace Microsoft sign-in and the Claude API with an authenticated ingest endpoint fed by a scheduled Claude task using the Microsoft 365 connector; the dashboard reads Airtable only.

**Architecture:** `/api/ingest/check` and `/api/ingest` (bearer secret) → Airtable; `/api/emails` lists recent records from Airtable; `/api/handled` unchanged; passcode login with HMAC-signed cookie checked by the proxy.

**Tech Stack:** Next.js 16, Airtable REST, Vitest. Removes `next-auth`, `@anthropic-ai/sdk`.

**Spec:** `docs/superpowers/specs/2026-12-11-email-suggestion-dashboard-design.md` (Amendment 2)

## Global Constraints
- No code path may call Microsoft Graph or any mail-writing API; no Microsoft or Anthropic credentials in the app.
- Env: `INGEST_TOKEN`, `DASHBOARD_PASSCODE`, `SESSION_SECRET`, `AIRTABLE_TOKEN`, `AIRTABLE_BASE_ID`, `AIRTABLE_TABLE` (default `Suggestions`).
- Preview capped at 1000 characters; ingest batches capped at 25 emails; `Handled` is never overwritten by ingest.
- Airtable failures log status only.

## Review Focus
1. Wrong/missing ingest token, or missing env: 401/503, nothing stored.
2. Malformed or oversized ingest payload (bad priority, 10k-char fields, 100 emails): rejected or truncated, no partial crash.
3. Re-ingesting the same email updates it without un-handling it.
4. Passcode/cookie: tampered or expired cookie rejected; comparison constant-time; unset passcode/secret locks everyone out.
5. Dashboard with an empty Airtable table, or Airtable down: clear message, no blank page.

## Tasks
- **A. Cleanup:** remove Graph/Anthropic/Auth.js code, routes `/api/suggest` and `/api/auth`, deps; move `suggestionSchema` to `src/lib/schema.ts`.
- **B. Passcode session:** `src/lib/session.ts` (`signSession`, `verifySession`), `/api/login`, `/login` page, `access.ts` + `proxy.ts` updated; tests.
- **C. Store:** extend `src/lib/airtable.ts` with `saveEmail(record)` (upsert, no Handled), `listRecent(limit)` (sorted by Received at desc); tests.
- **D. API:** `/api/ingest/check`, `/api/ingest`, `/api/emails` from Airtable; tests.
- **E. UI:** simplify Dashboard (no suggestion queue/regenerate), Open in Outlook link, login page; tests.
- **F. Docs + task:** README, `.env.example`, `docs/scheduled-task-prompt.md`; build; review; push.
