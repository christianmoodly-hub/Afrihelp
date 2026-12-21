'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadAfrihelp, root } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/chat.js',
  'extension/lib/prompt.js',
  'extension/readers/afrihostDashboard.js'
].map(function (file) { return path.join(root, file); }));

const apply = Afrihelp.readers.afrihostDashboard.applyBotBaseline;

function msgs(list) {
  return list.map(function (item) {
    return { from: item[0], text: item[1] };
  });
}

test('bot intake baseline 3 keeps stage greeting-ready (not already greeted)', function () {
  const chat = {
    messages: msgs([
      ['you', 'Hi, I am the Afrihost assistant.'],
      ['you', 'How can I help today?'],
      ['you', 'An agent will join shortly.'],
      ['client', 'Hi'],
      ['client', 'Hello']
    ])
  };
  apply(chat, 3);
  const built = Afrihelp.buildPrompt({ messages: chat.messages });
  assert.equal(built.stage, 'greeting');
  assert.equal(built.user.includes('Afrihost AI:'), true);
  assert.equal(built.user.includes('Agent:'), false);
  const analysis = Afrihelp.analyse({ messages: chat.messages });
  assert.equal(analysis.agentSpoken, false);
  assert.match(Afrihelp.SYSTEM_PROMPT, /Afrihost AI were sent by an automatic assistant/);
});

test('after the agent greets (4th outgoing), stage moves toward ID handling', function () {
  const chat = {
    messages: msgs([
      ['you', 'Hi, I am the Afrihost assistant.'],
      ['you', 'How can I help today?'],
      ['you', 'An agent will join shortly.'],
      ['client', 'My fibre is down'],
      ['you', 'Hi, sorry about the fibre. May I have your ID number?']
    ])
  };
  apply(chat, 3);
  const built = Afrihelp.buildPrompt({ messages: chat.messages });
  assert.equal(built.stage, 'opening');
  assert.equal(built.askedForId, true);
  assert.equal(built.user.includes('Agent: Hi, sorry about the fibre'), true);
  assert.equal(built.user.includes('Afrihost AI: Hi, I am the Afrihost assistant.'), true);
});

test('These are mine (baseline 0) treats intake lines as the agent', function () {
  const chat = {
    messages: msgs([
      ['you', 'Hi, I am the Afrihost assistant.'],
      ['you', 'How can I help today?'],
      ['you', 'An agent will join shortly.'],
      ['client', 'Hi']
    ])
  };
  apply(chat, 0);
  const built = Afrihelp.buildPrompt({ messages: chat.messages });
  assert.equal(built.stage, 'greeting');
  assert.equal(built.user.includes('Afrihost AI:'), false);
  assert.equal(built.user.includes('Agent: Hi, I am the Afrihost assistant.'), true);
  const analysis = Afrihelp.analyse({ messages: chat.messages });
  assert.equal(analysis.agentSpoken, true);
});

test('first sight of outgoing messages does not guess the baseline', function () {
  const AfrihelpBaseline = require('./loadAfrihelp').loadAfrihelp([
    'extension/lib/baseline.js'
  ].map(function (file) { return require('node:path').join(require('./loadAfrihelp').root, file); }));
  const decision = AfrihelpBaseline.baselineDecision({
    outgoingCount: 1,
    screening: null
  });
  assert.equal(decision.pending, true);
  assert.equal(decision.baseline, null);
  const chat = {
    screening: null,
    messages: msgs([
      ['you', 'Hi from agent'],
      ['client', 'Hi']
    ])
  };
  const built = Afrihelp.buildPrompt({ messages: chat.messages });
  assert.equal(built.user.includes('Afrihost AI:'), false);
  assert.equal(built.user.includes('Agent: Hi from agent'), true);
});

test('screening hint appears on early stages only', function () {
  const screening = { chip: 'Slow fibre', summary: 'Client reports slow speeds.' };
  const early = Afrihelp.buildPrompt({
    messages: [{ from: 'client', text: 'Hi' }],
    screening: screening
  });
  assert.match(early.user, /Afrihost AI screening \(automatic, may be wrong\): Slow fibre/);
  assert.match(early.user, /Client reports slow speeds/);

  const solving = Afrihelp.buildPrompt({
    verified: true,
    messages: [{ from: 'client', text: 'The fibre light is red' }],
    screening: screening
  });
  assert.equal(solving.user.includes('Afrihost AI screening'), false);
});
