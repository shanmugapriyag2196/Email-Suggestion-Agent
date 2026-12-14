export type Access = 'allow' | 'unauthorized' | 'redirect';

/** Paths that do their own authentication (login itself, and the bearer-token ingest routes). */
const OPEN = new Set(['/login', '/api/login', '/api/logout', '/api/ingest', '/api/ingest/check']);

export function accessDecision(isSignedIn: boolean, pathname: string): Access {
  if (isSignedIn || OPEN.has(pathname)) return 'allow';
  return pathname.startsWith('/api/') ? 'unauthorized' : 'redirect';
}
