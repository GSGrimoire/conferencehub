// Shared link cases: scripts/sync.mjs and the migration must agree on every one of them.
// tests/sync.test.mjs checks the script, tests/db/rls.check.mjs checks the database.
export const acceptedSourceUrls = [
  'https://x.example.org/',
  'https://x.example.org',
  'https://x.example.org?q=1',
  'https://x.example.org#frag',
  'HTTPS://X.Example.ORG/Path?b=1#c',
  'https://a-b.x.example.org/sti/æøå',
  'https://x.example.org/a\u00a1b', // neighbours of the refused set stay accepted
  'https://x.example.org/a\u200bb',
  'https://x.example.org/a\u2060b',
];
export const refusedSourceUrls = [
  'https://x.example.org:443/',   // explicit standard port: the URL parser drops it
  'https://x.example.org:443',
  'HTTPS://X.EXAMPLE.ORG:443/a',
  'https://x.example.org:8443/',
  'https://x.example.org:/',      // empty port
  'http://x.example.org/',
  'https://user@x.example.org/',
  'https://user:pw@x.example.org/',
  'https://x.example.org@evil.example/',
  'https://127.0.0.1/',
  'https://0x7f.0.0.1/',
  'https://[::1]/',
  'https://localhost/',
  'https://x.example.org./',
  'https://x..example.org/',
  'https://-x.example.org/',
  'https://bücher.example/',
  'https://x.example.org\\a',     // backslash: a path separator for the URL parser
  'https://x.example.org/a b',
  'https://x.example.org/\t',
  'https://x.example.org/\u007f',
  'https:///x',
  'https:// ',
  // Unicode spaces, C1 controls and U+FEFF: one explicit set on both sides,
  // independent of the database locale (no U+0000 case: jsonb cannot hold it).
  'https://x.example.org/a\u0080b',
  'https://x.example.org/a\u0085b',
  'https://x.example.org/a\u009fb',
  'https://x.example.org/a\u00a0b',
  'https://x.example.org/a\u1680b',
  'https://x.example.org/a\u2000b',
  'https://x.example.org/a\u200ab',
  'https://x.example.org/a\u2028b',
  'https://x.example.org/a\u2029b',
  'https://x.example.org/a\u202fb',
  'https://x.example.org/a\u205fb',
  'https://x.example.org/a\u3000b',
  'https://x.example.org/a\ufeffb',
  'https://x.example.org/?q=\u00a0',
  'https://x.example.org/#\u0085',
];
