# Email Suggestion Dashboard

A single-user dashboard that shows your incoming Outlook emails with an AI summary, a priority and a suggested reply for each. **It never sends, replies to, forwards or deletes email.**

## How it works

```
Outlook  ──(Claude's Microsoft 365 connector, read-only tools)──►  scheduled Claude task (your computer)
                                                                        │  writes summary / priority / suggested reply
                                                                        ▼
                                              POST /api/ingest  (bearer INGEST_TOKEN)  ──►  Vercel app  ──►  Airtable
                                                                                                   ▲
                                                          Dashboard (passcode login) reads Airtable ┘
```

- **No Microsoft app registration, secret or Anthropic API key** is used by the Vercel app. Outlook is read by Claude through the Microsoft 365 connector you connected in Claude.
- The scheduled task runs **only while the Claude desktop app is open and the computer is awake**. New emails appear after the next run (about every 15 minutes), not instantly.
- Airtable stores, per email: subject, sender, received time, a short preview (max 1,000 characters, not the full email), an Outlook link, the AI summary, priority, reply-needed flag, suggested reply, key points, risks, and your "handled" mark.

> **Limits you should know about**
> - **Read-only is a rule, not a Microsoft-enforced limit.** Claude's Microsoft 365 connector has permissions that include writing mail. The task instructions allow only its search and read tools, and this app contains no mail-writing code, but Microsoft itself does not stop the connector from sending if it were told to.
> - **Confidentiality:** email previews and AI text about client emails are stored in Airtable and processed by Claude. Confirm both are approved under Value Global policy before using client email.
> - The passcode login has no lockout (only a short delay after a wrong try). Use a long passcode (16+ characters).

## Setup

### 1. Airtable
1. Create a **new, dedicated base** with a table named `Suggestions` (or choose another name and set `AIRTABLE_TABLE`).
2. Create exactly these fields (names are case-sensitive):

| Field | Type |
|---|---|
| `Message ID` | Single line text (primary field) |
| `Subject` | Single line text |
| `From name` | Single line text |
| `From address` | Single line text |
| `Received at` | Date, **include a time field, UTC** (plain text also works) |
| `Preview` | Long text |
| `Is read` | Checkbox |
| `Outlook link` | URL (or single line text) |
| `Summary` | Long text |
| `Priority` | Single select with options `High`, `Medium`, `Low` |
| `Reply needed` | Checkbox |
| `Suggested reply` | Long text |
| `Key points` | Long text |
| `Risks` | Long text |
| `Handled` | Checkbox |
| `Generated at` | Single line text |

3. Create a **personal access token** (airtable.com/create/tokens) with only `data.records:read` and `data.records:write`, limited to this one base. The base ID starts with `app` (shown in the base URL).

### 2. Environment variables (Vercel → Project → Settings → Environment Variables → Production)

| Name | Value |
|---|---|
| `DASHBOARD_PASSCODE` | the passcode you will type to open the dashboard (16+ characters) |
| `SESSION_SECRET` | a long random string (32+ characters) used to sign the login cookie |
| `INGEST_TOKEN` | a long random string; the scheduled task sends it with every upload |
| `AIRTABLE_TOKEN` | the Airtable token |
| `AIRTABLE_BASE_ID` | the base ID (`app…`) |
| `AIRTABLE_TABLE` | optional, defaults to `Suggestions` |

Generate random strings with: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. Enter secrets in Vercel yourself; do not share them in chat or commit them.

Then **redeploy** (variables apply to new deployments only).

### 3. The scheduled Claude task
1. Save the `INGEST_TOKEN` value as a single line in a file on your computer, for example `C:\Users\<you>\.claude\email-suggestion-ingest-token.txt` (outside this repository).
2. Create a scheduled task in Claude using the prompt in [docs/scheduled-task-prompt.md](docs/scheduled-task-prompt.md), set to run every 15 minutes.
3. Click **Run now** once and approve the tools it asks for, so later runs are unattended.

### 4. Run locally
```
npm install
npm run dev     # http://localhost:3000
npm test
```

## Deployment
GitHub `main` → Vercel (framework: Next.js). Every push to `main` redeploys.
