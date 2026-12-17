const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadAfrihelp, root } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/chat.js',
  'extension/lib/prompt.js'
].map(function (file) { return path.join(root, file); }));

const fixtureDir = path.join(root, 'tests', 'fixtures');

function fixture(name) {
  return JSON.parse(fs.readFileSync(path.join(fixtureDir, name), 'utf8'));
}

test('every fixture gets the expected stage and prompt rules', function () {
  const files = fs.readdirSync(fixtureDir).filter(function (name) { return name.endsWith('.json'); });
  assert.ok(files.length >= 13);
  files.forEach(function (name) {
    const item = fixture(name);
    const built = Afrihelp.buildPrompt(item);
    assert.equal(built.stage, item.expectedStage, name);
    assert.equal(built.system, Afrihelp.SYSTEM_PROMPT, name);
    (item.expectInPrompt || []).forEach(function (text) {
      assert.equal(built.user.includes(text), true, name + ' missing: ' + text);
    });
    (item.expectNotInPrompt || []).forEach(function (text) {
      assert.equal(built.user.includes(text), false, name + ' unexpectedly has: ' + text);
    });
    if (item.expectThirdParty != null) assert.equal(built.thirdParty, item.expectThirdParty, name);
    if (item.expectCancel != null) assert.equal(built.cancel, item.expectCancel, name);
  });
});

test('the system prompt does not change between stages', function () {
  const greeting = Afrihelp.buildPrompt({ messages: [{ from: 'client', text: 'Hi' }] });
  const solving = Afrihelp.buildPrompt({
    verified: true,
    messages: [{ from: 'client', text: 'The fibre light is red' }]
  });
  assert.equal(greeting.system, solving.system);
  assert.equal(greeting.stage, 'greeting');
  assert.equal(solving.stage, 'solving');
  assert.equal(greeting.user.includes('Ask for their ID number.'), false);
});

test('a verified chat with no problem stays on verified', function () {
  const built = Afrihelp.buildPrompt({
    verified: true,
    messages: [{ from: 'client', text: 'Hi' }]
  });
  assert.equal(built.stage, 'verified');
  assert.equal(built.user.includes('Do not ask for an ID number'), true);
});

test('repeated ok messages are both kept', function () {
  const built = Afrihelp.buildPrompt(fixture('repeated-ok.json'));
  const lines = built.user.split('\n').filter(function (line) { return line === 'Client: ok'; });
  assert.equal(lines.length, 2);
});

test('the same WhatsApp id is not stored twice', function () {
  const kept = Afrihelp.dedupeMessages([
    { id: '1', from: 'client', text: 'ok' },
    { id: '2', from: 'client', text: 'ok' },
    { id: '1', from: 'client', text: 'ok' }
  ]);
  assert.equal(kept.length, 2);
});

test('an early problem stays with the latest messages', function () {
  const messages = [{ id: 'p', from: 'client', text: 'The fibre line is down at the house' }];
  for (var i = 0; i < 14; i++) messages.push({ id: 'a' + i, from: 'client', text: 'ok' });
  const selected = Afrihelp.selectMessages(messages.map(Afrihelp.annotateMessage));
  assert.equal(selected[0].text, 'The fibre line is down at the house');
  assert.equal(selected.length, 13);
  assert.equal(selected.filter(function (message) { return message.text === 'ok'; }).length, 12);
});

test('agent keep-alive dots are left out of the prompt', function () {
  const built = Afrihelp.buildPrompt(fixture('still-here.json'));
  assert.equal(built.user.split('\n').some(function (line) { return line.trim() === 'Agent: .'; }), false);
  assert.equal(built.user.includes("I'm still here"), true);
});

test('an id-received draft that asks again is replaced', function () {
  assert.equal(
    Afrihelp.finalDraft('id-received', 'Sorry the fibre is down. Please may I have your ID number?'),
    "Thank you. I'm confirming the account now."
  );
  var kept = "Thank you for providing your ID number. I'm confirming your account details.";
  assert.equal(Afrihelp.finalDraft('id-received', kept), kept);
  var waiting = "Thank you. May I have a moment while I'm confirming the account.";
  assert.equal(Afrihelp.finalDraft('id-received', waiting), waiting);
  assert.equal(Afrihelp.finalDraft('opening', 'Please may I have your ID number?'), 'Please may I have your ID number?');
});

test('chat lines in the prompt have no timestamps', function () {
  const built = Afrihelp.buildPrompt(fixture('fibre-relocation.json'));
  assert.equal(built.user.includes('[12:04'), false);
  assert.equal(built.user.includes('Client: I am moving house and need my fibre relocated'), true);
});

test('a solving prompt keeps one source and CRM only when Mojo is linked', function () {
  const unlinked = Afrihelp.buildPrompt({
    messages: [{ from: 'client', text: 'The fibre is down' }],
    verified: true,
    status: 's'.repeat(400),
    crm: 'x'.repeat(900),
    mojoLinked: false,
    sources: [
      { kind: 'help', title: 'Best', excerpt: 'a'.repeat(800), score: 9 }
    ]
  });
  assert.equal(unlinked.user.includes('Account (from Mojo):'), false);
  assert.equal(unlinked.user.includes('x'.repeat(50)), false);

  const built = Afrihelp.buildPrompt({
    messages: [{ from: 'client', text: 'The fibre is down' }],
    verified: true,
    status: 's'.repeat(400),
    crm: 'x'.repeat(900),
    mojoLinked: true,
    sources: [
      { kind: 'help', title: 'Low', excerpt: 'low', score: 1 },
      { kind: 'help', title: 'Best', excerpt: 'a'.repeat(800), score: 9 },
      { kind: 'help', title: 'Mid', excerpt: 'should not appear', score: 3 }
    ]
  });
  assert.equal(built.stage, 'solving');
  assert.equal(built.system, Afrihelp.SYSTEM_PROMPT);
  assert.equal(built.user.includes('Reference steps:'), true);
  assert.equal(built.user.includes('Best'), true);
  assert.equal(built.user.includes('Low'), false);
  assert.equal(built.user.includes('Mid'), false);
  assert.equal(built.user.includes('Help Centre'), false);
  assert.equal(built.user.includes('Account (from Mojo):'), true);
  assert.equal(built.user.includes('a'.repeat(700)), true);
  assert.equal(built.user.includes('a'.repeat(701)), false);
  assert.equal(built.user.includes('s'.repeat(301)), false);
  assert.equal(built.user.includes('Give the appropriate next step'), false);
});

test('a join template does not count as the agent asking for an ID', function () {
  const built = Afrihelp.buildPrompt(fixture('fibre-relocation.json'));
  assert.equal(built.askedForId, false);
  assert.equal(built.user.includes('Ask for their ID number.'), true);
  assert.equal(built.user.includes('pleasure to help you out today'), false);
});

test('the WhatsApp end-to-end encryption banner is a system message', function () {
  const banner = 'Messages and calls are end-to-end encrypted. Only people in this chat can read, listen to, or share them.';
  assert.equal(Afrihelp.isSystemText(banner), true);
  const annotated = Afrihelp.annotateMessage({ from: 'client', text: banner });
  assert.equal(annotated.system, true);
  assert.equal(annotated.from, 'system');
  const built = Afrihelp.buildPrompt({
    verified: true,
    messages: [
      { from: 'client', text: banner },
      { from: 'client', text: 'There is no internet on the new router' }
    ]
  });
  assert.equal(built.user.includes(banner), false);
  assert.equal(built.user.includes('There is no internet on the new router'), true);
});

test('trainer notes are excluded from selected sources', function () {
  const chosen = Afrihelp.selectSources([
    { kind: 'trainer', title: 'Hosting: password', score: 99, excerpt: 'trainer' },
    { kind: 'help', title: 'How to log into a router', score: 5, excerpt: 'help' },
    { kind: 'help', title: 'PPPoE username and password', score: 4, excerpt: 'help2' }
  ], 'verified');
  assert.equal(chosen.length, 2);
  assert.equal(chosen[0].kind, 'help');
  assert.equal(chosen[1].kind, 'help');
  assert.equal(chosen.some(function (source) { return source.kind === 'trainer'; }), false);
});

test('finalDraft strips Help Centre avoidance language and help.afrihost.com URLs', function () {
  const filtered = Afrihelp.finalDraft('solving', 'Please refer to our Help Centre article on this. Open ClientZone at https://clientzone.afrihost.com/en/login next. See https://help.afrihost.com/entry/foo for more.');
  assert.doesNotMatch(filtered, /Help Centre/i);
  assert.doesNotMatch(filtered, /help\.afrihost\.com/i);
  assert.match(filtered, /clientzone\.afrihost\.com\/en\/login/i);
  const meta = {};
  const empty = Afrihelp.finalDraft('solving', 'Please refer to our Help Centre article on this.', meta);
  assert.equal(empty, Afrihelp.FILTER_FALLBACK);
  assert.equal(meta.filterFallback, true);
});
