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
const doneFixture = JSON.parse(fs.readFileSync(path.join(root, 'tests', 'step-done.json'), 'utf8'));
const probeFixture = JSON.parse(fs.readFileSync(path.join(root, 'tests', 'step-match-probes.json'), 'utf8'));
Afrihelp.setStepCorpus(index.chunks);
const title = 'How to set up your TP-LINK EX511 Fibre Router for a PPPOE connection';
const url = (index.chunks.find(function (chunk) { return chunk.title === title; }) || {}).url;
const parts = Afrihelp.articleParts(index.chunks, url);
const model = process.env.AFRIHELP_MODEL || 'llama3.2';
const partsByArticle = {};

function partsFor(articleTitle) {
  if (partsByArticle[articleTitle]) return partsByArticle[articleTitle];
  const articleUrl = (index.chunks.find(function (chunk) { return chunk.title === articleTitle; }) || {}).url;
  partsByArticle[articleTitle] = Afrihelp.articleParts(index.chunks, articleUrl);
  return partsByArticle[articleTitle];
}

function sameStep(got, want) {
  return !!(got && want && Number(got.part) === Number(want.part) && Number(got.step) === Number(want.step));
}

function formatPlace(place) {
  if (!place) return 'unknown';
  return 'part ' + place.part + ' step ' + place.step;
}

function lexicalReport() {
  let paraphrased = 0;
  let correct = 0;
  let wrong = 0;
  let labeled = 0;
  const seen = [];
  fixture.messages.forEach(function (message, index) {
    if (!message || (message.from !== 'you' && message.from !== 'agent')) return;
    if (!Object.prototype.hasOwnProperty.call(message, 'expectStep')) return;
    labeled += 1;
    const prefix = fixture.messages.slice(0, index + 1);
    const match = Afrihelp.matchAgentSteps(parts, prefix);
    const want = message.expectStep;
    if (want) {
      paraphrased += 1;
      if (sameStep(match, want)) correct += 1;
      else if (match) wrong += 1;
    } else if (match) {
      wrong += 1;
    }
    seen.push({
      index: index,
      want: want,
      got: match,
      kind: !want ? (match ? 'wrong' : 'unknown') : (sameStep(match, want) ? 'correct' : (match ? 'wrong' : 'unknown'))
    });
  });
  const accuracy = paraphrased ? correct / paraphrased : 0;
  const wrongRate = labeled ? wrong / labeled : 0;
  const pass = accuracy >= 0.85 && wrongRate < 0.05;
  console.log('Lexical match');
  seen.forEach(function (row) {
    console.log(
      'agent ' + row.index +
      ': expected ' + formatPlace(row.want) +
      ', got ' + formatPlace(row.got) +
      ', ' + row.kind
    );
  });
  console.log(
    'lexical accuracy ' + correct + '/' + paraphrased +
    ' (' + Math.round(accuracy * 100) + '%), wrong ' + wrong + '/' + labeled +
    ' (' + Math.round(wrongRate * 100) + '%), ' + (pass ? 'PASS' : 'FAIL')
  );
  return pass;
}

function probeReport() {
  let stepGiving = 0;
  let matched = 0;
  let wrong = 0;
  let chatty = 0;
  let chattyUnknown = 0;
  console.log('Cross-article probes');
  probeFixture.cases.forEach(function (item) {
    const articleParts = partsFor(item.article);
    const got = Afrihelp.matchAgentSteps(articleParts, [{ from: 'you', text: item.text }]);
    const want = item.expectStep;
    let kind = 'unknown';
    if (want) {
      stepGiving += 1;
      if (sameStep(got, want)) {
        matched += 1;
        kind = 'correct';
      } else if (got) {
        wrong += 1;
        kind = 'wrong';
      }
    } else {
      chatty += 1;
      if (got) {
        wrong += 1;
        kind = 'wrong';
      } else {
        chattyUnknown += 1;
        kind = 'unknown';
      }
    }
    console.log(
      item.id +
      ': expected ' + formatPlace(want) +
      ', got ' + formatPlace(got) +
      ', ' + kind
    );
  });
  const stepRate = stepGiving ? matched / stepGiving : 0;
  const pass = wrong === 0 && stepRate >= 0.75;
  console.log(
    'probe step matches ' + matched + '/' + stepGiving +
    ' (' + Math.round(stepRate * 100) + '%), wrong matches ' + wrong +
    ', chatty unknown ' + chattyUnknown + '/' + chatty +
    ', ' + (pass ? 'PASS' : 'FAIL')
  );
  return pass;
}

async function doneReport() {
  let correct = 0;
  let forbiddenYes = 0;
  for (const item of doneFixture.cases) {
    const asked = await Afrihelp.askStepDone({
      stepText: item.step,
      reply: item.reply,
      model: model,
      num_ctx: 4096,
      keep_alive: '2m'
    });
    const ok = item.expect.indexOf(asked.done) !== -1;
    if (ok) correct += 1;
    if (item.forbidYes && asked.done === 'yes') forbiddenYes += 1;
    console.log(
      item.id + ': expected ' + item.expect.join('/') +
      ', got ' + asked.done +
      ', ' + (ok ? 'correct' : 'wrong')
    );
  }
  const accuracy = doneFixture.cases.length ? correct / doneFixture.cases.length : 0;
  const pass = accuracy >= 0.85 && forbiddenYes === 0;
  console.log(
    'yes/no ' + model + ' ' + correct + '/' + doneFixture.cases.length +
    ' (' + Math.round(accuracy * 100) + '%), yes on a clear not-done ' + forbiddenYes +
    ', ' + (pass ? 'PASS' : 'FAIL')
  );
  return pass;
}

async function checkpointReport() {
  let prior = null;
  let failed = 0;
  const byThrough = {};
  fixture.checkpoints.forEach(function (checkpoint) { byThrough[checkpoint.through] = checkpoint; });
  for (let i = 0; i < fixture.messages.length; i++) {
    const prefix = fixture.messages.slice(0, i + 1);
    const tracked = await Afrihelp.followStepPointer({
      parts: parts,
      prior: prior,
      messages: prefix,
      model: model,
      num_ctx: 4096,
      keep_alive: '2m'
    });
    prior = {
      part: tracked.part,
      step: tracked.step,
      stepKnown: tracked.stepKnown,
      mechanism: tracked.mechanism,
      given: tracked.given,
      done: tracked.done,
      judgedClientCount: Afrihelp.clientMessageCount(prefix)
    };
    const checkpoint = byThrough[i + 1];
    if (!checkpoint) continue;
    const want = checkpoint.place;
    const gotKnown = tracked.stepKnown;
    const ok = want ? (gotKnown && sameStep(tracked, want)) : !gotKnown;
    if (!ok) failed += 1;
    console.log(
      checkpoint.id +
      ': expected ' + formatPlace(want) +
      ', got ' + (gotKnown ? formatPlace(tracked) : 'unknown') +
      ', ' + (tracked.mechanism || 'unknown') +
      ', ' + (ok ? 'in range' : 'out of range')
    );
  }
  return failed === 0;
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
  const lexicalPass = lexicalReport();
  const probePass = probeReport();
  const donePass = await doneReport();
  console.log('Checkpoints');
  const checkpointsPass = await checkpointReport();
  if (!lexicalPass || !probePass || !donePass || !checkpointsPass) process.exit(1);
}

main().catch(function (error) {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
});
