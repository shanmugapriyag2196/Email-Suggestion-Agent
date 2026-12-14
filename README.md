# Email Suggestion Dashboard

A single-user dashboard that shows new Outlook emails and a suggested answer for each. It only **reads** your mailbox (Microsoft permission `Mail.Read`) and never sends, replies to, or changes any email.

How it works: you sign in with Microsoft; the dashboard checks your inbox every 60 seconds while it is open; for each email Claude produces a summary, priority, whether a reply is needed, a suggested reply, key points and risks. Suggestions and your "handled" marks are saved in Airtable, so they sync across devices and each email is only analysed once. Airtable never receives the subject, sender or body.

> **Confidentiality:** email text (sender, subject, body up to 8,000 characters) is sent to the Claude API to produce suggestions, and the resulting suggestions (which can mention client details) are stored in Airtable. Confirm both are approved under Value Global policy before using this with client email.

## Setup

### 1. Register the app in Microsoft Entra
1. Open https://entra.microsoft.com → **App registrations** → **New registration**.
2. Name: `Email Suggestion Dashboard`. Supported account types: **this organizational directory only**.
3. Redirect URI (type **Web**): `https://<your-vercel-domain>/api/auth/callback/microsoft-entra-id`. Add a second one for local use: `http://localhost:3000/api/auth/callback/microsoft-entra-id`.
4. **API permissions** → Add → Microsoft Graph → *Delegated*: `Mail.Read`, `User.Read`, `offline_access`, `openid`, `profile`, `email`. If your tenant requires it, ask your IT admin for **admin consent**. Do not add any other permission.
5. **Certificates & secrets** → New client secret → copy the **Value** immediately.
6. From **Overview** copy the **Application (client) ID** and **Directory (tenant) ID**.

### 2. Create the Airtable base
1. In Airtable create a **new, dedicated base** and a table named `Suggestions` (or choose another name and set `AIRTABLE_TABLE`).
2. Create exactly these fields (names are case-sensitive):

| Field | Type |
|---|---|
| `Message ID` | Single line text (primary field) |
| `Summary` | Long text |
| `Priority` | Single select with options `High`, `Medium`, `Low` |
| `Reply needed` | Checkbox |
| `Suggested reply` | Long text |
| `Key points` | Long text |
| `Risks` | Long text |
| `Handled` | Checkbox |
| `Generated at` | Single line text |

3. Create a **personal access token** (airtable.com/create/tokens) with only the scopes `data.records:read` and `data.records:write`, with access to this one base only.
4. The base ID is in the base URL (starts with `app`).

If Airtable is not configured or is down, the dashboard still works and shows a "not saved" notice.

### 3. Environment variables
Copy `.env.example` to `.env.local` for local use; set the same names in Vercel (Project → Settings → Environment Variables).

| Name | Value |
|---|---|
| `AUTH_SECRET` | random string, e.g. `npx auth secret` |
| `AUTH_MICROSOFT_ENTRA_ID_ID` | Application (client) ID |
| `AUTH_MICROSOFT_ENTRA_ID_SECRET` | client secret value |
| `AUTH_MICROSOFT_ENTRA_ID_ISSUER` | `https://login.microsoftonline.com/<tenant-id>/v2.0` |
| `ALLOWED_EMAIL` | the Microsoft sign-in address allowed to use the dashboard (anyone else is refused) |
| `ALLOWED_OID` | recommended: your Entra object id (Entra → Users → your profile → Object ID). When set, sign-in also requires this id, which is stronger than matching an email address |
| `ANTHROPIC_API_KEY` | your Claude API key |
| `AIRTABLE_TOKEN` | the Airtable personal access token |
| `AIRTABLE_BASE_ID` | the base ID (`app…`) |
| `AIRTABLE_TABLE` | optional, defaults to `Suggestions` |
| `AUTH_URL` | production only: `https://<your-vercel-domain>` |

### 4. Run locally
```
npm install
npm run dev     # http://localhost:3000
npm test        # unit and component tests
```

### 5. Deploy
Push to GitHub and import the repository in Vercel (framework: Next.js). Add the environment variables above, deploy, then make sure the production redirect URI from step 1.3 matches the deployed domain.

## Limits
- New mail appears within about a minute **while the dashboard is open**. There is no background job.
- Suggestions are drafts to review. Nothing is sent from this tool.
- Marking an email handled on one device shows on another at the next 60-second refresh.
