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

function loadSuggest(api) {
  const sandbox = {
    console: console,
    Afrihelp: api,
    fetch: async function () {
      return { ok: true, json: async function () { return { chunks: [], fetchedAt: '2026-01-01' }; } };
    },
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

const thankYouChat = [
  { from: 'client', text: 'How do I check my data usage?' },
  { from: 'you', text: 'Open ClientZone, select your Fibre package, open Usage, then check the graph.' },
  { from: 'client', text: 'Thank you' }
];

test('token caps leave a safe margin for classifier JSON', function () {
  assert.equal(Afrihelp.AGENT_STATE_PREDICT, 40);
  assert.equal(Afrihelp.INTENT_PREDICT, 40);
});

test('agent_state schema uses an enum of the four allowed values', function () {
  const schema = Afrihelp.agentStateSchema();
  assert.equal(schema.properties.agent_state.enum.join(','), 'still_working,asked_client_something,gave_answer,offered_more_help');
  assert.equal(schema.required.join(','), 'agent_state');
});

test('intent schema uses an enum of the four allowed intents', function () {
  const schema = Afrihelp.intentSchema();
  assert.equal(schema.properties.intent.enum.join(','), 'new_question,not_fixed,thanks,finished');
});

test('Ollama 0.5.0 is the structured-output minimum', function () {
  assert.equal(Afrihelp.OLLAMA_SCHEMA_MIN, '0.5.0');
  assert.equal(Afrihelp.versionAtLeast('0.40.25', '0.5.0'), true);
  assert.equal(Afrihelp.versionAtLeast('0.4.9', '0.5.0'), false);
});

test('classifier retry uses a shorter prompt and allowed-value reminder', async function () {
  const original = Afrihelp.callOllama;
  const prompts = [];
  Afrihelp.callOllama = async function (settings, system, prompt) {
    prompts.push(String(prompt || ''));
    if (prompts.length === 1) return { text: '{"agent_state":"gave_answer|offered_more_help', timings: {} };
    return { text: '{"agent_state":"gave_answer"}', timings: {} };
  };
  try {
    const result = await Afrihelp.classifyAgentState({
      messages: thankYouChat,
      model: 'llama3.2'
    });
    assert.equal(result.agentState, 'gave_answer');
    assert.equal(result.retries, 1);
    assert.equal(prompts.length, 2);
    assert.notEqual(prompts[0], prompts[1]);
    assert.match(prompts[1], /Allowed agent_state values:/);
    assert.match(prompts[1], /Agent:/);
    assert.match(prompts[1], /Client:/);
  } finally {
    Afrihelp.callOllama = original;
  }
});

test('failed step A stays unknown and the draft does not sign off or ask anything else', async function () {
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
    if (String(prompt).indexOf('agent_state') !== -1 || String(prompt).indexOf('Allowed agent_state') !== -1) {
      return { text: '{"agent_state":"still_working|asked_client_something', timings: {} };
    }
    return { text: 'Please tell me which screen you are on now, and I will take the next step.', timings: {} };
  };
  api.retrieve = function () {
    return [{ title: 'Usage', url: 'https://help.afrihost.com/example', score: 12, text: 'Open ClientZone and check usage.' }];
  };
  api.prepareKnowledge = function () { return { chunks: [] }; };
  api.isConfident = function () { return true; };
  api.stepsForReply = function () { return []; };
  const classified = await api.classifyReplyIntent({
    messages: thankYouChat,
    stage: 'solving',
    model: 'llama3.2'
  });
  assert.equal(classified.unknown, true);
  assert.equal(classified.intent, null);
  const suggestApi = loadSuggest(api);
  const result = await suggestApi.suggest({
    messages: thankYouChat,
    verified: true,
    model: 'llama3.2',
    product: 'Fibre'
  });
  assert.equal(result.intentUnknown, true);
  assert.equal(result.stage, 'solving');
  assert.doesNotMatch(result.draft, /anything else|take care|lovely day/i);
  assert.match(result.prompt, /do not repeat earlier steps/i);
});

test('intent bench has at least 30 invented cases and 4 per intent', function () {
  const dir = path.join(root, 'tests/intent-cases');
  const files = fs.readdirSync(dir).filter(function (name) { return name.endsWith('.json'); });
  assert.ok(files.length >= 30);
  const counts = { new_question: 0, not_fixed: 0, thanks: 0, finished: 0 };
  files.forEach(function (name) {
    const fixture = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    counts[fixture.expected] += 1;
  });
  assert.ok(counts.new_question >= 4);
  assert.ok(counts.not_fixed >= 4);
  assert.ok(counts.thanks >= 4);
  assert.ok(counts.finished >= 4);
});
