export type Access = 'allow' | 'unauthorized' | 'redirect';

export function accessDecision(isSignedIn: boolean, pathname: string): Access {
  if (pathname.startsWith('/api/auth')) return 'allow';
  if (isSignedIn) return 'allow';
  return pathname.startsWith('/api/') ? 'unauthorized' : 'redirect';
}
