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

function loadSuggest(AfrihelpApi, fetchImpl) {
  const sandbox = {
    console: console,
    Afrihelp: AfrihelpApi,
    fetch: fetchImpl || (async function () { throw new Error('unexpected fetch'); }),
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

const dataUsageSteps = 'Please open ClientZone, select your Fibre package, open Usage, then check the data graph for today.';

const thankYouChat = [
  { from: 'client', text: 'How do I check my data usage on fibre?' },
  { from: 'you', text: dataUsageSteps },
  { from: 'client', text: 'Thank you' }
];

test('parseIntentJson accepts the four intents', function () {
  assert.equal(Afrihelp.parseIntentJson('{"intent":"thanks"}'), 'thanks');
  assert.equal(Afrihelp.parseIntentJson('{"intent":"finished"}'), 'finished');
  assert.equal(Afrihelp.parseIntentJson('{"intent":"not_fixed"}'), 'not_fixed');
  assert.equal(Afrihelp.parseIntentJson('{"intent":"new_question"}'), 'new_question');
});

test('invalid intent JSON twice falls back to new_question', async function () {
  const original = Afrihelp.callOllama;
  let calls = 0;
  Afrihelp.callOllama = async function () {
    calls += 1;
    return { text: '@@@', timings: {} };
  };
  try {
    const result = await Afrihelp.classifyReplyIntent({
      messages: thankYouChat,
      stage: 'solving',
      model: 'llama3.2'
    });
    assert.equal(result.intent, 'new_question');
    assert.equal(result.fallback, true);
    assert.equal(calls, 2);
  } finally {
    Afrihelp.callOllama = original;
  }
});

test('intent call is skipped when the last message is from the agent', async function () {
  const original = Afrihelp.callOllama;
  let calls = 0;
  Afrihelp.callOllama = async function () {
    calls += 1;
    return { text: '{"intent":"thanks"}', timings: {} };
  };
  try {
    const result = await Afrihelp.classifyReplyIntent({
      messages: [
        { from: 'client', text: 'Fibre is down' },
        { from: 'you', text: 'I am checking now' }
      ],
      stage: 'solving',
      model: 'llama3.2'
    });
    assert.equal(result.skipped, true);
    assert.equal(result.intent, null);
    assert.equal(calls, 0);
  } finally {
    Afrihelp.callOllama = original;
  }
});

test('thanks routes to closing template with no sources searched', async function () {
  const api = loadAfrihelp([
    'extension/lib/redact.js',
    'extension/lib/chat.js',
    'extension/lib/prompt.js',
    'extension/lib/retrieve.js',
    'extension/lib/templates.js',
    'extension/lib/ollama.js',
    'extension/lib/intent.js'
  ]);
  let searches = 0;
  const originalRetrieve = api.retrieve;
  api.retrieve = function () {
    searches += 1;
    return originalRetrieve.apply(this, arguments);
  };
  const queue = [
    { text: '{"intent":"thanks"}', timings: {} }
  ];
  api.callOllama = async function () {
    const next = queue.shift();
    if (!next) throw new Error('unexpected model call');
    return next;
  };
  const suggestApi = loadSuggest(api, async function () {
    throw new Error('knowledge fetch should not run for thanks');
  });
  const result = await suggestApi.suggest({
    messages: thankYouChat,
    verified: true,
    model: 'llama3.2',
    product: 'Fibre',
    mojoLinked: true,
    crm: 'Fibre: Active'
  });
  assert.equal(result.replyIntent, 'thanks');
  assert.equal(result.stage, 'closing');
  assert.equal(result.route, 'template');
  assert.equal(result.instant, true);
  assert.equal((result.sources || []).length, 0);
  assert.equal(searches, 0);
  assert.match(result.draft, /anything else/i);
  assert.doesNotMatch(result.draft, /ClientZone|data graph/i);
  assert.equal(queue.length, 0);
});

test('finished routes to signoff template', async function () {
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
    messages: [
      { from: 'client', text: 'My LTE is fixed now' },
      { from: 'you', text: 'Is there anything else I can assist you with today?' },
      { from: 'client', text: 'No that is all, goodbye' }
    ],
    verified: true,
    model: 'llama3.2'
  });
  assert.equal(result.replyIntent, 'finished');
  assert.equal(result.stage, 'signoff');
  assert.equal(result.route, 'template');
  assert.match(result.draft, /thank you|take care|good day/i);
});

test('new_question and not_fixed stay in solving', async function () {
  async function run(intent) {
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
      { text: JSON.stringify({ intent: intent }), timings: {} },
      { text: intent === 'not_fixed'
        ? 'What happened when you opened Usage, and which screen are you on now?'
        : 'Which month of usage do you need to check?', timings: {} }
    ];
    api.callOllama = async function () {
      const next = queue.shift();
      if (!next) throw new Error('unexpected call');
      return next;
    };
    api.retrieve = function () {
      return [{
        title: 'Check data usage',
        url: 'https://help.afrihost.com/example',
        score: 12,
        text: 'Open ClientZone and check usage.'
      }];
    };
    api.prepareKnowledge = function () { return { chunks: [] }; };
    api.isConfident = function () { return true; };
    api.stepsForReply = function () { return []; };
    const suggestApi = loadSuggest(api, async function () {
      return {
        ok: true,
        json: async function () { return { chunks: [], fetchedAt: '2026-01-01' }; }
      };
    });
    return suggestApi.suggest({
      messages: [
        { from: 'client', text: 'How do I check data usage?' },
        { from: 'you', text: dataUsageSteps },
        { from: 'client', text: intent === 'not_fixed' ? 'That did not work' : 'Also how do I see last month?' }
      ],
      verified: true,
      model: 'llama3.2',
      product: 'Fibre',
      mojoLinked: false
    });
  }

  const fresh = await run('new_question');
  assert.equal(fresh.replyIntent, 'new_question');
  assert.equal(fresh.stage, 'solving');
  assert.equal(fresh.route, 'model');

  const stuck = await run('not_fixed');
  assert.equal(stuck.replyIntent, 'not_fixed');
  assert.equal(stuck.stage, 'solving');
  assert.match(stuck.prompt, /did not work|smaller next step|Do not repeat the same steps/i);
});

test('repeat guard uses 4-grams: short follow-ups are not repeats, copied steps are', function () {
  const steps = 'Please open ClientZone, select your Fibre package, open Usage, then check the data graph for today and tell me the result.';
  const messages = [
    { from: 'client', text: 'How do I check usage?' },
    { from: 'you', text: steps }
  ];
  assert.equal(Afrihelp.REPEAT_NGRAM_THRESHOLD, 0.5);
  assert.equal(Afrihelp.isRepeatDraft(
    'Please log into ClientZone and tell me what you see on the Connectivity tab.',
    messages
  ), false);
  assert.equal(Afrihelp.isRepeatDraft(
    'Please tell me what you see after you click on the Connectivity tab.',
    messages
  ), false);
  assert.equal(Afrihelp.isRepeatDraft(steps, messages), true);
  assert.equal(Afrihelp.isRepeatDraft(
    steps.replace('Fibre', 'DSL'),
    messages
  ), true);
  assert.equal(Afrihelp.isRepeatDraft('Short ask only.', messages), false);
});

test('thank-you replay does not repeat the data-usage steps', async function () {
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
    messages: thankYouChat,
    verified: true,
    model: 'llama3.2',
    product: 'Fibre'
  });
  assert.doesNotMatch(result.draft, /ClientZone|Usage|data graph/i);
  assert.match(result.draft, /anything else/i);
  assert.equal(result.repeatGuard, 'off');
});

test('repeat guard regenerates then falls back without logging text', async function () {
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
    { text: dataUsageSteps, timings: {} },
    { text: dataUsageSteps, timings: {} }
  ];
  api.callOllama = async function () {
    const next = queue.shift();
    if (!next) throw new Error('unexpected call');
    return next;
  };
  api.retrieve = function () {
    return [{ title: 'Usage', url: 'https://help.afrihost.com/example', score: 12, text: dataUsageSteps }];
  };
  api.prepareKnowledge = function () { return { chunks: [] }; };
  api.isConfident = function () { return true; };
  api.stepsForReply = function () { return []; };
  const suggestApi = loadSuggest(api, async function () {
    return { ok: true, json: async function () { return { chunks: [], fetchedAt: '2026-01-01' }; } };
  });
  const result = await suggestApi.suggest({
    messages: thankYouChat.slice(0, 2).concat([{ from: 'client', text: 'ok' }]),
    verified: true,
    model: 'llama3.2',
    product: 'Fibre'
  });
  assert.equal(result.repeatGuard, 'triggered');
  assert.doesNotMatch(result.draft, /ClientZone|data graph/i);
  assert.equal(Object.prototype.hasOwnProperty.call(result, 'repeatText'), false);
});

test('not_fixed repeat fallback is clarifying, never anything-else', async function () {
  const longSteps = 'Please open ClientZone, select your Fibre package, open Usage, then check the data graph for today and reply with what you see.';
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
    { text: '{"intent":"not_fixed"}', timings: {} },
    { text: longSteps, timings: {} },
    { text: longSteps, timings: {} }
  ];
  api.callOllama = async function () {
    const next = queue.shift();
    if (!next) throw new Error('unexpected call');
    return next;
  };
  api.retrieve = function () {
    return [{ title: 'Usage', url: 'https://help.afrihost.com/example', score: 12, text: longSteps }];
  };
  api.prepareKnowledge = function () { return { chunks: [] }; };
  api.isConfident = function () { return true; };
  api.stepsForReply = function () { return []; };
  const suggestApi = loadSuggest(api, async function () {
    return { ok: true, json: async function () { return { chunks: [], fetchedAt: '2026-01-01' }; } };
  });
  const messages = [
    { from: 'client', text: 'How do I check my data usage on fibre?' },
    { from: 'you', text: longSteps },
    { from: 'client', text: 'That did not work' }
  ];
  const result = await suggestApi.suggest({
    messages: messages,
    verified: true,
    model: 'llama3.2',
    product: 'Fibre'
  });
  assert.equal(result.replyIntent, 'not_fixed');
  assert.equal(result.repeatGuard, 'triggered');
  assert.doesNotMatch(result.draft, /anything else/i);
  assert.match(result.draft, /step that (failed|did not work)|which step failed/i);
  assert.equal(result.draft, api.clarifyingQuestion(messages));
});

test('clarifying question picks a stable variant from the chat', function () {
  const messages = [
    { from: 'client', text: 'Fibre is down' },
    { from: 'you', text: 'Please reboot the ONT' },
    { from: 'client', text: 'Still down' }
  ];
  const first = Afrihelp.clarifyingQuestion(messages);
  const second = Afrihelp.clarifyingQuestion(messages);
  assert.equal(first, second);
  assert.match(first, /step/i);
});

test('product package filter rewrites a mismatched connectivity product', function () {
  const fixed = Afrihelp.fixWrongProductPackage(
    'Please select your DSL package, then open Usage.',
    'Fibre'
  );
  assert.equal(fixed.changed, true);
  assert.match(fixed.text, /select your package/i);
  assert.doesNotMatch(fixed.text, /DSL package/i);

  const left = Afrihelp.fixWrongProductPackage(
    'Please select your Fibre package, then open Usage.',
    'Fibre'
  );
  assert.equal(left.changed, false);

  const unknown = Afrihelp.fixWrongProductPackage(
    'Please select your DSL package, then open Usage.',
    ''
  );
  assert.equal(unknown.changed, false);
});

test('formatIntentChat redacts and caps without storing raw chat elsewhere', function () {
  const block = Afrihelp.formatIntentChat([
    { from: 'client', text: 'My ID is 9001015800088' },
    { from: 'you', text: 'Thanks, checking' },
    { from: 'client', text: 'Thank you' }
  ], 600);
  assert.match(block, /Client:/);
  assert.match(block, /Agent:/);
  assert.doesNotMatch(block, /9001015800088/);
});
