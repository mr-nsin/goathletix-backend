import {
  generateApiKey,
  hashApiKey,
  keyPrefixForDisplay,
  KEY_PREFIX,
} from './api-keys.logic';

describe('api-keys logic', () => {
  it('generates a key that starts with the prefix and is base64url after it', () => {
    const key = generateApiKey();
    expect(key.startsWith(KEY_PREFIX)).toBe(true);
    const body = key.slice(KEY_PREFIX.length);
    expect(body).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(body.length).toBe(32);
  });

  it('two generated keys differ', () => {
    expect(generateApiKey()).not.toBe(generateApiKey());
  });

  it('hashes the same key to the same sha256 and differs across keys', () => {
    const a = generateApiKey();
    const b = generateApiKey();
    expect(hashApiKey(a)).toBe(hashApiKey(a));
    expect(hashApiKey(a)).not.toBe(hashApiKey(b));
    expect(hashApiKey(a)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('displays the first 8 characters, prefix included', () => {
    const key = `${KEY_PREFIX}abcdefghijkl`;
    expect(keyPrefixForDisplay(key)).toBe('ga_abcde');
    expect(keyPrefixForDisplay(key).length).toBe(8);
  });
});
