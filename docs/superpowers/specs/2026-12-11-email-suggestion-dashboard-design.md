# Email Suggestion Dashboard — Design

Date: 2026-12-11 · Status: awaiting approval · Size: project

## Problem and intent
A Value Global consultant receives many client emails. They want a dashboard that shows new Outlook emails as they arrive and, for each, a suggested answer they can read and reuse. The tool never replies, sends, deletes or changes any email.

## Goals
- Show new Outlook (Microsoft 365) emails in a dashboard, refreshing automatically while it is open.
- For each email: a short summary, priority, whether a reply is needed, and a suggested reply draft with key points and risks.
- Single user only. Deployed on Vercel, source on GitHub.

## Non-goals
- Sending, replying, drafting into Outlook, or any write action on the mailbox.
- Multi-user support, teams, roles.
- Background processing while the dashboard is closed (see Constraints).

## Anti-goals (failure even if it "works")
- Any code path that can send or modify mail. The app requests the read-only `Mail.Read` permission only, so this is enforced by Microsoft, not just by our code.
- Storing full email bodies in a cloud database.
- Anyone other than the owner being able to sign in and read the mailbox.

## Approaches considered
1. **Hosted app on Vercel (chosen by user):** Next.js (React) on Vercel, own Microsoft sign-in, Claude API for suggestions.
2. Local-only app on the laptop: best for confidentiality, but not what the user asked for.
3. Power Automate no-code: depends on licences, weak dashboard. Rejected.

The user chose hosting on Vercel with GitHub. Findings that shaped the design:
- The Microsoft 365 connection in Claude works for Claude only (it holds Mail.Read, so Microsoft allows mail access for this account). A deployed app cannot reuse it. It needs its own Microsoft Entra app registration.
- GitHub CLI is not installed on this machine, so a GitHub repository must be created or connected.

## Design (my calls, open to change)
- **Stack:** Next.js (React) on Vercel. Server routes call Microsoft Graph and Claude. My call: Next.js rather than plain React because tokens must stay server-side.
- **Sign-in:** Auth.js with Microsoft Entra, delegated `Mail.Read` + `offline_access` + `User.Read`. Access is locked to one allowed email address set in an environment variable.
- **New-mail detection:** the open dashboard asks the server for new mail every 60 seconds. My call: no scheduled background job, because Vercel's free plan only allows daily scheduled jobs and a background job would need a stored long-lived mailbox token. Consequence: emails appear within about a minute while the dashboard is open, and catch up when you open it.
- **Suggestions:** Claude API (`claude-sonnet-5-5`), key held as a Vercel environment variable. Output is structured: summary, priority (High/Medium/Low), reply needed (yes/no), suggested reply, key points, risks or assumptions. The prompt tells the model not to invent facts, commitments, prices or dates, and to flag what is unknown.
- **Storage:** none in the cloud. Suggestions are cached in the browser (localStorage) so each email is processed once. My call: skip Supabase in v1 to keep email content off any database. Trade-off: the cache is per browser.
- **Screen:** top row of counts (new, needs reply, high priority). Left: inbox list with sender, subject, time, priority badge. Right: selected email and a suggestion panel with Copy, Regenerate, and "Mark handled". Filters: All / Needs reply / High priority / Handled. Empty, loading and error states included.
- **Branding:** no Value Global brand assets are available here, so v1 uses a clean neutral style. Flagged for replacement if a brand kit is supplied.

## Constraints and risks
- **Confidentiality:** email content (sender, subject, body text) is sent to the Claude API to produce suggestions. Client emails may be confidential, so the user must confirm this is approved under Value Global policy before real use. I do not know the relevant policy name or number.
- **Microsoft consent:** the tenant may require an IT admin to approve the app registration. Unknown until tried.
- **Free-tier limits:** Vercel function time limits apply; suggestions are generated one email at a time to stay within them.

## What the user must provide
1. A Microsoft Entra app registration (steps will be given; redirect URL set after first deploy).
2. An Anthropic API key.
3. A GitHub repository (new, empty) or permission to install the GitHub CLI.
4. The email address allowed to sign in.

## Left to the builder
Exact visual styling, prompt wording, polling and error-retry details, test setup.

## Amendment 2026-12-14: Airtable storage (replaces "Storage: none in the cloud")
Requested by the user. Reconfirmed by the user: the tool shows suggestions only and never replies or sends.

- **What is stored (my call, privacy-minimal):** one Airtable record per email in a table named `Suggestions`: Message ID (primary), Summary, Priority (single select High/Medium/Low), Reply needed (checkbox), Suggested reply, Key points, Risks, Handled (checkbox), Generated at. **Not stored:** subject, sender, body. The inbox list still comes live from Outlook. Open question for the user: also store subject, sender and received time? (Default: no.)
- **Flow:** `/api/emails` returns recent emails merged with their stored suggestion and handled flag (one Airtable lookup for the listed ids). `/api/suggest` returns the stored suggestion if one exists, otherwise generates, stores and returns it; Regenerate overwrites. A new `/api/handled` route sets the Handled flag. The browser localStorage cache is removed.
- **If Airtable is unreachable:** suggestions are still generated and shown, but not saved; the dashboard shows a small "not saved" notice. Mail is never blocked by Airtable.
- **Config (env vars):** `AIRTABLE_TOKEN` (personal access token scoped to one base, scopes `data.records:read` and `data.records:write` only), `AIRTABLE_BASE_ID`, `AIRTABLE_TABLE` (default `Suggestions`).
- **Risk:** the AI text can still mention client details, and Airtable is a third-party cloud service. The user must confirm this is approved under Value Global policy, as for the Claude API.

## Amendment 2026-12-14 (2): Outlook access via Claude's Microsoft 365 connector (replaces Microsoft Entra sign-in and the Claude API key)
Approved by the user after an investigation of alternatives (IMAP/POP: basic auth disabled; add-in: no "mail received" event; forwarding rule, browser automation and borrowed Microsoft app ids rejected). Constraints from the user: no Power Automate, no manually created Entra app or secret, never send/reply/forward/delete, keep Airtable, Claude for suggestions, GitHub, Vercel.

- **Flow:** a scheduled Claude task (runs while the Claude desktop app is open; every 15 minutes) lists the newest Inbox emails with the Microsoft 365 connector's *read-only* search/read tools, asks the Vercel app which are already known (`POST /api/ingest/check`), reads the new ones, writes the summary/priority/suggested reply itself, and posts the results to `POST /api/ingest`. Vercel stores them in Airtable. The dashboard reads only Airtable.
- **No Microsoft or Anthropic credentials on Vercel.** Removed: Entra sign-in, Graph client, Claude API call, Regenerate, `/api/suggest`.
- **Stored in Airtable (reverses the earlier "no subject/sender" choice, approved by the user):** Message ID, Subject, From name, From address, Received at, Preview (max 1000 chars, from the connector's preview, not the full body), Is read, Outlook link, Summary, Priority, Reply needed, Suggested reply, Key points, Risks, Handled, Generated at.
- **Auth:** task → Vercel with a shared secret (`INGEST_TOKEN`, bearer, constant-time compare); user → dashboard with a passcode (`DASHBOARD_PASSCODE`) that sets a signed httpOnly cookie (`SESSION_SECRET`, 30 days); Vercel → Airtable with the existing token.
- **Read-only:** the app has no Microsoft credentials and no mail-writing code. The scheduled task's instructions allow only the connector's search and read tools. Microsoft does not enforce this for the connector (its grant includes write permissions); this is a documented limitation.
- **Limits:** not real-time (next scheduled run); runs only while the Claude app is open and the computer awake; passcode login has no lockout (only a short delay), so use a long passcode.
