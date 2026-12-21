'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { loadAfrihelp, root } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/chat.js',
  'extension/lib/retrieve.js',
  'extension/lib/ollama.js',
  'extension/lib/procedure.js'
].map(function (file) { return path.join(root, file); }));

const index = JSON.parse(fs.readFileSync(path.join(root, 'extension', 'knowledge', 'index.json'), 'utf8'));
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'tests', 'fixtures', 'fibre-activation-tplink.json'), 'utf8'));
const title = 'How to set up your TP-LINK EX511 Fibre Router for a PPPOE connection';
const url = (index.chunks.find(function (chunk) { return chunk.title === title; }) || {}).url;
const parts = Afrihelp.articleParts(index.chunks, url);
const model = process.env.AFRIHELP_MODEL || 'llama3.2';

function rangesOf(place) {
  if (!place) return [];
  return Array.isArray(place) ? place : [place];
}

function formatExpected(place) {
  const ranges = rangesOf(place);
  if (!ranges.length) return 'none';
  return ranges.map(function (range) {
    return 'part ' + range.part + ' step ' + range.steps[0] + '-' + range.steps[1];
  }).join(' or ');
}

function inRange(got, place) {
  return rangesOf(place).some(function (range) {
    return Number(got.part) === Number(range.part) &&
      Number(got.step) >= Number(range.steps[0]) &&
      Number(got.step) <= Number(range.steps[1]);
  });
}

function formatGot(got) {
  return 'part ' + got.part + ' step ' + got.step;
}

async function main() {
  if (!url || parts.length < 1) {
    console.error('Pinned article parts were not found.');
    process.exit(1);
  }
  console.log('Article: ' + title);
  console.log('Parts: ' + parts.map(function (part, index) {
    return (index + 1) + ':' + part.steps.length;
  }).join(' '));
  console.log('Model: ' + model);
  let previous = { part: 1, step: 1 };
  let pendingBack = null;
  let seenThrough = 0;
  let failed = 0;
  for (const checkpoint of fixture.checkpoints) {
    for (let i = seenThrough; i < checkpoint.through; i++) {
      const message = fixture.messages[i];
      if (!message || message.from !== 'client' || !message.text) continue;
      const tracked = await Afrihelp.trackProcedureStep({
        parts: parts,
        previous: previous,
        pendingBack: pendingBack,
        messages: fixture.messages.slice(0, i + 1),
        model: model,
        num_ctx: 4096,
        keep_alive: '2m'
      });
      previous = { part: tracked.part, step: tracked.step };
      pendingBack = tracked.pendingBack || null;
    }
    seenThrough = checkpoint.through;
    const ok = inRange(previous, checkpoint.place);
    if (!ok) failed += 1;
    console.log(
      checkpoint.id +
      ': expected ' + formatExpected(checkpoint.place) +
      ', got ' + formatGot(previous) +
      ', ' + (ok ? 'in range' : 'out of range')
    );
  }
  if (failed) process.exit(1);
}

main().catch(function (error) {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
});
