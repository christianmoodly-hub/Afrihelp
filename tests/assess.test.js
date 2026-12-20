'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadAfrihelp } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/ollama.js',
  'extension/lib/assess.js'
]);

function agent(text, time) {
  return { from: 'you', text: text, time: time || '10:00' };
}

function client(text, time) {
  return { from: 'client', text: text, time: time || '09:59' };
}

function bot(text, time) {
  return { from: 'bot', text: text, time: time || '09:50' };
}

test('validateModelItems accepts valid JSON with known ids', function () {
  const result = Afrihelp.validateModelItems(
    ['empathy', 'delay_cue'],
    JSON.stringify({
      items: [
        { id: 'empathy', verdict: 'met', evidence: 'A1' },
        { id: 'delay_cue', verdict: 'missing', evidence: '' }
      ]
    }),
    ['A1', 'A2']
  );
  assert.equal(result.ok, true);
  assert.equal(result.items[0].verdict, 'met');
  assert.equal(result.items[0].evidence, 'A1');
  assert.equal(result.items[1].verdict, 'missing');
});

test('validateModelItems retries on invalid JSON', function () {
  const result = Afrihelp.validateModelItems(['empathy'], 'not-json', ['A1']);
  assert.equal(result.ok, false);
  assert.equal(result.retry, true);
});

test('met without evidence becomes unsure', function () {
  const result = Afrihelp.validateModelItems(
    ['empathy'],
    JSON.stringify({ items: [{ id: 'empathy', verdict: 'met', evidence: '' }] }),
    ['A1']
  );
  assert.equal(result.ok, true);
  assert.equal(result.items[0].verdict, 'unsure');
  assert.equal(result.items[0].reason, 'bad-evidence');
});

test('evidence pointing at a missing message becomes unsure', function () {
  const result = Afrihelp.validateModelItems(
    ['empathy'],
    JSON.stringify({ items: [{ id: 'empathy', verdict: 'met', evidence: 'A9' }] }),
    ['A1']
  );
  assert.equal(result.items[0].verdict, 'unsure');
});

test('bot messages are never collected as evidence', function () {
  const packed = Afrihelp.collectAgentEvidence([
    bot('Hi, I am the intake bot'),
    client('Fibre is down'),
    agent('Sorry about the fibre outage', '10:01')
  ]);
  assert.equal(packed.evidence.length, 1);
  assert.equal(packed.evidence[0].id, 'A1');
  assert.match(packed.evidence[0].text, /Sorry about the fibre/);
  assert.equal(packed.ids.indexOf('bot'), -1);
});

test('na rejected for non-retention items', function () {
  const result = Afrihelp.validateModelItems(
    ['empathy', 'retention'],
    JSON.stringify({
      items: [
        { id: 'empathy', verdict: 'na', evidence: '' },
        { id: 'retention', verdict: 'na', evidence: '' }
      ]
    }),
    ['A1']
  );
  assert.equal(result.items[0].verdict, 'unsure');
  assert.equal(result.items[0].reason, 'na-not-allowed');
  assert.equal(result.items[1].verdict, 'na');
});

test('missing ids from the reply become unsure', function () {
  const result = Afrihelp.validateModelItems(
    ['empathy', 'delay_cue'],
    JSON.stringify({ items: [{ id: 'empathy', verdict: 'missing', evidence: '' }] }),
    ['A1']
  );
  assert.equal(result.items[1].id, 'delay_cue');
  assert.equal(result.items[1].verdict, 'unsure');
  assert.equal(result.items[1].reason, 'missing-from-reply');
});

test('5-minute check-in uses message times', function () {
  const evidence = [
    { id: 'A1', time: '10:00', text: 'Bear with me' },
    { id: 'A2', time: '10:03', text: 'Still checking' }
  ];
  const ok = Afrihelp.assessPeriodicCheckIn('A1', evidence);
  assert.equal(ok.verdict, 'met');
  assert.equal(ok.evidence, 'A2');

  const late = Afrihelp.assessPeriodicCheckIn('A1', [
    { id: 'A1', time: '10:00', text: 'Bear with me' },
    { id: 'A2', time: '10:12', text: 'Still checking' }
  ]);
  assert.equal(late.verdict, 'missing');
});

test('missing times mark periodic_check_in as manual', function () {
  const result = Afrihelp.assessPeriodicCheckIn('A1', [
    { id: 'A1', time: '', text: 'Bear with me' },
    { id: 'A2', time: '10:02', text: 'Still checking' }
  ]);
  assert.equal(result.verdict, 'manual');
  assert.equal(result.reason, 'missing-times');
});

test('mojo_profile follows the link state', function () {
  assert.equal(Afrihelp.assessMojoProfile({ mojoLink: { via: 'agent' } }).verdict, 'met');
  assert.equal(Afrihelp.assessMojoProfile({ mojoLinkStatus: 'matched' }).verdict, 'met');
  assert.equal(Afrihelp.assessMojoProfile({}).verdict, 'missing');
  assert.match(Afrihelp.assessMojoProfile({ mojoLink: { via: 'phone' } }).note, /phone/);
});

test('chat with no agent messages gives language items missing without crashing', async function () {
  const calls = [];
  const original = Afrihelp.callOllama;
  Afrihelp.callOllama = async function () {
    calls.push(1);
    return { text: '{"yes":false}', timings: {} };
  };
  try {
    const result = await Afrihelp.assessChat({
      messages: [bot('Welcome'), client('Hello')],
      model: 'llama3.2'
    });
    assert.equal(calls.length, 1); // cancel applicability only
    const empathy = result.items.filter(function (item) { return item.id === 'empathy'; })[0];
    assert.equal(empathy.verdict, 'missing');
    const retention = result.items.filter(function (item) { return item.id === 'retention'; })[0];
    assert.equal(retention.verdict, 'na');
    assert.equal(result.evidence.length, 0);
  } finally {
    Afrihelp.callOllama = original;
  }
});

test('long-chat cap keeps the last 40 agent messages and stays near 1800 chars', function () {
  const messages = [];
  for (var i = 0; i < 50; i++) {
    messages.push(client('Client line ' + i));
    messages.push(agent('Agent reply number ' + i + ' with enough words to fill the budget a bit', '10:' + (i % 60 < 10 ? '0' : '') + (i % 60)));
  }
  const packed = Afrihelp.collectAgentEvidence(messages, { maxMessages: 40, maxChars: 1800 });
  assert.ok(packed.evidence.length <= 40);
  assert.ok(packed.charCount <= 1800);
  assert.equal(packed.evidence[packed.evidence.length - 1].text.indexOf('49') !== -1, true);
});

test('assessChat maps per-item yes/no answers and keeps retention hidden', async function () {
  const answers = {
    empathy: 'yes',
    delay_cue: 'yes',
    validate_client_product: 'no',
    probing: 'yes',
    solution: 'yes',
    first_contact_resolution: 'no',
    further_assistance: 'yes',
    salutation: 'no'
  };
  const original = Afrihelp.callOllama;
  Afrihelp.callOllama = async function (settings, system, prompt) {
    const text = String(prompt || '');
    if (text.indexOf('cancel or leave') !== -1) return { text: '{"yes":false}', timings: {} };
    const ids = Object.keys(answers);
    for (var i = 0; i < ids.length; i++) {
      const id = ids[i];
      const question = {
        empathy: 'understanding of the client',
        delay_cue: 'needs a moment',
        validate_client_product: 'which account or product',
        probing: 'find out what is wrong',
        solution: 'steps or information',
        first_contact_resolution: 'finish the client',
        further_assistance: 'need anything else',
        salutation: 'say goodbye'
      }[id];
      if (text.indexOf(question) !== -1) {
        var answer = answers[id];
        if (text.indexOf('Is it true that none') !== -1 || text.indexOf('do not finish') !== -1 || text.indexOf('does not say goodbye') !== -1 || text.indexOf('did not ask why') !== -1) {
          answer = answer === 'yes' ? 'no' : answer === 'no' ? 'yes' : 'unclear';
        }
        return { text: JSON.stringify({ answer: answer }), timings: { total_seconds: 0.2 } };
      }
    }
    throw new Error('unexpected prompt: ' + text.slice(0, 80));
  };
  try {
    const result = await Afrihelp.assessChat({
      messages: [
        client('Fibre is down'),
        agent('I am sorry about the outage', '10:00'),
        agent('Please bear with me while I check', '10:01'),
        client('ok'),
        agent('Please confirm if the lights on the ONT are red', '10:03'),
        agent('Please reboot the ONT, that should restore the line', '10:04'),
        agent('Is there anything else I can assist you with today?', '10:05')
      ],
      mojoLink: { via: 'agent' },
      accountVerified: true,
      model: 'llama3.2'
    });
    const byId = {};
    result.items.forEach(function (item) { byId[item.id] = item; });
    assert.equal(byId.empathy.verdict, 'met');
    assert.equal(byId.delay_cue.verdict, 'met');
    assert.equal(byId.periodic_check_in.verdict, 'met');
    assert.equal(byId.mojo_profile.verdict, 'met');
    assert.equal(byId.retention.verdict, 'na');
    assert.equal(byId.further_assistance.verdict, 'met');
    assert.ok(byId.empathy.snippet);
    assert.match(byId.further_assistance.windowNote, /last 3 messages/);
    assert.match(result.seenLine, /Assessed \d+ agent messages/);
  } finally {
    Afrihelp.callOllama = original;
  }
});

test('invalid JSON twice leaves the group unsure', async function () {
  const original = Afrihelp.callOllama;
  Afrihelp.callOllama = async function () {
    return { text: '@@@', timings: {} };
  };
  try {
    const result = await Afrihelp.assessChat({
      messages: [client('Hi'), agent('Hello, how can I help?', '10:00')],
      model: 'llama3.2'
    });
    const empathy = result.items.filter(function (item) { return item.id === 'empathy'; })[0];
    assert.equal(empathy.verdict, 'unsure');
  } finally {
    Afrihelp.callOllama = original;
  }
});

test('withinFiveMinutes wraps midnight', function () {
  assert.equal(Afrihelp.withinFiveMinutes('23:58', '00:02'), true);
  assert.equal(Afrihelp.withinFiveMinutes('23:50', '00:10'), false);
});
