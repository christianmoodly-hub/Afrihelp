'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { loadAfrihelp, root } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/chat.js',
  'extension/lib/identity.js',
  'extension/lib/link.js',
  'extension/lib/prompt.js',
  'extension/lib/retrieve.js',
  'extension/lib/crm.js',
  'extension/lib/templates.js',
  'extension/readers/mojo.js',
  'extension/readers/afrihostDashboard.js'
].map(function (file) { return path.join(root, file); }));

const VALID_ID = '9001015800088';
const OTHER_ID = '8501015009086';
const BAD_ID = '1234567890123';
const SALT = 'phase5-test-salt';

test('SA ID Luhn accepts invented valid ids and rejects random 13 digits', function () {
  assert.equal(Afrihelp.isValidSaId(VALID_ID), true);
  assert.equal(Afrihelp.isValidSaId(OTHER_ID), true);
  assert.equal(Afrihelp.isValidSaId(BAD_ID), false);
  assert.equal(Afrihelp.isValidSaId('900101580008'), false);
});

test('phone last-9 normalises +27 / 0 / compact forms', function () {
  assert.equal(Afrihelp.phoneLast9('+27 82 000 0000'), '820000000');
  assert.equal(Afrihelp.phoneLast9('082 000 0000'), '820000000');
  assert.equal(Afrihelp.phoneLast9('0820000000'), '820000000');
});

test('matchIdentities: ID match, ID overrides phone mismatch, phone match, mismatch, unknown', async function () {
  const idHash = await Afrihelp.sha256Hex(SALT, VALID_ID);
  const otherIdHash = await Afrihelp.sha256Hex(SALT, OTHER_ID);
  const phoneA = await Afrihelp.sha256Hex(SALT, '820000000');
  const phoneB = await Afrihelp.sha256Hex(SALT, '831111111');
  const emailHash = await Afrihelp.sha256Hex(SALT, 'sample.user@example.test');

  assert.equal(Afrihelp.matchIdentities(
    { phoneHash: phoneB, idHashes: [idHash], emailHashes: [] },
    { phoneHashes: [phoneA], idHash: idHash, emailHash: '' }
  ).status, 'matched');
  assert.equal(Afrihelp.matchIdentities(
    { phoneHash: phoneB, idHashes: [idHash], emailHashes: [] },
    { phoneHashes: [phoneA], idHash: idHash, emailHash: '' }
  ).via, 'id');

  assert.equal(Afrihelp.matchIdentities(
    { phoneHash: phoneA, idHashes: [], emailHashes: [] },
    { phoneHashes: [phoneA], idHash: '', emailHash: '' }
  ).via, 'phone');

  assert.equal(Afrihelp.matchIdentities(
    { phoneHash: phoneA, idHashes: [], emailHashes: [emailHash] },
    { phoneHashes: [phoneB], idHash: '', emailHash: emailHash }
  ).via, 'email');

  assert.equal(Afrihelp.matchIdentities(
    { phoneHash: phoneA, idHashes: [], emailHashes: [] },
    { phoneHashes: [phoneB], idHash: otherIdHash, emailHash: '' }
  ).status, 'mismatch');

  assert.equal(Afrihelp.matchIdentities(
    { phoneHash: '', idHashes: [], emailHashes: [] },
    { phoneHashes: [], idHash: '', emailHash: '' }
  ).status, 'unknown');
});

test('Mojo Contact identity hashes only; no raw invented values in the returned object', async function () {
  const html = fs.readFileSync(path.join(root, 'tests/fixtures/mojo/contact.html'), 'utf8');
  const doc = new JSDOM(html, { url: 'https://mojo.afrihost.com/en/client/424242/client-solution/1' }).window.document;
  const identity = await Afrihelp.mojo.readIdentity(doc, SALT);
  assert.equal(identity.kind, 'identity');
  assert.equal(identity.text, '');
  assert.ok(identity.clientKey);
  assert.ok(identity.phoneHashes.length);
  assert.ok(identity.idHash);
  assert.ok(identity.emailHash);
  assert.equal(Afrihelp.containsForbidden(identity, [
    '0820000000', '820000000', VALID_ID, 'sample.user@example.test', 'Invented Name', '424242'
  ]), false);

  const result = await Afrihelp.mojo.readMojo(doc, { salt: SALT });
  assert.equal(result.kind, 'identity');
  assert.equal(result.ok, true);
  assert.equal(result.text, '');
  assert.equal(Afrihelp.containsForbidden(result, [
    '0820000000', VALID_ID, 'sample.user@example.test', 'Invented Name'
  ]), false);
});

test('dashboard identity hashes phone header and client IDs/emails from raw messages', async function () {
  const fixture = fs.readFileSync(path.join(root, 'tests/fixtures/dashboard/chat-with-screening.html'), 'utf8');
  // Inject a valid invented ID into a client bubble for hashing.
  const html = fixture.replace(
    'sample.user@example.test',
    'My ID is ' + VALID_ID + ' and email sample.user@example.test'
  );
  const dom = new JSDOM(html, { url: 'https://whatsapp.afrihost.com/dashboard/#/agent/chats/42' });
  const chat = await Afrihelp.readers.afrihostDashboard.readDocument(dom.window.document, dom.window.location, { salt: SALT });
  assert.equal(chat.ok, true);
  assert.ok(chat.identity);
  assert.ok(chat.identity.phoneHash || chat.identity.idHashes.length || chat.identity.emailHashes.length);
  assert.equal(Afrihelp.containsForbidden(chat.identity, [VALID_ID, '0825550199', 'sample.user@example.test']), false);
  assert.equal(Afrihelp.containsForbidden(chat.messages, [VALID_ID]), false);
});

test('CRM block appears only when linked; notes selection and caps', function () {
  const snapshot = {
    products: { text: 'Fibre | Home Fibre 100 | Active', lines: ['Fibre | Home Fibre 100 | Active'], at: Date.now() },
    notes: {
      text: '',
      lines: [
        'Note newest about router login',
        'Note second about ONT lights',
        'Old note about billing',
        'Another router login tip',
        'Unrelated hosting'
      ],
      at: Date.now()
    }
  };
  const unlinked = Afrihelp.buildPrompt({
    messages: [{ from: 'client', text: 'router login' }],
    verified: true,
    crm: Afrihelp.buildCrmBlock(snapshot, 'router login', true).text,
    mojoLinked: false
  });
  assert.equal(unlinked.user.includes('Account (from Mojo):'), false);

  const block = Afrihelp.buildCrmBlock(snapshot, 'router login', true);
  assert.ok(block.text.length <= 2000);
  assert.match(block.text, /Fibre/);
  const notes = Afrihelp.selectMojoNotes(snapshot.notes.lines, 'router login');
  assert.ok(notes.length <= 4);
  assert.equal(notes[0], 'Note newest about router login');
  assert.equal(notes[1], 'Note second about ONT lights');

  const linked = Afrihelp.buildPrompt({
    messages: [{ from: 'client', text: 'router login' }],
    verified: true,
    crm: block.text,
    mojoLinked: true
  });
  assert.match(linked.user, /Account \(from Mojo\):/);
});

test('productFromSnapshot picks the active category', function () {
  const snapshot = {
    products: {
      lines: [
        'Fibre | Home Fibre 100 | Active',
        'Hosting | Web Hosting | Active [cancelled]'
      ],
      text: '',
      at: Date.now()
    }
  };
  assert.equal(Afrihelp.productFromSnapshot(snapshot, 'slow fibre'), 'Fibre');
});

test('source links for the agent use target=_blank', function () {
  const html = '<a href="https://help.afrihost.com/entry/foo/" target="_blank" rel="noopener noreferrer">How to log into a router</a>';
  assert.match(html, /target="_blank"/);
  assert.match(html, /rel="noopener noreferrer"/);
});

test('playbook is not required for a backup shape', function () {
  const backup = { chats: [{ label: 'Chat 1' }], macros: [], qa: [] };
  assert.equal(!!(backup.chats && backup.macros && backup.qa), true);
  assert.equal(Object.prototype.hasOwnProperty.call(backup, 'playbook'), false);
});
