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
const steps = Afrihelp.articleSteps(index.chunks, url);
const model = process.env.AFRIHELP_MODEL || 'llama3.2';

async function main() {
  if (!url || steps.length < 3) {
    console.error('Pinned article steps were not found.');
    process.exit(1);
  }
  console.log('Article: ' + title);
  console.log('Steps: ' + steps.length);
  console.log('Model: ' + model);
  let previous = 1;
  let failed = 0;
  for (const checkpoint of fixture.checkpoints) {
    const messages = fixture.messages.slice(0, checkpoint.through);
    const tracked = await Afrihelp.trackProcedureStep({
      steps: steps,
      previous: previous,
      messages: messages,
      model: model,
      num_ctx: 4096,
      keep_alive: '2m'
    });
    const expect = checkpoint.step;
    const ok = !expect || (tracked.step >= expect[0] && tracked.step <= expect[1]);
    if (!ok) failed += 1;
    console.log(
      checkpoint.id +
      ': step ' + tracked.step + ' of ' + steps.length +
      (expect ? ' (expected ' + expect[0] + '-' + expect[1] + ')' : '') +
      (tracked.ok ? '' : ' [kept previous]') +
      (ok ? '' : ' FAIL')
    );
    previous = tracked.step;
  }
  if (failed) process.exit(1);
}

main().catch(function (error) {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
});
