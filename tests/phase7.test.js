'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadAfrihelp } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/ollama.js',
  'extension/lib/assess.js'
]);

test('single polarity asks only the positive question', async function () {
  const prompts = [];
  const original = Afrihelp.callOllama;
  Afrihelp.callOllama = async function (settings, system, prompt) {
    prompts.push(String(prompt || ''));
    if (String(prompt).indexOf('cancel or leave') !== -1) return { text: '{"yes":false}', timings: {} };
    return { text: '{"answer":"yes"}', timings: {} };
  };
  try {
    const result = await Afrihelp.assessChat({
      messages: [
        { from: 'client', text: 'Fibre is down', time: '10:00' },
        { from: 'you', text: 'I am sorry about the fibre.', time: '10:01' }
      ],
      model: 'llama3.2',
      polarity: 'single',
      accountVerified: true,
      mojoLink: { via: 'agent' }
    });
    const empathy = result.items.find(function (item) { return item.id === 'empathy'; });
    assert.equal(empathy.verdict, 'met');
    assert.equal(prompts.some(function (prompt) { return prompt.indexOf('Is it true that') !== -1; }), false);
  } finally {
    Afrihelp.callOllama = original;
  }
});

test('double polarity stays the default and needs both answers', async function () {
  const original = Afrihelp.callOllama;
  Afrihelp.callOllama = async function (settings, system, prompt) {
    const text = String(prompt || '');
    if (text.indexOf('cancel or leave') !== -1) return { text: '{"yes":false}', timings: {} };
    if (text.indexOf('Is it true that') !== -1) return { text: '{"answer":"yes"}', timings: {} };
    return { text: '{"answer":"yes"}', timings: {} };
  };
  try {
    const result = await Afrihelp.assessChat({
      messages: [
        { from: 'client', text: 'Fibre is down', time: '10:00' },
        { from: 'you', text: 'I am sorry about the fibre.', time: '10:01' }
      ],
      model: 'llama3.2',
      accountVerified: true,
      mojoLink: { via: 'agent' }
    });
    const empathy = result.items.find(function (item) { return item.id === 'empathy'; });
    assert.equal(empathy.verdict, 'unsure');
  } finally {
    Afrihelp.callOllama = original;
  }
});

test('scorecard progress names the item and the step count', async function () {
  const seen = [];
  const original = Afrihelp.callOllama;
  Afrihelp.callOllama = async function (settings, system, prompt) {
    if (String(prompt).indexOf('cancel or leave') !== -1) return { text: '{"yes":false}', timings: {} };
    return { text: '{"answer":"no"}', timings: {} };
  };
  try {
    await Afrihelp.assessChat({
      messages: [
        { from: 'client', text: 'Fibre is down', time: '10:00' },
        { from: 'you', text: 'Hello', time: '10:01' }
      ],
      model: 'llama3.2',
      polarity: 'single',
      onProgress: function (status) { seen.push(status); }
    });
    assert.match(seen[0], /cancel check \(1 of 9\)/);
    assert.match(seen[1], /\(2 of 9\)/);
  } finally {
    Afrihelp.callOllama = original;
  }
});

test('a cancelled scorecard call stops the run', async function () {
  const controller = new AbortController();
  const original = Afrihelp.callOllama;
  var calls = 0;
  Afrihelp.callOllama = async function (settings) {
    calls += 1;
    if (calls === 2) {
      controller.abort();
      const error = new Error('aborted');
      error.name = 'AbortError';
      throw error;
    }
    if (settings && settings.signal && settings.signal.aborted) {
      const error = new Error('aborted');
      error.name = 'AbortError';
      throw error;
    }
    return { text: '{"yes":false}', timings: {} };
  };
  try {
    await assert.rejects(function () {
      return Afrihelp.assessChat({
        messages: [
          { from: 'client', text: 'Fibre is down', time: '10:00' },
          { from: 'you', text: 'Hello', time: '10:01' }
        ],
        model: 'llama3.2',
        polarity: 'single',
        signal: controller.signal
      });
    }, function (error) {
      return error && error.name === 'AbortError';
    });
    assert.equal(calls, 2);
  } finally {
    Afrihelp.callOllama = original;
  }
});
