// Shared link cases: scripts/sync.mjs and the migration must agree on every one of them.
// tests/sync.test.mjs checks the script, tests/db/rls.check.mjs checks the database.
export const acceptedSourceUrls = [
  'https://x.example.org/',
  'https://x.example.org',
  'https://x.example.org?q=1',
  'https://x.example.org#frag',
  'HTTPS://X.Example.ORG/Path?b=1#c',
  'https://a-b.x.example.org/sti/æøå',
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
];
