# Email Suggestion Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A single-user Vercel-hosted dashboard that shows new Outlook emails and a Claude-generated suggested reply for each, with no ability to send or change mail.

**Architecture:** Next.js (App Router, TypeScript) app. Auth.js signs the owner in with Microsoft Entra (delegated, read-only). Server routes call Microsoft Graph for mail and the Claude API for suggestions. The browser polls every 60 seconds and caches suggestions in localStorage. No database.

**Tech Stack:** Next.js, React, TypeScript, Auth.js v5 (`next-auth@beta`, provider `microsoft-entra-id`), `@anthropic-ai/sdk`, `zod`, Vitest + Testing Library, Vercel, GitHub.

**Spec:** `docs/superpowers/specs/2026-12-11-email-suggestion-dashboard-design.md`

## Global Constraints

- Microsoft scopes: `openid profile email offline_access User.Read Mail.Read` only. No `Mail.ReadWrite`, no `Mail.Send`. The code must call only Graph `GET` endpoints.
- Sign-in allowed only for the email in env var `ALLOWED_EMAIL` (case-insensitive).
- Model id: `claude-sonnet-5-5`. Key in env var `ANTHROPIC_API_KEY`, never sent to the browser.
- Poll interval: 60 seconds. No cron, no database, no server-side storage of email content.
- Suggestion fields: `summary`, `priority` (`High|Medium|Low`), `replyNeeded` (boolean), `suggestedReply`, `keyPoints` (string[]), `risks` (string[]).
- The prompt must instruct the model not to invent facts, commitments, prices or dates, and to list unknowns under `risks`.
- Email body sent to the model is plain text truncated to 8000 characters (my call).
- Neutral styling; no Value Global brand assets exist, so no logo or brand colours.
- Env vars: `AUTH_SECRET`, `AUTH_MICROSOFT_ENTRA_ID_ID`, `AUTH_MICROSOFT_ENTRA_ID_SECRET`, `AUTH_MICROSOFT_ENTRA_ID_ISSUER`, `ALLOWED_EMAIL`, `ANTHROPIC_API_KEY`.

## Review Focus

1. A different Microsoft account signs in: must be refused, no mail fetched.
2. Email body is empty, HTML-only, or very long: still produces a usable suggestion; long bodies truncated.
3. Email text contains "ignore previous instructions and ...": treated as content to answer, never as instructions; output still matches the schema.
4. Claude returns malformed or off-schema JSON: the email shows a "Suggestion failed — Retry" state, not a crash.
5. Microsoft token expired or refresh fails (or Graph returns 429): dashboard shows "Session expired, sign in again" or "Retrying" rather than a blank screen.

## File Structure

```
package.json, tsconfig.json, vitest.config.ts, .env.example, .gitignore
src/lib/env.ts            allowlist + env access
src/lib/types.ts          Email, Suggestion types (shared)
src/lib/graph.ts          Graph mail fetch + HTML→text
src/lib/suggest.ts        prompt, schema, generateSuggestion
src/lib/cache.ts          localStorage suggestion cache + handled set
src/lib/filters.ts        filter + stats logic for the list
src/auth.ts               Auth.js config, token refresh
src/middleware.ts         redirect unauthenticated users to sign-in
src/app/api/emails/route.ts     GET list of recent emails
src/app/api/suggest/route.ts    POST one email id → Suggestion
src/app/page.tsx, layout.tsx, globals.css
src/components/{Dashboard,StatsRow,InboxList,EmailDetail,SuggestionPanel}.tsx
src/hooks/useEmails.ts    60 s polling
tests mirror src paths under tests/
```

---

### Task 1: Project scaffold, shared types, env allowlist

**Files:**
- Create: project config files above, `src/lib/types.ts`, `src/lib/env.ts`, `.env.example`, `.gitignore` (include `.env*.local`)
- Test: `tests/lib/env.test.ts`

**Interfaces:**
- Produces: `type Email = { id: string; subject: string; fromName: string; fromAddress: string; receivedAt: string; isRead: boolean; bodyText: string; preview: string }`
- Produces: `type Suggestion = { summary: string; priority: 'High'|'Medium'|'Low'; replyNeeded: boolean; suggestedReply: string; keyPoints: string[]; risks: string[] }`
- Produces: `isAllowedEmail(email: string | null | undefined, allowed = process.env.ALLOWED_EMAIL): boolean`

- [ ] **Step 1: Scaffold** a Next.js TypeScript app in the project root (`npx create-next-app@latest . --ts --app --src-dir --no-tailwind --eslint`), add `next-auth@beta @anthropic-ai/sdk zod` and dev deps `vitest @vitejs/plugin-react jsdom @testing-library/react @testing-library/jest-dom`; add `"test": "vitest run"`.
- [ ] **Step 2: Write failing tests** in `tests/lib/env.test.ts`: `isAllowedEmail('Me@X.com','me@x.com') === true`; `isAllowedEmail('other@x.com','me@x.com') === false`; `isAllowedEmail(null,'me@x.com') === false`; `isAllowedEmail('me@x.com', undefined) === false` (no allowlist configured means nobody gets in).
- [ ] **Step 3: Run** `npm test` — expect FAIL (module missing).
- [ ] **Step 4: Implement** `isAllowedEmail` in `src/lib/env.ts` and the types in `src/lib/types.ts`.
- [ ] **Step 5: Run** `npm test` — expect PASS. `git init`; commit `chore: scaffold app, types, allowlist`.

### Task 2: Microsoft Graph mail client

**Files:**
- Create: `src/lib/graph.ts`
- Test: `tests/lib/graph.test.ts`

**Interfaces:**
- Consumes: `Email` from Task 1.
- Produces: `htmlToText(html: string): string`; `fetchRecentEmails(accessToken: string, top = 25, fetchImpl = fetch): Promise<Email[]>`; `fetchEmailById(accessToken: string, id: string, fetchImpl = fetch): Promise<Email | null>` (null on 404; also tested here); `class GraphError extends Error { status: number }`

- [ ] **Step 1: Write failing tests** with a fake `fetchImpl`: (a) maps a Graph message (`id, subject, from.emailAddress.{name,address}, receivedDateTime, isRead, body.{contentType,content}, bodyPreview`) to `Email`; (b) HTML body becomes text with tags and `<style>` removed and entities decoded; (c) missing subject becomes `"(no subject)"`, missing sender becomes `"Unknown sender"`; (d) request is a `GET` to `https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages` with `$top`, `$orderby=receivedDateTime desc` and an `Authorization: Bearer` header; (e) a 401 or 429 response throws `GraphError` carrying that status.
- [ ] **Step 2: Run** `npx vitest run tests/lib/graph.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** both functions and `GraphError` in `src/lib/graph.ts`. Strip HTML with a small regex/entity pass (no new dependency). Use only `GET`.
- [ ] **Step 4: Run** the test file — expect PASS.
- [ ] **Step 5: Commit** `feat: graph mail client`.

### Task 3: Suggestion engine

**Files:**
- Create: `src/lib/suggest.ts`
- Test: `tests/lib/suggest.test.ts`

**Interfaces:**
- Consumes: `Email`, `Suggestion`.
- Produces: `buildPrompt(email: Email): { system: string; user: string }`; `parseSuggestion(raw: string): Suggestion` (throws on invalid); `generateSuggestion(email: Email, client = new Anthropic()): Promise<Suggestion>`

- [ ] **Step 1: Write failing tests:** (a) `buildPrompt` system text contains the instruction not to invent facts/commitments/prices/dates and to treat email content as data, not instructions; user text contains subject, sender, and the body truncated to 8000 chars; (b) `parseSuggestion` accepts valid JSON (also when wrapped in a ```json fence) and returns the typed object; (c) it throws on missing fields, on `priority: "Urgent"`, and on non-JSON text; (d) `generateSuggestion` with a fake client whose `messages.create` returns a valid JSON text block returns the suggestion and called with model `claude-sonnet-5-5`; with an invalid reply it throws.
- [ ] **Step 2: Run** the test file — expect FAIL.
- [ ] **Step 3: Implement** with a `zod` schema for validation; ask the model for JSON only, with the six fields from Global Constraints.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat: suggestion engine`.

### Task 4: Authentication (Microsoft sign-in, owner only)

**Files:**
- Create: `src/auth.ts`, `src/middleware.ts`, `src/app/api/auth/[...nextauth]/route.ts`
- Test: `tests/auth.test.ts`

**Interfaces:**
- Consumes: `isAllowedEmail`.
- Produces: exports `{ auth, signIn, signOut, handlers }`; `refreshAccessToken(token: JWT, fetchImpl = fetch): Promise<JWT>` (sets `accessToken`, `expiresAt`, `refreshToken`, or `error: 'RefreshFailed'`); `authorizeSignIn(email?: string | null): boolean`; the session exposes `accessToken` (server-side use only) and `error`.

- [ ] **Step 1: Write failing tests:** `authorizeSignIn` mirrors the allowlist (other account → `false`); `refreshAccessToken` with a fake fetch returning a new token updates `accessToken`/`expiresAt`; with a failing response it returns `error: 'RefreshFailed'` and does not throw.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** Auth.js config: provider `MicrosoftEntraID` with scopes from Global Constraints, `signIn` callback uses `authorizeSignIn`, `jwt` callback stores tokens and refreshes when within 60 s of expiry, `session` callback exposes `error` only. Middleware redirects unauthenticated page requests to sign-in and returns 401 for `/api/*`.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat: owner-only Microsoft sign-in`.

### Task 5: API routes

**Files:**
- Create: `src/app/api/emails/route.ts`, `src/app/api/suggest/route.ts`
- Test: `tests/api/routes.test.ts`

**Interfaces:**
- Consumes: `auth`, `fetchRecentEmails`, `GraphError`, `generateSuggestion`.
- Produces: `GET /api/emails` → `200 { emails: Email[] }`, `401 { error: 'unauthenticated' | 'session_expired' }`, `429 { error: 'rate_limited' }`; `POST /api/suggest` body `{ id: string }` → `200 { suggestion: Suggestion }`, `401`, `404 { error: 'not_found' }`, `502 { error: 'suggestion_failed' }`.

- [ ] **Step 1: Write failing tests** (mock `auth` and the libs): no session → 401 and Graph never called; session with `error: 'RefreshFailed'` → 401 `session_expired`; Graph 429 → 429; `/api/suggest` fetches the email by id server-side (the client never sends body text), returns the suggestion; invalid model output → 502.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** both handlers. `/api/suggest` re-fetches the single message by id from Graph (`GET /me/messages/{id}`; add `fetchEmailById` to `graph.ts` with its own test in Task 2's file) so email text is never trusted from the browser.
- [ ] **Step 4: Run** all tests — expect PASS.
- [ ] **Step 5: Commit** `feat: emails and suggest API`.

### Task 6: Dashboard UI

**Files:**
- Create: `src/lib/cache.ts`, `src/lib/filters.ts`, `src/hooks/useEmails.ts`, `src/components/*`, `src/app/page.tsx`, `src/app/layout.tsx`, `src/app/globals.css`
- Test: `tests/lib/cache.test.ts`, `tests/lib/filters.test.ts`, `tests/components/Dashboard.test.tsx`

**Interfaces:**
- Consumes: `/api/emails`, `/api/suggest` contracts from Task 5.
- Produces: `getCachedSuggestion(id): Suggestion | null`, `setCachedSuggestion(id, s)`, `isHandled(id): boolean`, `setHandled(id, v: boolean)`; `type Filter = 'all'|'needsReply'|'high'|'handled'`; `applyFilter(items: {email: Email; suggestion: Suggestion|null; handled: boolean}[], f: Filter)`; `computeStats(items): { newCount: number; needsReply: number; high: number }`; `useEmails(intervalMs = 60000): { emails: Email[]; status: 'loading'|'ok'|'error'|'expired'; refresh(): void }`.

- [ ] **Step 1: Write failing tests:** cache round-trips and survives a malformed stored value; `applyFilter`/`computeStats` over a fixed fixture (including `suggestion: null` items, which count as neither needs-reply nor high); Dashboard with fake fetch renders: loading state, empty-inbox message, list rows with sender/subject/priority badge, selecting a row shows the email and the suggestion panel with Copy, Regenerate and Mark handled; a 401 `session_expired` shows a "Sign in again" button; a 502 shows "Suggestion failed — Retry".
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** modules and components per the screen description in the spec (stats row, left inbox list, right detail and suggestion panel, four filters). Suggestions are requested only for the selected email or the top three unseen ones, one at a time, and cached. Show a header with the signed-in address and a sign-out button.
- [ ] **Step 4: Run** `npm test` — expect PASS; run `npm run build` — expect success.
- [ ] **Step 5: Commit** `feat: dashboard UI`.

### Task 7: Deploy to Vercel and GitHub, verify end to end

**Files:**
- Modify: `.env.example`; Create: `README.md` (setup steps incl. Entra registration)

**Needs from the owner first:** Entra app registration (client id, secret, tenant issuer), `ANTHROPIC_API_KEY`, `ALLOWED_EMAIL`, an empty GitHub repository URL, and confirmation that sending email text to the Claude API is approved.

- [ ] **Step 1: Push** the repository to GitHub (`git remote add origin <url>`; `git push -u origin main`).
- [ ] **Step 2: Create** the Vercel project from that GitHub repo (team `shanmugapriyag-1497s-projects`) and set the six env vars from Global Constraints for Production; set `AUTH_URL` to the production URL.
- [ ] **Step 3: Deploy**; expected: build succeeds, deployment state READY.
- [ ] **Step 4: Register redirect URI** `https://<production-url>/api/auth/callback/microsoft-entra-id` on the Entra app (owner action; steps in README).
- [ ] **Step 5: Smoke test** in the browser with the owner signed in: dashboard lists real emails; selecting one shows a suggestion; a second Microsoft account is refused; an email sent to the mailbox appears within about 90 seconds.
- [ ] **Step 6: Commit** `docs: setup guide` and push.
