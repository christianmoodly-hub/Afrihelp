const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { loadAfrihelp, root } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/readers/mojo.js'
].map(function (file) { return path.join(root, file); }));

function loadDoc(name) {
  const html = fs.readFileSync(path.join(root, 'tests', 'fixtures', 'mojo', name), 'utf8');
  return new JSDOM(html).window.document;
}

function lineCount(text) {
  return String(text || '').split('\n').filter(Boolean).length;
}

test('products: columns, hidden payment skipped, no uid/account, cancelled flagged', function () {
  const doc = loadDoc('products.html');
  assert.equal(Afrihelp.mojo.activeTabName(doc), 'All Products');
  const statuses = Afrihelp.mojo.readClientStatus(doc);
  assert.equal(statuses.length, 2);
  assert.equal(statuses[0], 'active');
  assert.equal(statuses[1], 'active');

  const result = Afrihelp.mojo.readMojo(doc);
  assert.equal(result.ok, true);
  assert.equal(result.kind, 'products');
  assert.ok(result.count >= 3);
  assert.match(result.text, /Fibre \| Home Fibre 100 \| Active \| R699\.00 \| since 2024-02-01/);
  assert.match(result.text, /Old Fibre Line \| Cancelled[\s\S]*\[cancelled\]/);
  assert.match(result.text, /^Fibre$/m);
  assert.match(result.text, /^Mobile$/m);
  assert.doesNotMatch(result.text, /UID-|ACC-|debit order|paymentDetail/i);
  assert.doesNotMatch(result.text, /sample\.user@example\.test|0123456789|1111222233334/);
  assert.ok(result.text.length <= 1200);
  assert.ok(result.count <= 40);
});

test('products-loading returns still-loading when the table has no rows', function () {
  const result = Afrihelp.mojo.readMojo(loadDoc('products-loading.html'));
  assert.equal(result.ok, false);
  assert.equal(result.kind, 'products');
  assert.equal(result.reason, 'Mojo is still loading this tab.');
  assert.equal(result.text, '');
});

test('account standing pairs age headers and caps transactions', function () {
  const result = Afrihelp.mojo.readMojo(loadDoc('account.html'));
  assert.equal(result.ok, true);
  assert.equal(result.kind, 'account');
  assert.match(result.text, /Age analysis: Current = R0\.00 \(green\); 30 days = R120\.00; 60 days = R0\.00; 90 days = R0\.00/);
  assert.match(result.text, /\[danger\].*Failed debit/);
  assert.match(result.text, /\[finalized\].*Payment/);
  assert.doesNotMatch(result.text, /Invoice should not appear/);
  const txLines = result.text.split('\n').filter(function (line) { return /\[danger\]|\[finalized\]|Date /.test(line) || /Invoice|Payment|Failed/.test(line); });
  assert.ok(txLines.length <= 6);
  assert.equal(result.text.split('\n').filter(function (line) { return /TX\d/.test(line); }).length, 5);
});

test('notes stay off by default and respect caps when enabled', function () {
  const doc = loadDoc('notes.html');
  const off = Afrihelp.mojo.readMojo(doc, { includeNotes: false });
  assert.equal(off.ok, false);
  assert.equal(off.text, '');

  const on = Afrihelp.mojo.readMojo(doc, { includeNotes: true });
  assert.equal(on.ok, true);
  assert.equal(on.kind, 'notes');
  assert.equal(on.count, 3);
  assert.doesNotMatch(on.text, /Info row should be skipped/);
  assert.doesNotMatch(on.text, /Fourth note should not be included/);
  assert.doesNotMatch(on.text, /sample\.user@example\.test|0123456789|1111222233334/);
  on.text.split('\n').forEach(function (line) {
    const body = line.replace(/^.*? — /, '');
    assert.ok(body.length <= 250, 'note too long: ' + body.length);
  });
});

test('contact and overview return ok:false with no text', function () {
  const contact = Afrihelp.mojo.readMojo(loadDoc('contact.html'));
  assert.equal(contact.ok, false);
  assert.equal(contact.text, '');
  assert.doesNotMatch(contact.reason + contact.text, /Should Not Appear|0123456789|sample\.user@example\.test/);

  const overview = Afrihelp.mojo.readMojo(loadDoc('overview.html'));
  assert.equal(overview.ok, false);
  assert.equal(overview.text, '');
  assert.match(overview.reason, /Open the All Products or Account tab/);
});

test('fixture sensitive values are redacted from product output', function () {
  const result = Afrihelp.mojo.readProducts(loadDoc('products.html'));
  assert.equal(result.ok, true);
  assert.doesNotMatch(result.text, /0123456789/);
  assert.doesNotMatch(result.text, /sample\.user@example\.test/);
  assert.doesNotMatch(result.text, /1111222233334/);
  assert.match(result.text, /\[(?:phone|email|id)\]/i);
});

test('mojo reader and content script never click, focus, submit or write the DOM', function () {
  const files = [
    path.join(root, 'extension', 'readers', 'mojo.js'),
    path.join(root, 'extension', 'content', 'mojo.js')
  ];
  const forbidden = [
    /\.click\s*\(/,
    /\.focus\s*\(/,
    /\.dispatchEvent\s*\(/,
    /\.submit\s*\(/,
    /\.value\s*=/,
    /\.innerHTML\s*=/
  ];
  files.forEach(function (file) {
    const source = fs.readFileSync(file, 'utf8');
    forbidden.forEach(function (pattern) {
      assert.equal(pattern.test(source), false, file + ' matched ' + pattern);
    });
  });
});

test('fixture summary table helper values', function () {
  const rows = [
    ['products.html', true, 'products'],
    ['products-loading.html', false, 'products'],
    ['account.html', true, 'account'],
    ['notes.html', false, 'notes'],
    ['contact.html', false, ''],
    ['overview.html', false, '']
  ];
  rows.forEach(function (row) {
    const result = Afrihelp.mojo.readMojo(loadDoc(row[0]), { includeNotes: false });
    assert.equal(result.ok, row[1], row[0]);
    if (row[1]) assert.equal(result.kind, row[2], row[0]);
    if (!row[1]) assert.equal(lineCount(result.text), 0, row[0]);
  });
  const notesOn = Afrihelp.mojo.readMojo(loadDoc('notes.html'), { includeNotes: true });
  assert.equal(notesOn.ok, true);
  assert.equal(notesOn.count, 3);
});
