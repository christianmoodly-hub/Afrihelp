'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { createRequire } = require('node:module');

const requireFromExt = createRequire(path.join(__dirname, '../extension/package.json'));
requireFromExt('./lib/redact.js');
requireFromExt('./lib/chat.js');
requireFromExt('./lib/identity.js');
requireFromExt('./readers/afrihostDashboard.js');

const reader = globalThis.Afrihelp.readers.afrihostDashboard;
const fixtureDir = path.join(__dirname, 'fixtures/dashboard');

function load(name, chatId) {
  const html = fs.readFileSync(path.join(fixtureDir, name), 'utf8');
  const url = 'https://whatsapp.afrihost.com/dashboard/#/agent/chats/' + (chatId || '42');
  const dom = new JSDOM(html, { url: url });
  return { doc: dom.window.document, loc: dom.window.location };
}

describe('afrihost dashboard reader', () => {
  it('chat-with-screening: directions, redaction, chatId, screening', async () => {
    const { doc, loc } = load('chat-with-screening.html', '42');
    const result = await reader.readDocument(doc, loc);
    assert.equal(result.ok, true);
    assert.equal(result.reader, 'afrihost-dashboard');
    assert.equal(result.chatId, '42');
    assert.equal(result.title, 'Dashboard chat');
    assert.equal(result.messages.length, 6);
    assert.deepEqual(
      result.messages.map((m) => m.from),
      ['you', 'client', 'client', 'you', 'client', 'you']
    );
    assert.equal(result.screening.chip, 'Slow fibre');
    assert.match(result.screening.summary, /slow fibre/i);
    assert.equal(result.screening.identified, null);
    const text = result.messages.map((m) => m.text).join('\n');
    assert.doesNotMatch(text, /sample\.user@example\.test/);
    assert.match(text, /\[email\]/);
  });

  it('never reads header, sidebar or footer secrets', async () => {
    const { doc, loc } = load('chat-with-screening.html');
    const result = await reader.readDocument(doc, loc);
    const blob = JSON.stringify(result);
    assert.doesNotMatch(blob, /Secret Client Name/);
    assert.doesNotMatch(blob, /0825550199/);
    assert.doesNotMatch(blob, /DRAFT SHOULD NEVER APPEAR/);
    assert.doesNotMatch(blob, /preview leak/);
  });

  it('chat-no-details: empty summary and is-notIdentified', async () => {
    const { doc, loc } = load('chat-no-details.html', '55');
    const result = await reader.readDocument(doc, loc);
    assert.equal(result.ok, true);
    assert.equal(result.chatId, '55');
    assert.equal(result.screening.chip, 'Gave no account details');
    assert.equal(result.screening.summary, '');
    assert.equal(result.screening.identified, false);
    assert.equal(result.screening.facts.length, 1);
  });

  it('chat-no-screening: full live direction pattern', async () => {
    const { doc, loc } = load('chat-no-screening.html', '99');
    const result = await reader.readDocument(doc, loc);
    assert.equal(result.ok, true);
    assert.equal(result.screening, null);
    assert.equal(result.chatId, '99');
    const expected = 'out,in,in,out,in,in,out,out,in,out,in,out,in,in,in,out,in,in,out'
      .split(',')
      .map((token) => (token === 'out' ? 'you' : 'client'));
    assert.equal(result.messages.length, expected.length);
    assert.deepEqual(
      result.messages.map((m) => m.from),
      expected
    );
  });

  it('chat-attachment (unverified image structure): client media becomes image flag', async () => {
    const { doc, loc } = load('chat-attachment.html', '7');
    const result = await reader.readDocument(doc, loc);
    assert.equal(result.ok, true);
    const images = result.messages.filter((m) => m.image);
    assert.equal(images.length, 1);
    assert.equal(images[0].from, 'client');
    assert.equal(images[0].text, '[client sent an image]');
  });

  it('empty-state: no chat open', async () => {
    const { doc, loc } = load('empty-state.html');
    const result = await reader.readDocument(doc, loc);
    assert.equal(result.ok, false);
    assert.match(result.reason, /Open a chat in the dashboard/i);
    assert.equal(result.messages.length, 0);
  });

  it('applyBotBaseline relabels early outgoing as bot', async () => {
    const chat = {
      ok: true,
      messages: [
        { from: 'you', text: 'bot1' },
        { from: 'client', text: 'hi' },
        { from: 'you', text: 'bot2' },
        { from: 'you', text: 'agent hello' }
      ]
    };
    reader.applyBotBaseline(chat, 2);
    assert.deepEqual(
      chat.messages.map((m) => m.from),
      ['bot', 'client', 'bot', 'you']
    );
    assert.equal(chat.botBaseline, 2);
  });

  it('never uses click/focus/dispatchEvent/submit/value= or innerHTML=', async () => {
    const files = [
      path.join(__dirname, '../extension/readers/afrihostDashboard.js'),
      path.join(__dirname, '../extension/content/dashboard.js'),
      path.join(__dirname, '../extension/readers/mojo.js'),
      path.join(__dirname, '../extension/content/mojo.js')
    ];
    const forbidden = [/click\(/, /focus\(/, /dispatchEvent\(/, /submit\(/, /\.value\s*=/, /innerHTML\s*=/];
    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8');
      for (const re of forbidden) {
        assert.equal(re.test(src), false, `${path.basename(file)} matched ${re}`);
      }
    }
  });
});
