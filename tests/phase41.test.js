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

const index = JSON.parse(fs.readFileSync(path.join(root, 'extension', 'knowledge', 'index.json'), 'utf8'));

function titles(hits) {
  return hits.map(function (hit) { return hit.title; });
}

test('RICA upload chat with Fibre still ranks a RICA/ClientZone article in the top 3', function () {
  const query = Afrihelp.buildQuery({
    product: 'Fibre',
    messages: [
      { from: 'client', text: 'Hi' },
      { from: 'bot', text: 'How can I help?' },
      { from: 'client', text: 'I need to upload my RICA documents in ClientZone' },
      { from: 'bot', text: 'Open My Account and choose RICA upload.' },
      { from: 'client', text: 'Only one document has a green tick' }
    ]
  });
  assert.equal(Afrihelp.hasCrossProductTopic(query), true);
  const hits = Afrihelp.retrieve(index.chunks, query, { product: 'Fibre', limit: 5 });
  const top3 = titles(hits).slice(0, 3);
  assert.equal(top3.some(function (title) { return /rica/i.test(title); }), true, top3.join(' | '));
  assert.doesNotMatch(hits[0].title, /reactivate/i);
  assert.equal(Afrihelp.RELEVANCE_THRESHOLD, 24);
});

test('Openserve new-router regression still ranks the expected setup articles first', function () {
  const fixture = JSON.parse(fs.readFileSync(path.join(root, 'tests', 'fixtures', 'openserve-new-router.json'), 'utf8'));
  const query = Afrihelp.buildQuery({
    messages: fixture.messages,
    status: fixture.status,
    product: fixture.product,
    instruction: fixture.instruction
  });
  const hits = Afrihelp.retrieve(index.chunks, query, { product: fixture.product, limit: 8 });
  const top = titles(hits).slice(0, 5);
  fixture.expectHelpTitles.forEach(function (title) {
    assert.equal(top.includes(title), true, 'missing from top 5: ' + title + ' got ' + top.join(' | '));
  });
});

test('Slow Fibre chat still ranks Slow Fibre Speeds first with product boost', function () {
  const hits = Afrihelp.retrieve(index.chunks, 'my fibre is slow', { product: 'Fibre', limit: 5 });
  assert.match(hits[0].title, /slow fibre speeds/i);
  assert.equal(Afrihelp.isConfident(hits[0].score), true);
});

test('hosting FTP upload still ranks the FileZilla article first', function () {
  const hits = Afrihelp.retrieve(
    index.chunks,
    'how do I upload my website with ftp filezilla',
    { product: 'Hosting', limit: 5 }
  );
  assert.match(hits[0].title, /filezilla/i);
});

test('FileZilla articles are penalised when the query is not about hosting upload', function () {
  const withHosting = Afrihelp.retrieve(
    index.chunks,
    'how do I upload my website with ftp filezilla',
    { limit: 5 }
  );
  const withoutHosting = Afrihelp.retrieve(
    index.chunks,
    'upload rica documents clientzone green tick only one document',
    { limit: 8 }
  );
  assert.match(withHosting[0].title, /filezilla|ftp|publish|website/i);
  assert.equal(
    withoutHosting.some(function (hit) { return /filezilla/i.test(hit.title); }),
    false,
    titles(withoutHosting).join(' | ')
  );
});

test('cross-product topics ignore picker product hard filter', function () {
  assert.equal(Afrihelp.hasCrossProductTopic('upload rica documents in clientzone'), true);
  assert.equal(Afrihelp.hasCrossProductTopic('my fibre is slow'), false);
  const hits = Afrihelp.retrieve(
    index.chunks,
    'upload rica documents clientzone green tick only one document',
    { product: 'Fibre', limit: 3 }
  );
  assert.equal(hits.some(function (hit) { return /rica/i.test(hit.title); }), true);
  assert.equal(hits.some(function (hit) { return hit.product === 'AirMobile' || hit.product === 'ClientZone'; }), true);
});

test('cancel intent: thinking of cancelling my line is true', function () {
  assert.equal(Afrihelp.wantsCancel([{ from: 'client', text: 'I am thinking of cancelling my line' }]), true);
});

test('cancel intent: planning on canceling my service is true', function () {
  assert.equal(Afrihelp.wantsCancel([{ from: 'client', text: 'I am planning on canceling my service' }]), true);
});

test('cancel intent: I want to cancel my fibre is true', function () {
  assert.equal(Afrihelp.wantsCancel([{ from: 'client', text: 'I want to cancel my fibre' }]), true);
});

test('cancel intent: cancelation credit question is false', function () {
  assert.equal(
    Afrihelp.wantsCancel([{ from: 'client', text: 'What is the cancelation credit on my account?' }]),
    false
  );
});

test('cancel intent: the old order was cancelled is false', function () {
  assert.equal(Afrihelp.wantsCancel([{ from: 'client', text: 'the old order was cancelled' }]), false);
});

test('cancel intent: can you cancel the order I made by mistake is false', function () {
  assert.equal(
    Afrihelp.wantsCancel([{ from: 'client', text: 'can you cancel the order I made by mistake' }]),
    false
  );
});
