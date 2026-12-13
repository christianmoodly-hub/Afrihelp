const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadAfrihelp, root } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([path.join(root, 'extension/lib/redact.js')]);

test('redacts spaced, dashed, and plain SA IDs', function () {
  assert.equal(Afrihelp.redact('ID 950101 5009 087 thanks'), 'ID [id] thanks');
  assert.equal(Afrihelp.redact('ID 950101-5009-087 thanks'), 'ID [id] thanks');
  assert.equal(Afrihelp.redact('ID 9501015009087 thanks'), 'ID [id] thanks');
});

test('redacts phones, emails, logins, UIDs, ICCIDs, and cards', function () {
  const iccid = '8927' + '0'.repeat(15);
  assert.equal(Afrihelp.redact('Call 082 000 0000 or 0820000000 or +27 82 000 0000'), 'Call [phone] or [phone] or [phone]');
  assert.equal(Afrihelp.redact('Write to person@example.com'), 'Write to [email]');
  assert.equal(Afrihelp.redact('Login line1@ws.afrihost.fwa'), 'Login [login]');
  assert.equal(Afrihelp.redact('UID AH6af1b1cc0cbe9'), 'UID [uid]');
  assert.equal(Afrihelp.redact('SIM ' + iccid), 'SIM [iccid]');
  assert.equal(Afrihelp.redact('Card 4111111111111111'), 'Card [card]');
});

test('redacts other long numbers but leaves short numbers and dates', function () {
  assert.equal(Afrihelp.redact('Account 1234 5678 9012'), 'Account [number]');
  assert.equal(Afrihelp.redact('Code 12345 on 2026-12-13'), 'Code 12345 on 2026-12-13');
});

test('a phone is not treated as an ID', function () {
  assert.equal(Afrihelp.redact('082 000 0000').includes('[id]'), false);
  assert.equal(Afrihelp.redact('082 000 0000'), '[phone]');
});

test('redact is idempotent', function () {
  const once = Afrihelp.redact('950101 5009 087 and person@example.com');
  assert.equal(Afrihelp.redact(once), once);
});
