import { describe, expect, it } from 'vitest';
import { looksSecret } from '../../src/reviews/secrets.js';

// Built here from parts, so that no scanner takes this file for a leak. None of them is real.
const x = (n: number): string => 'aB3dE5gH7jK9mN1pQ2sT4vW6yZ8'.repeat(5).slice(0, n);
const KEYS = {
  Anthropic: `sk-${'ant'}-api03-${x(40)}`, OpenAI: `sk-${'proj'}-${x(40)}`, 'older OpenAI': `sk-${x(48)}`,
  'GitHub token': `gh${'p'}_${x(36)}`, 'GitHub sign-in': `gh${'o'}_${x(36)}`, 'GitHub fine-grained': `github_${'pat'}_${x(60)}`, GitLab: `gl${'pat'}-${x(20)}`,
  AWS: `AKI${'A'}ABCDEFGHIJKLMNOP`, Google: `AIz${'a'}${x(35)}`, Slack: `xox${'b'}-123456789012-${x(24)}`, Stripe: `sk_${'live'}_${x(24)}`, npm: `npm${'_'}${x(36)}`,
  'private key': `-----BEGIN ${'RSA PRIVATE'} KEY-----`, 'web token': `ey${'J'}${x(20)}.ey${'J'}${x(30)}.${x(30)}`,
  'password in an address': 'postgres://admin:hunter2secret@db.example.com/shop',
  'password in quotes': 'password = "hunter2-9981"', 'key in JSON': '"api_key": "93hf82hf9s8df7"', 'secret in quotes': "CLIENT_SECRET='9f8e7d6c5b4a'",
  'key in an env file': 'PAYMENTS_API_KEY=93hf82hf9s8df7a1', 'compared password': "if (password === 'hunter2-9981')",
};

describe('text that looks like it holds a password or key', () => {
  it.each(Object.entries(KEYS))('%s', (_name, key) => {
    expect(looksSecret(key)).toBe(true);
    expect(looksSecret(`The file has \`${key}\` in it.\n\nRemove it.`)).toBe(true);
  });
  it.each([
    'Looks good. `password = getPassword()` is read from the keychain.', 'Rename `token` to `accessToken`.', 'password: string;', "if (password === '') return;", 'const secret = process.env.SECRET;',
    'The `api_key = "<your key>"` line in the README is fine.', 'password = "********"', "token: 'example-token'", 'sk-learn is a library', 'See https://github.com/acme/shop/pull/7#issuecomment-1.',
    'git@github.com:acme/shop.git', 'Version aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa is fine.', 'It asks for a password: that is a surprise here.', "password = 'changeme'", '',
    'const TOKEN = generateToken12345();', 'API_KEY = settings2.production.key', 'API_KEY=${{ secrets.API_KEY_2 }}', "password: 'errors.password.min8'", 'The class sk-loading-spinner-container-wide is unused.',
    'postgres://postgres:password@localhost:5432/shop', 'postgres://user:${DB_PASSWORD}@db/shop',
  ])('not %j', (text) => expect(looksSecret(text)).toBe(false));
  it('is quick, whatever the text is', () => {
    const before = performance.now();
    for (const part of ['a', 'KEY', 'eyJ-', 'sk-', 'password', 'x://', 'token = "', 'A_', '-----BEGIN ']) looksSecret(part.repeat(Math.ceil(65_536 / part.length)));
    expect(performance.now() - before).toBeLessThan(2_000);
  });
});
