'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { createRequire } = require('node:module');

const requireFromExt = createRequire(path.join(__dirname, '../extension/package.json'));
requireFromExt('./lib/redact.js');
requireFromExt('./lib/identity.js');
requireFromExt('./readers/mojo.js');

const mojo = globalThis.Afrihelp.mojo;
const fixtureDir = path.join(__dirname, 'fixtures/mojo');

function load(name) {
  const html = fs.readFileSync(path.join(fixtureDir, name), 'utf8');
  return new JSDOM(html).window.document;
}

function linesOf(result) {
  return String(result.text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

describe('mojo reader', () => {
  it('activeTabName and readClientStatus', async () => {
    const doc = load('products.html');
    assert.equal(mojo.activeTabName(doc), 'All Products');
    assert.deepEqual(mojo.readClientStatus(doc), ['active', 'active']);
  });

  it('products: right columns, hidden payment skipped, no uid/account, cancelled flagged, cost price never output', async () => {
    const result = await mojo.readMojo(load('products.html'));
    assert.equal(result.ok, true);
    assert.equal(result.kind, 'products');
    const text = result.text;
    assert.match(text, /Fibre/);
    assert.match(text, /Home Fibre 100/);
    assert.match(text, /Active/);
    assert.match(text, /R699\.00/);
    assert.match(text, /since 2024-02-01/);
    assert.match(text, /\[cancelled\]/);
    assert.doesNotMatch(text, /UID-SHOULD-HIDE/);
    assert.doesNotMatch(text, /ACC-SHOULD-HIDE/);
    assert.doesNotMatch(text, /debit order/); // hidden by hide-col-paymentDetail
    assert.doesNotMatch(text, /R42\.00/);
    assert.doesNotMatch(text, /R10\.00/);
    assert.doesNotMatch(text, /Cost Price/i);
    assert.ok(result.count <= 40);
    assert.ok(text.length <= 1200);
  });

  it('products: redacts email, phone and long ID from product name', async () => {
    const text = (await mojo.readMojo(load('products.html'))).text;
    assert.doesNotMatch(text, /sample\.user@example\.test/);
    assert.doesNotMatch(text, /0123456789/);
    assert.doesNotMatch(text, /1111222233334/);
    assert.match(text, /\[email\]/);
    assert.match(text, /\[phone\]/);
    assert.match(text, /\[id\]/);
  });

  it('products-loading: ok false while empty', async () => {
    const result = await mojo.readMojo(load('products-loading.html'));
    assert.equal(result.ok, false);
    assert.match(result.reason, /still loading/i);
  });

  it('account: age analysis row1/row2 pairing, green marker, 5 tx max, row-class flags', async () => {
    const result = await mojo.readMojo(load('account.html'));
    assert.equal(result.ok, true);
    assert.equal(result.kind, 'account');
    const lines = linesOf(result);
    assert.match(lines[0], /Age analysis:/);
    assert.match(lines[0], /Current = R0\.00 \(green\)/);
    assert.match(lines[0], /30 days = R120\.00/);
    assert.match(lines[0], /60 days = R0\.00/);
    assert.equal(lines.length, 6); // age + 5 tx
    assert.match(lines[1], /\[danger\]/);
    assert.match(lines[3], /\[finalized\]/);
    assert.doesNotMatch(result.text, /Invoice should not appear/);
    assert.doesNotMatch(result.text, /ACC-LINK-999|Should Not Appear|agent\.x|REF1/);
  });

  it('payment: debit-order columns only, analysis lines, skip verification and card digits', async () => {
    const result = await mojo.readMojo(load('payment.html'));
    assert.equal(result.ok, true);
    assert.equal(result.kind, 'payment');
    const text = result.text;
    assert.match(text, /debit order/i);
    assert.match(text, /Bank\/Card Bank/);
    assert.match(text, /Frequency Monthly/);
    assert.match(text, /Verified Yes/);
    assert.match(text, /Last successful collection: 2026-02-01/);
    assert.match(text, /Failed attempts this month: 1/);
    assert.doesNotMatch(text, /991122|991123/);
    assert.doesNotMatch(text, /4111111111111111/);
    assert.match(text, /\[card\]/);
    assert.doesNotMatch(text, /OTP-1|Attempts|Visible By/);
    assert.doesNotMatch(text, /ACC-SKIP-111/);
  });

  it('orders: listed fields only, no recipient/waybill/courier numbers, max 3 orders', async () => {
    const result = await mojo.readMojo(load('orders.html'));
    assert.equal(result.ok, true);
    assert.equal(result.kind, 'orders');
    const text = result.text;
    assert.match(text, /Order: Delivered/);
    assert.match(text, /Placed 2026-01-10/);
    assert.match(text, /Courier Example Courier/);
    assert.match(text, /Rica Complete/);
    assert.match(text, /Router Kit/);
    assert.match(text, /Stock In stock/);
    assert.doesNotMatch(text, /Recipient Secret/);
    assert.doesNotMatch(text, /1111222233334/);
    assert.doesNotMatch(text, /sample\.user@example\.test/);
    assert.doesNotMatch(text, /0123456789/);
    assert.doesNotMatch(text, /1 Hidden Road/);
    assert.doesNotMatch(text, /WB-999/);
    assert.doesNotMatch(text, /CN-999/);
    assert.doesNotMatch(text, /SN-HIDE|Should Not Appear Staff|Order History|Device Configuration/);
    assert.ok((text.match(/^Order:/gm) || []).length <= 3);
  });

  it('financial-docs: 5 rows max, no document numbers, skip unlinked', async () => {
    const result = await mojo.readMojo(load('financial-docs.html'));
    assert.equal(result.ok, true);
    assert.equal(result.kind, 'financial-docs');
    const lines = linesOf(result);
    assert.equal(lines.length, 5);
    assert.match(lines[0], /Type Invoice/);
    assert.doesNotMatch(result.text, /INV-1|INV-6|UL-1|Should skip/);
    assert.doesNotMatch(result.text, /ACC-TITLE-777/);
  });

  it('manage-product: listed labels only, missing tolerated, no titles or buttons', async () => {
    const result = await mojo.readMojo(load('manage-product.html'));
    assert.equal(result.ok, true);
    assert.equal(result.kind, 'product-detail');
    const text = result.text;
    assert.match(text, /Product: Home Fibre 100/);
    assert.match(text, /Sign Up Date: 2024-02-01/);
    assert.match(text, /Last Billing Date: 2026-03-01/);
    assert.match(text, /Price: R699\.00/);
    assert.match(text, /Promotional Wallet: R0\.00/);
    assert.match(text, /Group: Fibre hardware/);
    assert.doesNotMatch(text, /^Item:/m);
    assert.doesNotMatch(text, /Serial|SKU|Order:|SN-FAKE-SHOULD-HIDE|SERIAL-SKIP|Suspend|Change Price|Bill Client/);
  });

  it('notes: off by default; when on, up to 8 notes, redacted, 300 cap, info-subtle skipped', async () => {
    const off = await mojo.readMojo(load('notes.html'), { includeNotes: false });
    assert.equal(off.ok, false);

    const on = await mojo.readMojo(load('notes.html'), { includeNotes: true });
    assert.equal(on.ok, true);
    assert.equal(on.kind, 'notes');
    const lines = linesOf(on);
    assert.ok(lines.length >= 3 && lines.length <= 8);
    assert.match(lines[0], /2026-03-09/);
    assert.doesNotMatch(on.text, /agent\.a|agent\.b|agent\.c|agent\.d/);
    assert.doesNotMatch(on.text, /Info row should be skipped/);
    assert.doesNotMatch(on.text, /0123456789|sample\.user@example\.test|1111222233334/);
    assert.match(on.text, /\[email\]|\[phone\]|\[id\]/);
    assert.ok(lines.every((l) => l.length <= 300));
  });

  it('contact and dashboard: ok false, no text', async () => {
    const contact = await mojo.readMojo(load('contact.html'));
    assert.equal(contact.ok, false);
    assert.equal(contact.text, '');
    assert.equal(contact.kind, 'identity');

    const dashboard = await mojo.readMojo(load('dashboard.html'));
    assert.equal(dashboard.ok, false);
    assert.equal(dashboard.text, '');
    assert.match(dashboard.reason, /Open the All Products/i);
  });

  it('carts and interactions: ok false', async () => {
    for (const name of ['carts.html', 'interactions.html']) {
      const result = await mojo.readMojo(load(name));
      assert.equal(result.ok, false, name);
      assert.equal(result.text, '');
    }
  });

  it('never outputs a password, PPPoE password, router password, or one-time secret', async () => {
    const secrets = ['fibre-pass-EXAMPLE-91', 'pppoe-pass-EXAMPLE-17', 'router-pass-EXAMPLE-44', 'otp-EXAMPLE-208811'];
    const detail = await mojo.readMojo(load('product-secrets.html'));
    assert.equal(detail.ok, true);
    const notes = await mojo.readMojo(load('product-secrets.html'), { includeNotes: true });
    const blob = String(detail.text || '') + '\n' + String(notes.text || '');
    secrets.forEach((secret) => {
      assert.equal(blob.includes(secret), false, secret + ' leaked in ' + blob);
    });
    assert.match(detail.text, /Home Fibre 50/);
    const draft = 'I am sending your login details by SMS.';
    secrets.forEach((secret) => assert.equal(draft.includes(secret), false));
    assert.match(draft, /login details by SMS/);
  });

  it('never uses click/focus/dispatchEvent/submit/value= or innerHTML=', async () => {
    const files = [
      path.join(__dirname, '../extension/readers/mojo.js'),
      path.join(__dirname, '../extension/content/mojo.js'),
      path.join(__dirname, '../extension/readers/afrihostDashboard.js'),
      path.join(__dirname, '../extension/content/dashboard.js')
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
