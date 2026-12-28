import { canSealSecrets, openSecret, sealSecret } from './secret-box';

const env = { WEBHOOK_SECRET_KEY: 'a'.repeat(32) };

describe('webhook secrets at rest', () => {
  it('stores no readable secret and reads it back', () => {
    const stored = sealSecret('whsec_abc', env);
    expect(stored).not.toContain('whsec_abc');
    expect(sealSecret('whsec_abc', env)).not.toBe(stored);
    expect(openSecret(stored, env)).toBe('whsec_abc');
  });

  it('refuses a missing, short or different key', () => {
    const stored = sealSecret('whsec_abc', env);
    expect(canSealSecrets({})).toBe(false);
    expect(canSealSecrets({ WEBHOOK_SECRET_KEY: 'short' })).toBe(false);
    expect(() => sealSecret('x', {})).toThrow();
    expect(() => openSecret(stored, {})).toThrow();
    expect(() =>
      openSecret(stored, { WEBHOOK_SECRET_KEY: 'b'.repeat(32) }),
    ).toThrow();
  });

  it('still reads a secret stored before encryption', () => {
    expect(openSecret('whsec_old', {})).toBe('whsec_old');
  });
});
