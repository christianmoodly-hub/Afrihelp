'use strict';

/**
 * Phase 6.3 — reproduce live bugs against the pre-fix behaviour.
 * These tests document what was wrong before the fixes in this branch.
 * After the fixes land, the companion assertions in phase63.test.js cover the corrected behaviour.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadAfrihelp } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/identity.js',
  'extension/lib/link.js',
  'extension/lib/ollama.js',
  'extension/lib/assess.js',
  'extension/readers/afrihostDashboard.js',
  'extension/readers/whatsappWeb.js'
]);

test('REPRO Mojo: bind with empty chat id stores nothing', function () {
  const store = {};
  const result = Afrihelp.bindChatMojoLink(store, '', 'client-key', 'agent');
  assert.equal(result.ok, false);
  assert.equal(Object.keys(store).length, 0);
  assert.match(result.message || '', /no chat id/i);
});

test('REPRO readers: dashboard has chatId from hash; WhatsApp Web does not', function () {
  assert.equal(
    Afrihelp.readers.afrihostDashboard.chatIdFromLocation({ hash: '#/agent/chats/42' }),
    '42'
  );
  assert.equal(
    Afrihelp.readers.afrihostDashboard.chatIdFromLocation({ hash: '#/other' }),
    ''
  );
  assert.equal(typeof Afrihelp.readers.whatsappWeb.read, 'function');
  // whatsapp-web read() return shape has no chatId field (confirmed by source).
  const src = require('node:fs').readFileSync('extension/readers/whatsappWeb.js', 'utf8');
  assert.equal(/chatId\s*:/.test(src), false);
});

test('REPRO scorecard: met with a real cite passes even when the text is a greeting', function () {
  // Pre-verify bug: validation only checks that An exists, not that it supports the claim.
  const result = Afrihelp.validateModelItems(
    ['salutation'],
    JSON.stringify({
      items: [{ id: 'salutation', verdict: 'met', evidence: 'A2' }]
    }),
    ['A1', 'A2']
  );
  assert.equal(result.ok, true);
  assert.equal(result.items[0].verdict, 'met');
});

test('REPRO scorecard: empty delay cue used to be hard missing; now na when cue is truly missing', function () {
  const missing = Afrihelp.assessPeriodicCheckIn({ verdict: 'missing', evidence: '' }, [
    { id: 'A1', time: '10:00', text: 'Please allow me a moment' },
    { id: 'A2', time: '10:01', text: 'Hello, how may I help?' }
  ]);
  assert.equal(missing.verdict, 'na');
  assert.match(missing.note, /No delay cue/i);

  const unsure = Afrihelp.assessPeriodicCheckIn({ verdict: 'unsure', evidence: '' }, [
    { id: 'A1', time: '10:00', text: 'Please allow me a moment' },
    { id: 'A2', time: '10:01', text: 'Hello, how may I help?' }
  ]);
  assert.equal(unsure.verdict, 'unsure');
});

test('REPRO scorecard: retention missing still counts in summary while list can hide it', function () {
  const summary = Afrihelp.summarizeScorecard([
    { id: 'empathy', verdict: 'missing' },
    { id: 'retention', verdict: 'missing' },
    { id: 'technical_accuracy', verdict: 'manual' }
  ]);
  const labels = summary.missing.map(function (item) { return item.id; });
  assert.ok(labels.indexOf('retention') !== -1);
});
