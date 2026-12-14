# Airtable Storage Implementation Plan

> **For agentic workers:** execute task by task with TDD (superpowers:executing-plans). Steps use checkbox syntax.

**Goal:** Persist suggestions and "handled" status in Airtable instead of the browser, without storing subject, sender or body.

**Architecture:** A small `Store` module wraps the Airtable REST API. `/api/emails` merges stored suggestions into the inbox response; `/api/suggest` returns a stored suggestion or generates and saves one; a new `/api/handled` route sets the flag. Airtable failure degrades to "not saved", never blocks mail.

**Tech Stack:** Airtable REST API (fetch), existing Next.js app, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-email-suggestion-dashboard-design.md` (Amendment 2026-12-14)

## Global Constraints

- Stored fields only: `Message ID`, `Summary`, `Priority`, `Reply needed`, `Suggested reply`, `Key points`, `Risks`, `Handled`, `Generated at`. Never subject, sender or body.
- Env: `AIRTABLE_TOKEN`, `AIRTABLE_BASE_ID`, `AIRTABLE_TABLE` (default `Suggestions`). Missing token or base id means storage is "off".
- Upsert merges on `Message ID`; saving a suggestion must not overwrite `Handled`.
- Token is server-only. Mail remains read-only.

## Review Focus

1. Airtable down or 401/429: emails and fresh suggestions still show, with a "not saved" notice.
2. Message ID containing quotes or backslashes cannot break out of the lookup formula.
3. Regenerate must really call Claude again and overwrite the stored suggestion, keeping Handled.
4. Corrupt or hand-edited Airtable rows (bad Priority, empty Summary) are ignored, not crashing the inbox.
5. Marking handled on one device appears on another after the next 60 s refresh.

## Tasks

### Task A: Store module — `src/lib/airtable.ts`, tests `tests/lib/airtable.test.ts`
**Produces:** `class AirtableError extends Error { status }`; `type StoredEntry = { suggestion: Suggestion | null; handled: boolean }`; `type Store = { getByMessageIds(ids: string[]): Promise<Map<string, StoredEntry>>; saveSuggestion(id: string, s: Suggestion): Promise<void>; setHandled(id: string, handled: boolean): Promise<void> }`; `createStore(cfg: { token; baseId; table }, fetchImpl = fetch): Store`; `storeFromEnv(env = process.env, fetchImpl = fetch): Store | null`; `export const suggestionSchema` from `suggest.ts`.
- [ ] Failing tests: lookup request (GET, bearer, `filterByFormula` with ids, 10 ids per request, follows `offset`); mapping of rows to entries (key points/risks split by newline; checkbox absent = false); invalid rows skipped; empty id list makes no request; quote/backslash escaping; `saveSuggestion` PATCH with `performUpsert.fieldsToMergeOn = ['Message ID']`, no `Handled` field; `setHandled` PATCH with only `Message ID` + `Handled`; non-2xx throws `AirtableError` with status; `storeFromEnv` null when token or base id missing, default table `Suggestions`.
- [ ] Run (RED) → implement → run (GREEN) → commit.

### Task B: Routes — `src/app/api/emails/route.ts`, `suggest/route.ts`, new `handled/route.ts`; tests in `tests/api/routes.test.ts`
**Consumes:** `storeFromEnv`. **Produces:** `GET /api/emails` → `{ emails, suggestions: Record<string, Suggestion>, handled: string[], storage: 'ok' | 'off' | 'unavailable' }`; `POST /api/suggest` body `{ id, regenerate?: boolean }` → `{ suggestion, saved: boolean }`; `POST /api/handled` body `{ id, handled: boolean }` → `200 { ok: true }` | `400` | `401` | `503 { error: 'storage_unavailable' }`.
- [ ] Failing tests: emails merges stored data; store off → `storage: 'off'`; store throws → `storage: 'unavailable'` and emails still returned; suggest returns stored suggestion without calling Claude; `regenerate: true` calls Claude and saves; save failure → `saved: false` with suggestion still returned; handled validates body, requires auth, 503 when store off or failing.
- [ ] Run (RED) → implement → GREEN → commit.

### Task C: UI and docs — `src/hooks/useEmails.ts`, `src/components/Dashboard.tsx`, remove `src/lib/cache.ts` and its test, README, `.env.example`
- [ ] Update Dashboard tests first: new response shape; stored suggestions shown without a `/api/suggest` call; regenerate sends `regenerate: true`; handled calls `/api/handled` and survives a refresh; "not saved" notice when `storage` is `off`/`unavailable` or `saved: false`.
- [ ] RED → implement (server data merged with local overrides; handled overrides cleared once the server agrees) → GREEN → `npm run build` → commit.
- [ ] README: Airtable table columns, token scopes, env vars.
