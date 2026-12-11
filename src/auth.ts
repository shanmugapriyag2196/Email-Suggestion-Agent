import NextAuth from 'next-auth';
import MicrosoftEntraID from 'next-auth/providers/microsoft-entra-id';
import { getToken } from 'next-auth/jwt';
import { headers } from 'next/headers';
import { SCOPES, authorizeSignIn, needsRefresh, refreshAccessToken, type AppToken } from '@/lib/auth-helpers';

declare module 'next-auth' {
  interface Session {
    error?: 'RefreshFailed';
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [MicrosoftEntraID({ authorization: { params: { scope: SCOPES } } })],
  session: { strategy: 'jwt' },
  callbacks: {
    signIn({ user, profile }) {
      const p = profile as { email?: string; preferred_username?: string } | undefined;
      return [user?.email, p?.email, p?.preferred_username].some((e) => authorizeSignIn(e));
    },
    async jwt({ token, account }) {
      if (account) {
        return {
          ...token,
          accessToken: account.access_token,
          refreshToken: account.refresh_token,
          expiresAt: account.expires_at,
        };
      }
      return needsRefresh(token as AppToken) ? await refreshAccessToken(token as AppToken) : token;
    },
    session({ session, token }) {
      // The access token is deliberately NOT exposed to the browser.
      session.error = (token as AppToken).error;
      return session;
    },
  },
});

export type AccessTokenResult =
  | { token: string }
  | { error: 'unauthenticated' | 'session_expired' };

/** Server-only: returns a valid Microsoft access token for the signed-in owner. */
export async function getAccessToken(): Promise<AccessTokenResult> {
  const secure = (process.env.AUTH_URL ?? '').startsWith('https') || process.env.NODE_ENV === 'production';
  const salt = secure ? '__Secure-authjs.session-token' : 'authjs.session-token';
  const decoded = (await getToken({
    req: { headers: await headers() } as never,
    secret: process.env.AUTH_SECRET!,
    secureCookie: secure,
    salt,
  })) as AppToken | null;
  if (!decoded) return { error: 'unauthenticated' };
  const fresh = needsRefresh(decoded) ? await refreshAccessToken(decoded) : decoded;
  if (fresh.error || !fresh.accessToken) return { error: 'session_expired' };
  return { token: fresh.accessToken };
}
