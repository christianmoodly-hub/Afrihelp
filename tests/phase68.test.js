'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadAfrihelp, root } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/ollama.js',
  'extension/lib/intent.js',
  'extension/lib/assess.js'
]);

test('finished after an answer becomes thanks, not sign-off', function () {
  assert.equal(Afrihelp.gatedIntent('gave_answer', 'finished'), 'thanks');
  assert.equal(Afrihelp.gatedIntent('offered_more_help', 'finished'), 'finished');
  assert.equal(Afrihelp.gatedIntent('offered_more_help', 'thanks'), 'finished');
  assert.equal(Afrihelp.gatedIntent('still_working', 'finished'), 'new_question');
  assert.equal(Afrihelp.draftStageForIntent('thanks'), 'anything-else');
  assert.equal(Afrihelp.draftStageForIntent('finished'), 'sign-off');
});

test('intent bench has acknowledgement cases and no not_fixed class', function () {
  const dir = path.join(root, 'tests/intent-cases');
  const files = fs.readdirSync(dir).filter(function (name) { return name.endsWith('.json'); });
  assert.ok(files.length >= 38);
  files.forEach(function (name) {
    const fixture = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    assert.notEqual(fixture.expected, 'not_fixed');
    assert.ok(fixture.expectedStage);
  });
});

test('answer parser maps yes no and unclear', function () {
  assert.equal(Afrihelp.parseAnswerJson('{"answer":"yes"}'), 'yes');
  assert.equal(Afrihelp.parseAnswerJson('{"answer":"no"}'), 'no');
  assert.equal(Afrihelp.parseAnswerJson('{"answer":"unclear"}'), 'unclear');
});

test('salutation window uses the last agent message only', function () {
  const window = Afrihelp.itemWindow('salutation', [
    { from: 'client', text: 'Hi' },
    { from: 'you', text: 'Hello, how can I help?' },
    { from: 'you', text: 'Please bear with me' },
    { from: 'you', text: 'The line is restored' },
    { from: 'you', text: 'Is there anything else I can help with today?' }
  ]);
  assert.equal(window.messages.length, 1);
  assert.match(window.note, /last message/);
});

test('opposite polarity answers must agree before a model item looks met', function () {
  assert.equal(Afrihelp.combinePolarity('yes', 'no'), 'met');
  assert.equal(Afrihelp.combinePolarity('no', 'yes'), 'missing');
  assert.equal(Afrihelp.combinePolarity('yes', 'yes'), 'unsure');
  assert.equal(Afrihelp.combinePolarity('yes', 'unclear'), 'unsure');
});
