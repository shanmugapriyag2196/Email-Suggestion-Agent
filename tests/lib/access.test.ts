import { describe, it, expect } from 'vitest';
import { accessDecision } from '@/lib/access';

describe('accessDecision', () => {
  it('allows signed-in users everywhere', () => {
    expect(accessDecision(true, '/')).toBe('allow');
    expect(accessDecision(true, '/api/emails')).toBe('allow');
  });
  it('returns 401 for signed-out dashboard API calls', () => {
    expect(accessDecision(false, '/api/emails')).toBe('unauthorized');
    expect(accessDecision(false, '/api/handled')).toBe('unauthorized');
  });
  it('redirects signed-out page visits to the login page', () => {
    expect(accessDecision(false, '/')).toBe('redirect');
  });
  it('leaves login and the token-protected ingest routes to their own checks', () => {
    for (const p of ['/login', '/api/login', '/api/logout', '/api/ingest', '/api/ingest/check']) {
      expect(accessDecision(false, p)).toBe('allow');
    }
  });
  it('does not open look-alike paths', () => {
    expect(accessDecision(false, '/api/ingestor')).toBe('unauthorized');
    expect(accessDecision(false, '/api/loginx')).toBe('unauthorized');
    expect(accessDecision(false, '/loginx')).toBe('redirect');
  });
});
