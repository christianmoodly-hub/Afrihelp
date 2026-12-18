'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadAfrihelp } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/identity.js',
  'extension/lib/link.js',
  'extension/lib/ollama.js',
  'extension/lib/assess.js'
]);

const liveLikeChat = [
  { from: 'client', text: 'Hi', time: '09:00' },
  { from: 'you', text: 'Hi, thanks for messaging Afrihost. How can I help you today?', time: '09:00' },
  { from: 'client', text: '[id]', time: '09:01' },
  { from: 'you', text: 'Thank you for providing your ID, please allow me a moment to verify your account', time: '09:01' },
  { from: 'you', text: 'Hello Alex, how may I be of assistance today?', time: '09:02' },
  { from: 'you', text: 'Are you still there?', time: '09:03' },
  { from: 'client', text: 'Yes', time: '09:04' },
  { from: 'you', text: 'Is there anything else I can help with today?', time: '09:05' }
];

test('Mojo link: no chat id → truthful error and no store entry', function () {
  const store = {};
  const result = Afrihelp.bindChatMojoLink(store, '', 'ck-1', 'agent');
  assert.equal(result.ok, false);
  assert.equal(Object.keys(store).length, 0);
  assert.match(result.message, /no chat id/i);
});

test('Mojo link: with chat id → linked by agent and mojo_profile met', function () {
  const store = {};
  const result = Afrihelp.bindChatMojoLink(store, 'chat-9', 'ck-1', 'agent');
  assert.equal(result.ok, true);
  assert.equal(store['chat-9'].via, 'agent');
  assert.equal(Afrihelp.assessMojoProfile({ mojoLink: result.link }).verdict, 'met');
  assert.match(Afrihelp.assessMojoProfile({ mojoLink: result.link }).note, /agent/i);
});

test('fallbackChatLinkId uses tab + first client time and clears to empty without both', function () {
  assert.equal(Afrihelp.fallbackChatLinkId('', []), '');
  const id = Afrihelp.fallbackChatLinkId(44, [{ from: 'client', text: 'Hi', time: '09:00' }]);
  assert.match(id, /^fb:44:09:00/);
});

test('verify rejects a greeting cited as salutation', async function () {
  const original = Afrihelp.callOllama;
  Afrihelp.callOllama = async function () {
    return { text: '{"supports":false}', timings: {} };
  };
  try {
    const item = await Afrihelp.verifyMetEvidence(
      { model: 'llama3.2' },
      { id: 'salutation', verdict: 'met', evidence: 'A2' },
      [
        { id: 'A1', text: 'Please allow me a moment to verify your account' },
        { id: 'A2', text: 'Hello Alex, how may I be of assistance today?' }
      ]
    );
    assert.equal(item.verdict, 'unsure');
    assert.equal(item.reason, 'verify-rejected');
  } finally {
    Afrihelp.callOllama = original;
  }
});

test('live-like chat: greeting not salutation, further assistance met, delay+check-in, retention na', async function () {
  const queue = [
    { text: '{"yes":false}', timings: {} },
    {
      text: JSON.stringify({
        items: [
          { id: 'empathy', verdict: 'missing', evidence: '' },
          { id: 'delay_cue', verdict: 'met', evidence: 'A2' },
          { id: 'validate_client_product', verdict: 'missing', evidence: '' }
        ]
      }),
      timings: {}
    },
    {
      text: JSON.stringify({
        items: [
          { id: 'probing', verdict: 'missing', evidence: '' },
          { id: 'solution', verdict: 'missing', evidence: '' },
          { id: 'first_contact_resolution', verdict: 'missing', evidence: '' }
        ]
      }),
      timings: {}
    },
    {
      text: JSON.stringify({
        items: [
          { id: 'further_assistance', verdict: 'met', evidence: 'A5' },
          { id: 'salutation', verdict: 'met', evidence: 'A3' }
        ]
      }),
      timings: {}
    },
    { text: '{"supports":true}', timings: {} }, // delay_cue
    { text: '{"supports":true}', timings: {} }, // further_assistance
    { text: '{"supports":false}', timings: {} } // salutation greeting rejected
  ];
  const original = Afrihelp.callOllama;
  Afrihelp.callOllama = async function () {
    const next = queue.shift();
    if (!next) throw new Error('unexpected call');
    return next;
  };
  try {
    const result = await Afrihelp.assessChat({
      messages: liveLikeChat,
      model: 'llama3.2',
      accountVerified: true
    });
    const byId = {};
    result.items.forEach(function (item) { byId[item.id] = item; });
    assert.equal(byId.salutation.verdict, 'unsure');
    assert.equal(byId.further_assistance.verdict, 'met');
    assert.equal(byId.delay_cue.verdict, 'met');
    assert.equal(byId.periodic_check_in.verdict, 'met');
    assert.equal(byId.retention.verdict, 'na');
    const missingIds = result.summary.missing.map(function (item) { return item.id; });
    assert.equal(missingIds.indexOf('retention'), -1);
    assert.match(result.seenLine, /Assessed \d+ agent messages/);
    assert.equal(queue.length, 0);
  } finally {
    Afrihelp.callOllama = original;
  }
});

test('check-in is unsure when delay cue is unsure', function () {
  const result = Afrihelp.assessPeriodicCheckIn(
    { verdict: 'unsure', evidence: 'A1' },
    [
      { id: 'A1', time: '09:01', text: 'Please allow me a moment' },
      { id: 'A2', time: '09:02', text: 'Still here' }
    ]
  );
  assert.equal(result.verdict, 'unsure');
});

test('retention na is excluded from summary missing list', function () {
  const summary = Afrihelp.summarizeScorecard([
    { id: 'empathy', verdict: 'missing' },
    { id: 'retention', verdict: 'na' },
    { id: 'technical_accuracy', verdict: 'manual' }
  ]);
  assert.deepEqual(summary.missing.map(function (item) { return item.id; }), ['empathy']);
});
