import { isAllowedEmail } from './env';

/** Read-only Microsoft permissions. No write or send scope may ever be added here. */
export const SCOPES = 'openid profile email offline_access User.Read Mail.Read';

export type AppToken = {
  accessToken?: string;
  refreshToken?: string;
  /** Unix seconds */
  expiresAt?: number;
  error?: 'RefreshFailed';
  [key: string]: unknown;
};

/**
 * Owner check. If ALLOWED_OID (the Entra object id) is configured it must also match,
 * because email-like claims can be edited or unverified.
 */
export function authorizeSignIn(email?: string | null, oid?: string | null): boolean {
  if (!isAllowedEmail(email)) return false;
  const requiredOid = process.env.ALLOWED_OID;
  return !requiredOid || oid === requiredOid;
}

const SECURE_COOKIE = '__Secure-authjs.session-token';
const PLAIN_COOKIE = 'authjs.session-token';

/** Auth.js uses the secure cookie name only over https; pick whichever the browser sent. */
export function sessionCookieName(cookieHeader: string | null | undefined): string {
  return (cookieHeader ?? '').includes(SECURE_COOKIE) ? SECURE_COOKIE : PLAIN_COOKIE;
}

export function tokenEndpoint(issuer = process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER ?? ''): string {
  return issuer.replace(/\/v2\.0\/?$/, '') + '/oauth2/v2.0/token';
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

export async function refreshAccessToken<T extends AppToken>(
  token: T,
  fetchImpl: typeof fetch = fetch,
  now: () => number = nowSeconds,
): Promise<T> {
  try {
    const res = await fetchImpl(tokenEndpoint(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.AUTH_MICROSOFT_ENTRA_ID_ID ?? '',
        client_secret: process.env.AUTH_MICROSOFT_ENTRA_ID_SECRET ?? '',
        grant_type: 'refresh_token',
        refresh_token: token.refreshToken ?? '',
        scope: SCOPES,
      }),
    });
    if (!res.ok) return { ...token, error: 'RefreshFailed' };
    const data = (await res.json()) as { access_token: string; expires_in: number; refresh_token?: string };
    return {
      ...token,
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? token.refreshToken,
      expiresAt: now() + data.expires_in,
      error: undefined,
    };
  } catch {
    return { ...token, error: 'RefreshFailed' };
  }
}

/** True when the access token is missing or within 60 seconds of expiring. */
export function needsRefresh(token: AppToken, now: () => number = nowSeconds): boolean {
  return !token.accessToken || !token.expiresAt || token.expiresAt - 60 <= now();
}
