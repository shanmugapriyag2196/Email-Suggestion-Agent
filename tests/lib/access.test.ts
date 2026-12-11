import { describe, it, expect } from 'vitest';
import { accessDecision } from '@/lib/access';

describe('accessDecision', () => {
  it('allows signed-in users everywhere', () => {
    expect(accessDecision(true, '/')).toBe('allow');
    expect(accessDecision(true, '/api/emails')).toBe('allow');
  });
  it('returns 401 for signed-out API calls', () => {
    expect(accessDecision(false, '/api/emails')).toBe('unauthorized');
    expect(accessDecision(false, '/api/suggest')).toBe('unauthorized');
  });
  it('redirects signed-out page visits to sign-in', () => {
    expect(accessDecision(false, '/')).toBe('redirect');
  });
  it('never blocks the Auth.js sign-in routes themselves', () => {
    expect(accessDecision(false, '/api/auth/signin')).toBe('allow');
    expect(accessDecision(false, '/api/auth/callback/microsoft-entra-id')).toBe('allow');
  });
});
