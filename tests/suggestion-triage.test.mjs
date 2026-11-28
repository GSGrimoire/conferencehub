import test from 'node:test';
import assert from 'node:assert/strict';
import { triageSuggestion } from '../scripts/lib/suggestion-triage.mjs';

const catalogue = { series: [{ id: 's', name: 'Århus Surgery', short_name: 'AS' }], editions: [{ id: 'e', series: 's', name: 'Århus Surgery 2027', links: [{ url: 'https://society.example/event?a=1' }] }] };
const cases = [
  [{ name: 'Arhus Surgery' }, ['possible_duplicate'], ['s'], []],
  [{ name: 'Arhus Surgery 2027' }, ['possible_duplicate'], ['s'], ['e']],
  [{ url: 'https://SOCIETY.example/event?a=1#info' }, ['possible_duplicate'], ['s'], ['e']],
  [{ url: 'https://society.example/event?a=2' }, [], [], []],
  [{ url: 'https://society.example.evil.test/event' }, ['unrecognized_host'], [], []],
  [{ url: 'https://new.example/event', type: 'organizer' }, ['organizer_identity_required', 'unrecognized_host'], [], []],
  [{ url: 'https://user:pw@society.example/event' }, ['credential_address', 'missing_usable_name_or_address'], [], []],
  [{ url: 'https://@society.example/event' }, ['credential_address', 'missing_usable_name_or_address'], [], []],
  [{ url: 'http://society.example/event' }, ['insecure_address', 'missing_usable_name_or_address'], [], []],
  [{ url: 'https://127.1/event' }, ['missing_usable_name_or_address', 'nonstandard_host'], [], []],
  [{ url: 'https://[::1]/event' }, ['missing_usable_name_or_address', 'nonstandard_host'], [], []],
  [{ url: 'https://society.example:8443/event' }, ['missing_usable_name_or_address', 'nonstandard_host'], [], []],
  [{ url: 'https://exämple.test/event' }, ['internationalized_host', 'missing_usable_name_or_address'], [], []],
  [{ url: 'https:///society.example/event' }, ['invalid_address', 'missing_usable_name_or_address'], [], []],
  [{ url: 'javascript:alert(1)' }, ['invalid_address', 'missing_usable_name_or_address'], [], []],
  [{ url: 'https://society.example\\@evil.test' }, ['invalid_address', 'missing_usable_name_or_address'], [], []],
  [{ name: '\t\n', type: 'other' }, ['missing_usable_name_or_address', 'unknown_submission_type'], [], []],
  [{ name: 'x'.repeat(201), url: 'https://new.example/' }, ['invalid_name', 'unrecognized_host'], [], []],
  [{ url: 'https://new.example/' + 'x'.repeat(2048) }, ['invalid_address', 'missing_usable_name_or_address'], [], []],
];
for (const [i, [input, flags, series, editions]] of cases.entries()) {
  test(`triage case ${i + 1}`, () => {
    const out = triageSuggestion(input, catalogue);
    assert.deepEqual(out.flags, flags);
    assert.deepEqual(out.matchingSeries, series);
    assert.deepEqual(out.matchingEditions, editions);
    assert.equal(out.disposition, 'manual_review_required');
    assert.ok(out.requiredChecks.includes('curator_decision'));
    assert.equal(out.requiredChecks.includes('independent_contact_verification'), input.type === 'organizer');
  });
}
test('does not echo private submission text or mutate catalogue/input', () => {
  const input = { name: 'Private free text', note: 'private@example.test', user_id: 'private-id', url: 'https://new.example/?token=private-token', status: 'approved', type: 'organizer' };
  const before = JSON.stringify([input, catalogue]);
  const out = triageSuggestion(input, catalogue);
  assert.equal(JSON.stringify([input, catalogue]), before);
  assert.equal(out.disposition, 'manual_review_required');
  assert.ok(!JSON.stringify(out).includes('private'));
});
