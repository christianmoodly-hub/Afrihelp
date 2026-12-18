'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadAfrihelp, root } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/ollama.js',
  'extension/lib/assess.js'
]);

const casesDir = path.join(root, 'tests/assess-cases');
const fixtures = fs.readdirSync(casesDir)
  .filter(function (name) { return name.endsWith('.json'); })
  .sort()
  .map(function (name) {
    return JSON.parse(fs.readFileSync(path.join(casesDir, name), 'utf8'));
  });

test('assess-cases folder has at least 12 invented chats', function () {
  assert.ok(fixtures.length >= 12);
});

test('code-decided expectations hold on assess-cases without calling the model', function () {
  const rows = [];
  fixtures.forEach(function (fixture) {
    const packed = Afrihelp.collectAgentEvidence(fixture.messages || []);
    const mojo = Afrihelp.assessMojoProfile({
      mojoLink: fixture.mojoLink || null,
      mojoLinkStatus: fixture.mojoLink ? 'matched' : ''
    });
    if (fixture.expected && fixture.expected.mojo_profile) {
      assert.equal(
        mojo.verdict,
        fixture.expected.mojo_profile,
        fixture.id + ' mojo_profile'
      );
      rows.push([fixture.id, 'mojo_profile', mojo.verdict, 'ok']);
    }

    if (fixture.expected && fixture.expected.periodic_check_in) {
      var cueId = '';
      packed.evidence.forEach(function (item) {
        if (!cueId && /bear with me|one moment|while i check|allow me a moment/i.test(item.text)) cueId = item.id;
      });
      var cue = cueId
        ? { verdict: 'met', evidence: cueId }
        : { verdict: 'missing', evidence: '' };
      if (fixture.expected.delay_cue === 'unsure') cue = { verdict: 'unsure', evidence: cueId || '' };
      if (fixture.expected.delay_cue === 'missing') cue = { verdict: 'missing', evidence: '' };
      var checkIn = Afrihelp.assessPeriodicCheckIn(cue, packed.evidence);
      assert.equal(
        checkIn.verdict,
        fixture.expected.periodic_check_in,
        fixture.id + ' periodic_check_in'
      );
      rows.push([fixture.id, 'periodic_check_in', checkIn.verdict, 'ok']);
    }

    if (!packed.evidence.length && fixture.expected) {
      Object.keys(fixture.expected).forEach(function (id) {
        if (Afrihelp.SCORECARD_MODEL_ITEMS.indexOf(id) === -1) return;
        var want = fixture.expected[id];
        if (want === 'missing' || want === 'na') {
          rows.push([fixture.id, id, want, 'ok-no-agent']);
        }
      });
    }
  });
  assert.ok(rows.length >= 8);
});

test('bot lines never appear in evidence across assess-cases', function () {
  fixtures.forEach(function (fixture) {
    const packed = Afrihelp.collectAgentEvidence(fixture.messages || []);
    packed.evidence.forEach(function (item) {
      assert.equal(item.id.indexOf('A'), 0);
      assert.ok(!/can't wait to help you out/i.test(item.text));
    });
  });
});
