'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadAfrihelp, root } = require('./loadAfrihelp');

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

const wifiChat = [
  { from: 'client', text: 'How do I check my data usage?' },
  { from: 'you', text: 'Open ClientZone, select your Fibre package, open Usage, then check the graph.' },
  { from: 'client', text: 'Thank you' },
  { from: 'you', text: 'Is there anything else I can help with today?' },
  { from: 'client', text: 'My wifi isn\'t working' }
];

test('REPRO: sticky closing skips intent when no newer client message', function () {
  assert.equal(Afrihelp.shouldClassifyIntent({
    messages: wifiChat.slice(0, 4),
    stage: 'solving',
    closing: true,
    closingAtClientCount: 2
  }), false);
});

test('closing expires when client message count rises', function () {
  assert.equal(Afrihelp.closingExpired(2, wifiChat), true);
  assert.equal(Afrihelp.closingExpired(5, wifiChat), false);
  assert.equal(Afrihelp.clientMessageCount(wifiChat), 3);
});

test('shouldClassifyIntent runs after closing expires for a new client message', function () {
  assert.equal(Afrihelp.shouldClassifyIntent({
    messages: wifiChat,
    stage: 'solving',
    closing: true,
    closingAtClientCount: 2
  }), true);
});

test('legacy closing without closingAtClientCount expires when last message is client', function () {
  assert.equal(Afrihelp.closingExpired(null, wifiChat), true);
  assert.equal(Afrihelp.closingExpired(null, wifiChat.slice(0, 4)), false);
});

test('live scenario: wifi after anything-else drafts solving, not the template', async function () {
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
    { text: '{"intent":"new_question"}', timings: {} },
    { text: 'Please tell me whether the Wi-Fi light on the router is on, and I will take the next step.', timings: {} }
  ];
  api.callOllama = async function () {
    const next = queue.shift();
    if (!next) throw new Error('unexpected call');
    return next;
  };
  api.retrieve = function () {
    return [{ title: 'Wi-Fi help', url: 'https://help.afrihost.com/example', score: 12, text: 'Check the Wi-Fi light.' }];
  };
  api.prepareKnowledge = function () { return { chunks: [] }; };
  api.isConfident = function () { return true; };
  api.stepsForReply = function () { return []; };
  const suggestApi = loadSuggest(api);
  const result = await suggestApi.suggest({
    messages: wifiChat,
    verified: true,
    model: 'llama3.2',
    product: 'Fibre',
    closing: true,
    closingAtClientCount: 2
  });
  assert.equal(result.clearedClosing, true);
  assert.equal(result.stage, 'solving');
  assert.equal(result.route, 'model');
  assert.equal(result.stageNote, 'Solving (new question after closing)');
  assert.doesNotMatch(result.draft, /anything else/i);
  assert.match(result.draft, /Wi-Fi|wifi|router/i);
});

test('after anything-else, No thanks → sign-off', async function () {
  const api = loadAfrihelp([
    'extension/lib/redact.js',
    'extension/lib/chat.js',
    'extension/lib/prompt.js',
    'extension/lib/retrieve.js',
    'extension/lib/templates.js',
    'extension/lib/ollama.js',
    'extension/lib/intent.js'
  ]);
  api.callOllama = async function () {
    return { text: '{"intent":"finished"}', timings: {} };
  };
  const suggestApi = loadSuggest(api);
  const result = await suggestApi.suggest({
    messages: wifiChat.slice(0, 4).concat([{ from: 'client', text: 'No thanks' }]),
    verified: true,
    model: 'llama3.2',
    closing: true,
    closingAtClientCount: 2
  });
  assert.equal(result.stage, 'signoff');
  assert.equal(result.route, 'template');
  assert.match(result.draft, /thank you|take care|good day|lovely day/i);
});

test('after anything-else, Thanks → anything else again, not sign-off', async function () {
  const api = loadAfrihelp([
    'extension/lib/redact.js',
    'extension/lib/chat.js',
    'extension/lib/prompt.js',
    'extension/lib/retrieve.js',
    'extension/lib/templates.js',
    'extension/lib/ollama.js',
    'extension/lib/intent.js'
  ]);
  api.callOllama = async function () {
    return { text: '{"intent":"thanks"}', timings: {} };
  };
  const suggestApi = loadSuggest(api);
  const result = await suggestApi.suggest({
    messages: wifiChat.slice(0, 4).concat([{ from: 'client', text: 'Thanks' }]),
    verified: true,
    model: 'llama3.2',
    closing: true,
    closingAtClientCount: 2
  });
  assert.equal(result.stage, 'closing');
  assert.equal(result.route, 'template');
  assert.match(result.draft, /anything else/i);
  assert.doesNotMatch(result.draft, /have a lovely day|take care/i);
});

test('stale closing ask from storage with newer client message is treated as cleared', function () {
  const flags = Afrihelp.effectiveClosingFlags({
    closing: true,
    signoff: false,
    closingAtClientCount: null,
    messages: wifiChat
  });
  assert.equal(flags.expired, true);
  assert.equal(flags.closing, false);
  assert.equal(flags.sticky, false);
});

test('Check scorecard path: new unanswered client problem keeps solving via intent', async function () {
  const api = loadAfrihelp([
    'extension/lib/redact.js',
    'extension/lib/chat.js',
    'extension/lib/prompt.js',
    'extension/lib/retrieve.js',
    'extension/lib/templates.js',
    'extension/lib/ollama.js',
    'extension/lib/intent.js'
  ]);
  // applyClosingFromAssess classifies first; when intent is new_question it clears
  // closing and only then runs suggest (which classifies again + drafts).
  const queue = [
    { text: '{"intent":"new_question"}', timings: {} },
    { text: '{"intent":"new_question"}', timings: {} },
    { text: 'Please say whether the Wi-Fi light is red or green.', timings: {} }
  ];
  api.callOllama = async function () {
    const next = queue.shift();
    if (!next) throw new Error('unexpected call');
    return next;
  };
  api.retrieve = function () {
    return [{ title: 'Wi-Fi', url: 'https://help.afrihost.com/example', score: 12, text: 'Check lights.' }];
  };
  api.prepareKnowledge = function () { return { chunks: [] }; };
  api.isConfident = function () { return true; };
  api.stepsForReply = function () { return []; };
  const suggestApi = loadSuggest(api);
  const classified = await api.classifyReplyIntent({
    messages: wifiChat,
    stage: 'solving',
    model: 'llama3.2',
    closing: false,
    signoff: false
  });
  assert.equal(classified.intent, 'new_question');
  // Closing must not be forced just because further_assistance is unmet —
  // a new_question intent leaves closing cleared for the next draft.
  const result = await suggestApi.suggest({
    messages: wifiChat,
    verified: true,
    model: 'llama3.2',
    closing: false,
    signoff: false
  });
  assert.equal(result.stage, 'solving');
  assert.doesNotMatch(result.draft, /anything else/i);
});

test('assessTimedOut fires after 120 seconds without progress', function () {
  assert.equal(Afrihelp.ASSESS_TIMEOUT_MS, 120000);
  assert.equal(Afrihelp.assessTimedOut(0, 120000), true);
  assert.equal(Afrihelp.assessTimedOut(0, 119999), false);
  assert.equal(Afrihelp.assessTimedOut(1000, 5000, 10000), false);
});

test('assess timeout helper covers a never-answering model window', function () {
  var lastProgressAt = 1;
  var now = 1;
  var hit = false;
  while (now < 200000) {
    now += 5000;
    if (Afrihelp.assessTimedOut(lastProgressAt, now, Afrihelp.ASSESS_TIMEOUT_MS)) {
      hit = true;
      break;
    }
  }
  assert.equal(hit, true);
  assert.ok(now - lastProgressAt >= 120000);
});
