'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadAfrihelp, root } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/chat.js',
  'extension/lib/prompt.js',
  'extension/lib/retrieve.js',
  'extension/lib/search.js',
  'extension/lib/templates.js'
].map(function (file) { return path.join(root, file); }));

function fixture(name) {
  return JSON.parse(fs.readFileSync(path.join(root, 'tests', 'fixtures', name), 'utf8'));
}

test('cancelation credit is not treated as wanting to cancel', function () {
  const messages = [
    { from: 'client', text: 'Hi' },
    { from: 'client', text: 'What is the cancelation credit on my account?' },
    { from: 'client', text: 'Was it from a cancelled order?' }
  ];
  const built = Afrihelp.buildPrompt({ messages: messages, product: 'Fibre' });
  assert.equal(built.cancel, false);
  assert.equal(built.user.includes('The client mentioned cancellation.'), false);
});

test('I want to cancel my fibre is cancel true', function () {
  const built = Afrihelp.buildPrompt({
    messages: [{ from: 'client', text: 'I want to cancel my fibre' }]
  });
  assert.equal(built.cancel, true);
  assert.equal(built.user.includes('The client mentioned cancellation.'), true);
});

test('an old cancel mention outside the last 3 client messages is ignored', function () {
  const messages = [
    { from: 'client', text: 'I want to cancel my fibre' },
    { from: 'you', text: 'May I ask why?' },
    { from: 'client', text: 'Actually never mind' },
    { from: 'client', text: 'My line is slow' },
    { from: 'client', text: 'Can you check the ONT?' },
    { from: 'client', text: 'It has been red all morning' }
  ];
  const built = Afrihelp.buildPrompt({ messages: messages });
  assert.equal(built.cancel, false);
});

test('buildQuery includes recent outgoing instructions', function () {
  const query = Afrihelp.buildQuery({
    product: 'Fibre',
    status: 'RICA pending',
    instruction: 'Ignore this instruction in retrieval',
    messages: [
      { from: 'client', text: 'Hi' },
      { from: 'client', text: 'ok' },
      { from: 'bot', text: 'Please upload your RICA documents in ClientZone under My Account' },
      { from: 'client', text: 'Done' },
      { from: 'you', text: 'Confirm both ticks show on the RICA upload page' }
    ]
  });
  assert.match(query, /RICA|upload|ClientZone/i);
  assert.doesNotMatch(query, /Ignore this instruction/);
});

test('digest summarises long chats under 1400 characters', function () {
  const messages = [];
  for (var i = 0; i < 60; i++) {
    if (i % 2 === 0) messages.push({ from: 'client', text: 'Client update number ' + i + ' about the fibre line and router login.' });
    else messages.push({ from: 'bot', text: 'Afrihost AI reply ' + i + ' asking them to open ClientZone Connectivity.' });
  }
  messages[2] = { from: 'client', text: 'The fibre has been offline since Monday morning at the house.' };
  const dig = Afrihelp.digest(messages, { summary: 'Fibre offline since Monday.' });
  assert.ok(dig.text.length <= 1400);
  assert.match(dig.text, /Problem:/);
  assert.match(dig.text, /Already told to the client:/);
  assert.match(dig.text, /Latest from the client:/);
  assert.match(dig.text, /Recent messages:/);
  assert.match(dig.text, /Fibre offline since Monday/);
});

test('ai-led rica fixture: takeover, no cancel, digest, no ID ask', function () {
  const item = fixture('ai-led-rica-upload.json');
  assert.ok(item.messages.length > 40);
  const built = Afrihelp.buildPrompt(item);
  assert.equal(built.stage, 'takeover');
  assert.equal(built.cancel, false);
  assert.ok(built.digest);
  assert.match(built.user, /You are joining a conversation an automatic assistant started/);
  assert.doesNotMatch(built.user, /The client mentioned cancellation/);
  assert.doesNotMatch(built.user, /Ask for their ID number/);
  const withId = Afrihelp.buildPrompt({
    messages: item.messages.concat([{ from: 'client', text: 'My ID is 9001015800088' }]),
    screening: item.screening,
    product: item.product
  });
  assert.equal(withId.stage, 'takeover');
  assert.doesNotMatch(withId.user, /Ask for their ID number/);

  const afterAgent = Afrihelp.buildPrompt({
    messages: item.messages.concat([{ from: 'you', text: 'Hi, I see the RICA uploads. I am checking them now.' }]),
    verified: true,
    product: item.product,
    screening: item.screening
  });
  assert.equal(afterAgent.stage, 'solving');
});

test('ai-led rica retrieval query prefers upload topic over reactivate', function () {
  const item = fixture('ai-led-rica-upload.json');
  const query = Afrihelp.buildQuery({
    messages: item.messages,
    product: item.product,
    status: ''
  });
  assert.match(query, /RICA|upload|ClientZone/i);
  const chunks = [
    {
      title: 'How to reactivate your Fibre line',
      url: 'https://help.afrihost.com/entry/reactivate-fibre/',
      product: 'Fibre',
      text: 'Reactivate a cancelled fibre line after notice period.'
    },
    {
      title: 'How to upload RICA documents in ClientZone',
      url: 'https://help.afrihost.com/entry/rica-upload/',
      product: 'Fibre',
      text: 'Open ClientZone, go to My Account, choose RICA upload, attach ID and proof of address, wait for both ticks.'
    },
    {
      title: 'Migrate your fibre to a new address',
      url: 'https://help.afrihost.com/entry/migrate-fibre/',
      product: 'Fibre',
      text: 'Start a fibre migration when you move house.'
    }
  ];
  const hits = Afrihelp.retrieve(chunks, query, { product: 'Fibre', limit: 3 });
  assert.ok(hits.length);
  assert.match(hits[0].title, /RICA|upload/i);
  assert.doesNotMatch(hits[0].title, /reactivate|migrate/i);
});
