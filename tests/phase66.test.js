'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadAfrihelp, root } = require('./loadAfrihelp');
const { splitIntentOllama } = require('./mockIntent');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/chat.js',
  'extension/lib/prompt.js',
  'extension/lib/retrieve.js',
  'extension/lib/templates.js',
  'extension/lib/ollama.js',
  'extension/lib/intent.js'
]);

function loadSuggest(api, fetchImpl) {
  const sandbox = {
    console: console,
    Afrihelp: api,
    fetch: fetchImpl || (async function () {
      return { ok: true, json: async function () { return { chunks: [], fetchedAt: '2026-01-01' }; } };
    }),
    AbortController: AbortController,
    URL: URL,
    TextDecoder: TextDecoder,
    chrome: { runtime: { getURL: function (p) { return 'file://' + path.join(root, 'extension', p); } } }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(
    fs.readFileSync(path.join(root, 'extension/lib/suggest.js'), 'utf8'),
    sandbox,
    { filename: 'extension/lib/suggest.js' }
  );
  return sandbox.Afrihelp;
}

function solvingMocks(api) {
  api.retrieve = function () {
    return [{ title: 'Payment details', url: 'https://help.afrihost.com/example', score: 12, text: 'Update payment details in ClientZone.' }];
  };
  api.prepareKnowledge = function () { return { chunks: [] }; };
  api.isConfident = function () { return true; };
  api.stepsForReply = function () { return []; };
}

const alrightChat = [
  { from: 'client', text: 'Hi, please assist, I need help updating my payment details' },
  { from: 'you', text: 'I\'m sorry about the payment details. Please may I have your ID number so I can open the account?' },
  { from: 'client', text: '[id]' },
  { from: 'you', text: 'Thank you for the ID. I\'m just confirming the account.' },
  { from: 'client', text: 'Alright' }
];

test('REPRO: Alright after a holding message is classified finished by a naive four-way reply', async function () {
  const original = Afrihelp.callOllama;
  Afrihelp.callOllama = async function (settings, system, prompt) {
    if (String(prompt).indexOf('agent_state') !== -1) {
      return { text: '{"agent_state":"still_working"}', timings: {} };
    }
    return { text: '{"intent":"finished"}', timings: {} };
  };
  try {
    const result = await Afrihelp.classifyReplyIntent({
      messages: alrightChat,
      stage: 'solving',
      model: 'llama3.2'
    });
    assert.equal(result.agentState, 'still_working');
    assert.equal(result.intent, 'new_question');
    assert.equal(result.ranStepB, false);
  } finally {
    Afrihelp.callOllama = original;
  }
});

test('live Alright replay drafts solving, not the sign-off', async function () {
  const api = loadAfrihelp([
    'extension/lib/redact.js',
    'extension/lib/chat.js',
    'extension/lib/prompt.js',
    'extension/lib/retrieve.js',
    'extension/lib/templates.js',
    'extension/lib/ollama.js',
    'extension/lib/intent.js'
  ]);
  const queue = [
    { text: 'I am still confirming the account. I will update you as soon as that is done.', timings: {} }
  ];
  api.callOllama = splitIntentOllama({
    agentState: 'still_working',
    intent: 'finished',
    queue: queue
  });
  solvingMocks(api);
  const suggestApi = loadSuggest(api);
  const result = await suggestApi.suggest({
    messages: alrightChat,
    verified: true,
    model: 'llama3.2',
    product: 'Billing'
  });
  assert.equal(result.replyIntent, 'new_question');
  assert.equal(result.agentState, 'still_working');
  assert.equal(result.stage, 'solving');
  assert.doesNotMatch(result.draft, /take care|lovely day/i);
});

test('still_working never produces a sign-off even if step B would say finished', async function () {
  const original = Afrihelp.callOllama;
  let stepB = 0;
  Afrihelp.callOllama = async function (settings, system, prompt) {
    if (String(prompt).indexOf('agent_state') !== -1) {
      return { text: '{"agent_state":"still_working"}', timings: {} };
    }
    stepB += 1;
    return { text: '{"intent":"finished"}', timings: {} };
  };
  try {
    const result = await Afrihelp.classifyReplyIntent({
      messages: alrightChat,
      stage: 'solving',
      model: 'llama3.2'
    });
    assert.equal(result.intent, 'new_question');
    assert.equal(stepB, 0);
    assert.equal(Afrihelp.problemHandled('still_working'), false);
  } finally {
    Afrihelp.callOllama = original;
  }
});

test('Still solving override survives a Reply again press', async function () {
  const api = loadAfrihelp([
    'extension/lib/redact.js',
    'extension/lib/chat.js',
    'extension/lib/prompt.js',
    'extension/lib/retrieve.js',
    'extension/lib/templates.js',
    'extension/lib/ollama.js',
    'extension/lib/intent.js'
  ]);
  let classifyCalls = 0;
  api.callOllama = async function (settings, system, prompt) {
    if (String(prompt).indexOf('agent_state') !== -1 || String(prompt).indexOf('Classify the client') !== -1) {
      classifyCalls += 1;
      return { text: '{"intent":"finished"}', timings: {} };
    }
    return { text: 'I am still confirming the account and will update you shortly.', timings: {} };
  };
  solvingMocks(api);
  const suggestApi = loadSuggest(api);
  const override = { atClientCount: Afrihelp.clientMessageCount(alrightChat), intent: 'new_question' };
  const first = await suggestApi.suggest({
    messages: alrightChat,
    verified: true,
    model: 'llama3.2',
    signoff: true,
    closingAtClientCount: 3,
    intentOverride: override
  });
  const second = await suggestApi.suggest({
    messages: alrightChat,
    verified: true,
    model: 'llama3.2',
    signoff: true,
    closingAtClientCount: 3,
    intentOverride: override
  });
  assert.equal(classifyCalls, 0);
  assert.equal(first.intentOverride, true);
  assert.equal(first.stage, 'solving');
  assert.equal(first.intentNote, 'You chose: still solving');
  assert.equal(second.stage, 'solving');
  assert.doesNotMatch(first.draft, /take care/i);
  assert.doesNotMatch(second.draft, /take care/i);
});

test('override expires on the next client message', function () {
  const override = { atClientCount: 3, intent: 'new_question' };
  assert.ok(Afrihelp.activeIntentOverride(override, alrightChat));
  const next = alrightChat.concat([
    { from: 'you', text: 'The account is confirmed. I will now update the payment details.' },
    { from: 'client', text: 'Please use the card ending later' }
  ]);
  assert.equal(Afrihelp.activeIntentOverride(override, next), null);
});

test('a saved override loads correctly from storage shape', function () {
  const loaded = Afrihelp.normaliseIntentOverride({ atClientCount: 3, intent: 'new_question' });
  assert.equal(loaded.atClientCount, 3);
  assert.equal(loaded.intent, 'new_question');
  assert.equal(Afrihelp.normaliseIntentOverride({ atClientCount: 3, intent: 'nope' }), null);
  assert.equal(Afrihelp.overrideNote('new_question'), 'You chose: still solving');
  assert.equal(Afrihelp.overrideNote('thanks'), 'You chose: ask anything else');
  assert.equal(Afrihelp.overrideNote('finished'), 'You chose: sign off');
});

test('Reply again twice on sign-off shows the Still solving hint', function () {
  let state = Afrihelp.nextStageRelock({}, 'signoff', false);
  assert.equal(state.hint, false);
  state = Afrihelp.nextStageRelock(state, 'signoff', true);
  assert.equal(state.hint, false);
  state = Afrihelp.nextStageRelock(state, 'signoff', true);
  assert.equal(state.hint, true);
});

test('Still solving after a locked sign-off changes the next draft', async function () {
  const api = loadAfrihelp([
    'extension/lib/redact.js',
    'extension/lib/chat.js',
    'extension/lib/prompt.js',
    'extension/lib/retrieve.js',
    'extension/lib/templates.js',
    'extension/lib/ollama.js',
    'extension/lib/intent.js'
  ]);
  api.callOllama = async function (settings, system, prompt) {
    if (String(prompt).indexOf('agent_state') !== -1) {
      return { text: '{"agent_state":"still_working"}', timings: {} };
    }
    return { text: 'I am still confirming the account. Please wait a moment.', timings: {} };
  };
  solvingMocks(api);
  const suggestApi = loadSuggest(api);
  const locked = await suggestApi.suggest({
    messages: alrightChat,
    verified: true,
    model: 'llama3.2',
    signoff: true,
    closingAtClientCount: 3
  });
  assert.equal(locked.stage, 'signoff');
  const unlocked = await suggestApi.suggest({
    messages: alrightChat,
    verified: true,
    model: 'llama3.2',
    signoff: false,
    intentOverride: { atClientCount: 3, intent: 'new_question' }
  });
  assert.equal(unlocked.stage, 'solving');
  assert.equal(unlocked.intentNote, 'You chose: still solving');
  assert.doesNotMatch(unlocked.draft, /take care|lovely day/i);
});

test('unknown agent_state stays unknown and does not sign off', async function () {
  const original = Afrihelp.callOllama;
  Afrihelp.callOllama = async function () {
    return { text: '{"agent_state":"maybe"}', timings: {} };
  };
  try {
    const result = await Afrihelp.classifyReplyIntent({
      messages: alrightChat,
      stage: 'solving',
      model: 'llama3.2'
    });
    assert.equal(result.intent, null);
    assert.equal(result.unknown, true);
    assert.equal(result.fallback, true);
  } finally {
    Afrihelp.callOllama = original;
  }
});

test('at least 10 new invented intent cases cover the live ack paths', function () {
  const dir = path.join(root, 'tests/intent-cases');
  const files = fs.readdirSync(dir).filter(function (name) { return name.endsWith('.json'); });
  assert.ok(files.length >= 17);
  const ids = files.map(function (name) {
    return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')).id;
  });
  assert.ok(ids.indexOf('08-ack-after-holding-alright') !== -1);
  assert.ok(ids.indexOf('13-no-thats-all') !== -1);
  assert.ok(ids.indexOf('14-didnt-work') !== -1);
});
