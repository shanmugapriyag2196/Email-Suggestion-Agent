# Email Suggestion Dashboard

A single-user dashboard that shows new Outlook emails and a suggested answer for each. It only **reads** your mailbox (Microsoft permission `Mail.Read`) and never sends, replies to, or changes any email.

How it works: you sign in with Microsoft; the dashboard checks your inbox every 60 seconds while it is open; for each email Claude produces a summary, priority, whether a reply is needed, a suggested reply, key points and risks. Suggestions are cached in your browser only. There is no database.

> **Confidentiality:** email text (sender, subject, body up to 8,000 characters) is sent to the Claude API to produce suggestions. Confirm this is approved under Value Global policy before using it with client email.

## Setup

### 1. Register the app in Microsoft Entra
1. Open https://entra.microsoft.com → **App registrations** → **New registration**.
2. Name: `Email Suggestion Dashboard`. Supported account types: **this organizational directory only**.
3. Redirect URI (type **Web**): `https://<your-vercel-domain>/api/auth/callback/microsoft-entra-id`. Add a second one for local use: `http://localhost:3000/api/auth/callback/microsoft-entra-id`.
4. **API permissions** → Add → Microsoft Graph → *Delegated*: `Mail.Read`, `User.Read`, `offline_access`, `openid`, `profile`, `email`. If your tenant requires it, ask your IT admin for **admin consent**. Do not add any other permission.
5. **Certificates & secrets** → New client secret → copy the **Value** immediately.
6. From **Overview** copy the **Application (client) ID** and **Directory (tenant) ID**.

### 2. Environment variables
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
| `AUTH_URL` | production only: `https://<your-vercel-domain>` |

### 3. Run locally
```
npm install
npm run dev     # http://localhost:3000
npm test        # unit and component tests
```

### 4. Deploy
Push to GitHub and import the repository in Vercel (framework: Next.js). Add the environment variables above, deploy, then make sure the production redirect URI from step 1.3 matches the deployed domain.

## Limits
- New mail appears within about a minute **while the dashboard is open**. There is no background job.
- Suggestions are drafts to review. Nothing is sent from this tool.
- Suggestions are cached per browser (localStorage); clearing browser data clears them.
