import { describe, it, expect } from 'vitest';
import { isAllowedEmail } from '@/lib/env';

describe('isAllowedEmail', () => {
  it('accepts the allowed address ignoring case', () => {
    expect(isAllowedEmail('Me@X.com', 'me@x.com')).toBe(true);
  });
  it('refuses a different address', () => {
    expect(isAllowedEmail('other@x.com', 'me@x.com')).toBe(false);
  });
  it('refuses a missing address', () => {
    expect(isAllowedEmail(null, 'me@x.com')).toBe(false);
  });
  it('refuses everyone when no allowlist is configured', () => {
    expect(isAllowedEmail('me@x.com', undefined)).toBe(false);
  });
});
