const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadAfrihelp, root } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/chat.js',
  'extension/lib/prompt.js',
  'extension/lib/templates.js'
].map(function (file) { return path.join(root, file); }));

function analysed(input) {
  return Afrihelp.analyse(input);
}

test('fixed stages use a template and opening still names the problem', function () {
  assert.equal(Afrihelp.routeFor(analysed({ messages: [{ from: 'client', text: 'Hi' }] })), 'template');
  assert.equal(Afrihelp.routeFor(analysed({ closing: true, messages: [{ from: 'client', text: 'Thanks' }] })), 'template');
  assert.equal(Afrihelp.routeFor(analysed({ messages: [{ from: 'client', text: 'The fibre is down' }] })), 'opening');
  assert.equal(Afrihelp.routeFor(analysed({ verified: true, messages: [{ from: 'client', text: 'The fibre is down' }] })), 'model');
  ['greeting', 'id-received', 'no-id', 'closing', 'signoff', 'thirdParty', 'opening', 'openingContinued'].forEach(function (key) {
    assert.ok(Afrihelp.TEMPLATES[key].length >= 2, key);
    assert.ok(Afrihelp.TEMPLATES[key].length <= 3, key);
  });
});

test('a greeting, a closing, and an ID confirmation need no model wording', function () {
  var greeting = Afrihelp.composeTemplate(analysed({ messages: [{ from: 'client', text: 'Hello' }] }));
  assert.match(greeting, /how can I help/i);
  assert.equal(/\bid number/i.test(greeting), false);

  var closing = Afrihelp.composeTemplate(analysed({ closing: true, messages: [{ from: 'client', text: 'Thanks, that is all' }] }));
  assert.match(closing, /anything else/i);
  assert.equal(/lovely day|take care|good day/i.test(closing), false);

  var confirmed = Afrihelp.composeTemplate(analysed({
    messages: [
      { from: 'you', text: 'Please may I have your ID number?' },
      { from: 'client', text: '8001015009087' }
    ]
  }));
  assert.match(confirmed, /thank/i);
  assert.match(confirmed, /confirm/i);
  assert.equal(/\bid number\?/i.test(confirmed), false);
});

test('no ID and a third-party opening stay on their templates', function () {
  var noId = Afrihelp.composeTemplate(analysed({
    messages: [{ from: 'client', text: "I don't have an ID number" }]
  }));
  assert.match(noId, /phone|email/i);

  var holder = Afrihelp.composeTemplate(analysed({
    messages: [{ from: 'client', text: "The fibre is down and it's on my husband's name" }]
  }));
  assert.match(holder, /account holder/i);
  assert.match(holder, /full name|account number/i);
});

test('an opening fills the problem slot and rejects a bad phrase', function () {
  var opening = Afrihelp.composeTemplate(
    analysed({ messages: [{ from: 'client', text: 'The fibre line is down' }] }),
    'fibre line is down'
  );
  assert.match(opening, /fibre line is down/);
  assert.match(opening, /ID number/);
  assert.equal(Afrihelp.cleanProblemPhrase(''), "the trouble you're having");
  assert.equal(Afrihelp.cleanProblemPhrase('one two three four five six seven eight nine ten eleven'), "the trouble you're having");
  assert.equal(Afrihelp.cleanProblemPhrase('line down since 2024'), "the trouble you're having");
  assert.equal(Afrihelp.cleanProblemPhrase('fibre line is down'), 'fibre line is down');
});

test('asking if there is anything else is separate from the sign-off', function () {
  Afrihelp.TEMPLATES.closing.forEach(function (line) {
    assert.match(line, /anything else/i);
    assert.equal(/lovely day|take care|good day/i.test(line), false);
  });
  Afrihelp.TEMPLATES.signoff.forEach(function (line) {
    assert.match(line, /lovely day|take care|good day/i);
    assert.equal(/anything else/i.test(line), false);
  });
  var signoff = Afrihelp.composeTemplate(analysed({ signoff: true, messages: [{ from: 'client', text: 'No, that is all' }] }));
  assert.match(signoff, /lovely day|take care|good day/i);
  assert.equal(/anything else/i.test(signoff), false);
  assert.equal(Afrihelp.routeFor(analysed({ signoff: true, messages: [{ from: 'client', text: 'No thanks' }] })), 'template');
});

test('an opening does not greet again after the agent has already spoken', function () {
  Afrihelp.TEMPLATES.openingContinued.forEach(function (line) {
    assert.equal(/^(hi|hello)\b/i.test(line), false);
  });
  var continued = Afrihelp.composeTemplate(analysed({
    messages: [
      { from: 'you', text: 'Thanks for waiting, I am looking now.' },
      { from: 'client', text: 'The fibre line is down' }
    ]
  }), 'fibre line is down');
  assert.equal(/^(hi|hello)\b/i.test(continued), false);
  assert.match(continued, /fibre line is down/);
  assert.match(continued, /ID number/);

  var first = Afrihelp.composeTemplate(analysed({
    messages: [{ from: 'client', text: 'The fibre line is down' }]
  }), 'fibre line is down');
  assert.match(first, /^(Hi|Hello)\b/);

  var queued = Afrihelp.composeTemplate(analysed({
    messages: [
      { from: 'you', text: 'Please wait while we connect you to an agent.' },
      { from: 'client', text: 'The fibre line is down' }
    ]
  }), 'fibre line is down');
  assert.match(queued, /^(Hi|Hello)\b/);
});

test('an image greeting says the picture cannot be seen', function () {
  var text = Afrihelp.composeTemplate(analysed({
    messages: [{ from: 'client', text: '[client sent an image]', image: true }]
  }));
  assert.match(text, /image/i);
  assert.match(text, /can't see/i);
});
