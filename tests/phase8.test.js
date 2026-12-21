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
  'extension/lib/baseline.js',
  'extension/lib/procedure.js'
].map(function (file) { return path.join(root, file); }));

const index = JSON.parse(fs.readFileSync(path.join(root, 'extension', 'knowledge', 'index.json'), 'utf8'));
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'tests', 'fixtures', 'fibre-activation-tplink.json'), 'utf8'));
Afrihelp.setStepCorpus(index.chunks);
const routers = Afrihelp.indexRouters(index.chunks);
const setupTitle = 'How to set up your TP-LINK EX511 Fibre Router for a PPPOE connection';
const huaweiWifi = 'How to change your Huawei Fibre routers WiFi name and password';

function hitsFor(through) {
  const parts = Afrihelp.buildQueryParts({
    messages: fixture.messages.slice(0, through),
    product: fixture.product,
    status: fixture.status,
    routers: routers
  });
  return {
    parts: parts,
    hits: Afrihelp.retrieve(index.chunks, parts.text, { product: fixture.product, limit: 5, parts: parts })
  };
}

test('reload keeps a stored bot baseline and expires it after 7 days', function () {
  const now = Date.now();
  let store = Afrihelp.touchBaseline({}, '42', 12, now);
  const kept = Afrihelp.storedBaseline(store, '42', now + 1000);
  assert.equal(kept.n, 12);
  const expired = Afrihelp.storedBaseline(store, '42', now + Afrihelp.BASELINE_MAX_AGE_MS + 1);
  assert.equal(expired, null);
  const decision = Afrihelp.baselineDecision({ stored: kept, outgoingCount: 20, screening: true });
  assert.equal(decision.pending, false);
  assert.equal(decision.baseline, 12);
});

test('first sight of a long chat asks, and screening only pre-selects', function () {
  const decision = Afrihelp.baselineDecision({ outgoingCount: 48, screening: { chip: 'Fibre' } });
  assert.equal(decision.pending, true);
  assert.equal(decision.baseline, null);
  assert.equal(decision.preselect, 'all-ai');
  const quiet = Afrihelp.baselineDecision({ outgoingCount: 0, screening: null });
  assert.equal(quiet.pending, false);
  assert.equal(quiet.baseline, 0);
});

test('unanswered outgoing messages are labelled Agent, never Afrihost AI', function () {
  const messages = fixture.messages.slice(0, 12).map(function (message) {
    return { from: message.from, text: message.text };
  });
  const built = Afrihelp.buildPrompt({ verified: true, messages: messages, product: 'Fibre' });
  assert.equal(built.user.includes('Afrihost AI:'), false);
  assert.equal(built.user.includes('Agent:'), true);
  const digest = Afrihelp.digest(messages.concat(messages).concat(messages), null);
  assert.equal(digest.text.includes('Afrihost AI:'), false);
});

test('fibre activation checkpoints keep the router setup or activation article on top', function () {
  fixture.checkpoints.forEach(function (checkpoint) {
    if (checkpoint.pointerOnly) return;
    const result = hitsFor(checkpoint.through);
    const top = result.hits[0] && result.hits[0].title;
    assert.equal(
      checkpoint.expectTop.indexOf(top) !== -1,
      true,
      checkpoint.id + ' top was ' + top + ' | ' + result.hits.map(function (hit) { return hit.title; }).join(' | ')
    );
    assert.notEqual(top, huaweiWifi);
    assert.match(result.parts.text, /cannot get online|fibre was installed/i);
    if (checkpoint.through >= 9) assert.match(result.parts.hardware, /TP-Link EX511/);
  });
});

test('a brand in a link counts as the index router', function () {
  const found = Afrihelp.mentionedRouters('see https://example.test/tplink-ex511-setup', routers);
  assert.equal(found.indexOf('TP-Link EX511') !== -1, true);
});

test('numbered steps are parsed in code, and a short article is not pinned', function () {
  const steps = Afrihelp.parseNumberedSteps('Intro\n1. Plug in the router.\n2. Wait for the light.\n3. Open the router page.\nDone');
  assert.equal(steps.length, 3);
  assert.equal(Afrihelp.shouldPin({ stage: 'solving', score: 40, steps: steps }), true);
  assert.equal(Afrihelp.shouldPin({ stage: 'solving', score: 40, steps: steps.slice(0, 2) }), false);
  assert.equal(Afrihelp.shouldPin({ stage: 'opening', score: 40, steps: steps }), false);
  const url = (index.chunks.find(function (chunk) { return chunk.title === setupTitle; }) || {}).url;
  assert.ok(Afrihelp.articleSteps(index.chunks, url).length >= 3);
});

test('the TP-Link PPPoE article keeps procedure lists and drops package contents', function () {
  const url = (index.chunks.find(function (chunk) { return chunk.title === setupTitle; }) || {}).url;
  const text = Afrihelp.articleText(index.chunks, url);
  const parts = Afrihelp.parseProcedureLists(text);
  assert.equal(parts.length, 2);
  assert.equal(parts[0].steps.length, 4);
  assert.equal(parts[1].steps.length, 20);
  assert.equal(parts.some(function (part) {
    return part.steps.some(function (step) { return /^\d+\s*x\s/i.test(step); });
  }), false);
  assert.match(parts[0].steps[0], /power supply/i);
  assert.match(parts[1].steps[0], /internet browser/i);
  assert.match(parts[1].steps[19], /complete/i);
  assert.ok(parts[0].label.length <= 40);
  assert.ok(parts[1].label.length <= 40);
});

test('a step place is kept only when it belongs to the parsed lists', function () {
  const parts = [
    { label: 'Connect', steps: ['one', 'two', 'three', 'four'] },
    { label: 'Set up', steps: ['five', 'six', 'seven', 'eight', 'nine'] }
  ];
  function samePlace(got, part, step) {
    assert.equal(got.part, part);
    assert.equal(got.step, step);
  }
  samePlace(Afrihelp.acceptTrackedPlace({ part: 1, step: 4 }, parts, { part: 1, step: 2 }), 1, 4);
  samePlace(Afrihelp.acceptTrackedPlace({ part: 1, step: 0 }, parts, { part: 1, step: 3 }), 1, 3);
  samePlace(Afrihelp.acceptTrackedPlace({ part: 3, step: 1 }, parts, { part: 1, step: 3 }), 1, 3);
  samePlace(Afrihelp.acceptTrackedPlace({ part: 1, step: 2.5 }, parts, { part: 1, step: 3 }), 1, 3);
  samePlace(Afrihelp.acceptTrackedPlace('nope', parts, { part: 1, step: 3 }), 1, 3);
});

test('a one-word generic match stays unknown, and corpus-wide words need two content hits', function () {
  const dlink = 'How to set up a D-Link 825 Fibre Router for a PPPoE connection';
  const url = (index.chunks.find(function (chunk) { return chunk.title === dlink; }) || {}).url;
  const parts = Afrihelp.articleParts(index.chunks, url);
  assert.equal(Afrihelp.matchAgentSteps(parts, [
    { from: 'you', text: 'Thank you for waiting, we can continue' }
  ]), null);
  const hits = Afrihelp.scoreStepQuery(parts, 'Thank you for waiting, we can continue');
  assert.ok(hits[0]);
  assert.ok(hits[0].contentMatches < Afrihelp.STEP_MIN_CONTENT);
  const matched = Afrihelp.matchAgentSteps(parts, [
    { from: 'you', text: 'Enter the PPPoE username and password for the account.' }
  ]);
  assert.equal(matched.part, 1);
  assert.equal(matched.step, 12);
});

test('the agent message sets the step, and a client message does not move it by itself', async function () {
  const url = (index.chunks.find(function (chunk) { return chunk.title === setupTitle; }) || {}).url;
  const parts = Afrihelp.articleParts(index.chunks, url);
  const matched = Afrihelp.matchAgentSteps(parts, [
    { from: 'you', text: 'Please plug the power adapter into the router and then into the wall.' }
  ]);
  assert.equal(matched.part, 1);
  assert.equal(matched.step, 1);
  assert.equal(Afrihelp.matchAgentSteps(parts, [
    { from: 'you', text: 'Hello, how can I help you today?' }
  ]), null);
  const clientOnly = await Afrihelp.followStepPointer({
    parts: parts,
    messages: [{ from: 'client', text: 'Done, the power light is on.' }],
    skipDone: true
  });
  assert.equal(clientOnly.stepKnown, false);
  assert.equal(clientOnly.mechanism, 'unknown');
});

test('a yes answer advances one step, and a copied draft beats the lexical match', async function () {
  const url = (index.chunks.find(function (chunk) { return chunk.title === setupTitle; }) || {}).url;
  const parts = Afrihelp.articleParts(index.chunks, url);
  Afrihelp.callOllama = async function () { return { text: '{"done":"yes"}' }; };
  Afrihelp.structuredFormat = async function (schema) { return schema; };
  const advanced = await Afrihelp.followStepPointer({
    parts: parts,
    messages: [
      { from: 'you', text: 'Please plug the power adapter into the router and then into the wall.' },
      { from: 'client', text: 'Done, the power light is on.' }
    ],
    model: 'llama3.2'
  });
  assert.equal(advanced.part, 1);
  assert.equal(advanced.step, 2);
  assert.equal(advanced.mechanism, 'yes/no advance');
  Afrihelp.callOllama = async function () { return { text: '{"done":"no"}' }; };
  const stayed = await Afrihelp.followStepPointer({
    parts: parts,
    messages: [
      { from: 'you', text: 'Please plug the power adapter into the router and then into the wall.' },
      { from: 'client', text: 'Not working' }
    ],
    model: 'llama3.2'
  });
  assert.equal(stayed.part, 1);
  assert.equal(stayed.step, 1);
  assert.equal(stayed.stepKnown, true);
  const copied = await Afrihelp.followStepPointer({
    parts: parts,
    prior: {
      copiedStep: { part: 2, step: 3 },
      copiedAgentCount: 1,
      part: 1,
      step: 1
    },
    messages: [{ from: 'you', text: 'Please plug the power adapter into the router and then into the wall.' }],
    skipDone: true
  });
  assert.equal(copied.part, 2);
  assert.equal(copied.step, 3);
  assert.equal(copied.mechanism, 'copied draft');
  Afrihelp.callOllama = async function () { return { text: '{"done":"yes"}' }; };
  const photo = await Afrihelp.followStepPointer({
    parts: parts,
    messages: [
      { from: 'you', text: 'Please plug the power adapter into the router and then into the wall.' },
      { from: 'client', text: '[client sent an image]' }
    ],
    model: 'llama3.2'
  });
  assert.equal(photo.part, 1);
  assert.equal(photo.step, 1);
  assert.equal(photo.stepKnown, true);
});

test('manual step buttons move across parts and mark the pin as manual', function () {
  const pin = {
    pinned: true,
    part: 1,
    step: 4,
    stepKnown: true,
    parts: [
      { label: 'Connect', steps: ['one', 'two', 'three', 'four'] },
      { label: 'Set up', steps: ['five', 'six', 'seven'] }
    ]
  };
  const next = Afrihelp.applyProcedureAction(pin, { type: 'move', delta: 1 });
  assert.equal(next.part, 2);
  assert.equal(next.step, 1);
  assert.equal(next.partTotal, 3);
  assert.equal(next.manual, true);
  assert.equal(next.stepKnown, true);
  const back = Afrihelp.applyProcedureAction(next, { type: 'move', delta: -1 });
  assert.equal(back.part, 1);
  assert.equal(back.step, 4);
  assert.equal(back.manual, true);
  const copied = Afrihelp.applyProcedureAction(next, { type: 'copy', agentCount: 2 });
  assert.equal(copied.copiedStep.part, 2);
  assert.equal(copied.copiedStep.step, 1);
});

test('pin, Change, unpin, and a new-topic prompt stay under user control', function () {
  const pinned = { pinned: true, title: setupTitle, url: 'https://help.example.test/setup', step: 4, total: 9, newTopic: true };
  const changed = Afrihelp.applyProcedureAction(pinned, { type: 'change' });
  assert.equal(changed.changeOpen, true);
  assert.equal(changed.pinned, true);
  const picked = Afrihelp.applyProcedureAction(changed, { type: 'pick', url: 'https://help.example.test/other', title: 'Other article' });
  assert.equal(picked.url, 'https://help.example.test/other');
  const kept = Afrihelp.applyProcedureAction(pinned, { type: 'keep' });
  assert.equal(kept.newTopic, false);
  assert.equal(kept.pinned, true);
  const unpinned = Afrihelp.applyProcedureAction(pinned, { type: 'unpin' });
  assert.equal(unpinned.declined, true);
  assert.equal(Afrihelp.applyProcedureAction(pinned, { type: 'clear' }), null);
  assert.equal(Afrihelp.looksLikeNewTopic({
    intent: 'new_question',
    latestHit: { url: 'bill', title: 'Invoice', score: 40 },
    pinnedHit: { url: 'setup', title: setupTitle, score: 30 }
  }), true);
  assert.equal(Afrihelp.looksLikeNewTopic({
    intent: 'thanks',
    latestHit: { url: 'bill', title: 'Invoice', score: 40 },
    pinnedHit: { url: 'setup', title: setupTitle, score: 20 }
  }), false);
  assert.equal(Afrihelp.looksLikeNewTopic({
    intent: 'new_question',
    latestHit: { url: 'setup', title: setupTitle, score: 40 },
    pinnedHit: { url: 'setup', title: setupTitle, score: 30 }
  }), false);
});

test('a pinned draft prompt uses the current step and the next step only', function () {
  const source = Afrihelp.pinnedSource({
    title: setupTitle,
    url: 'https://help.example.test/setup',
    score: 40,
    part: 1,
    step: 2,
    parts: [{
      label: 'Router login',
      steps: ['Plug the router in.', 'Open the router page.', 'Enter the fibre login.', 'Save the settings.']
    }]
  });
  const built = Afrihelp.buildPrompt({
    verified: true,
    product: 'Fibre',
    messages: [
      { from: 'client', text: 'The fibre was installed yesterday and I still cannot get online.' },
      { from: 'you', text: 'The account is verified.' },
      { from: 'client', text: 'The router is plugged in.' }
    ],
    sources: [source]
  });
  assert.equal(built.stage, 'solving');
  assert.match(built.user, /part 1, step 2 of 4/);
  assert.match(built.user, /Part: Router login/);
  assert.match(built.user, /Current step \(Router login\): Open the router page/);
  assert.match(built.user, /Next step \(Router login\): Enter the fibre login/);
  assert.equal((built.user.match(/Current step \(/g) || []).length, 1);
  assert.equal((built.user.match(/Next step \(/g) || []).length, 1);
  assert.equal(built.user.includes('Current step: Save the settings.'), false);
  assert.equal(built.user.includes('Next step: Save the settings.'), false);
  assert.match(built.user, /Do not paste the rest of the procedure/);
});

test('the router-model question is added only when the source is router-specific and no router is known', function () {
  const source = {
    kind: 'help',
    title: setupTitle,
    url: 'https://help.example.test/setup',
    router: 'TP-Link EX511',
    score: 40,
    excerpt: '1. Plug the router in.\n2. Open the router page.\n3. Save the settings.'
  };
  const unknown = Afrihelp.buildPrompt({
    verified: true,
    product: 'Fibre',
    askRouterModel: true,
    messages: [
      { from: 'client', text: 'The fibre was installed yesterday and I still cannot get online.' },
      { from: 'client', text: 'The installer left a router but I have not checked the sticker.' }
    ],
    sources: [source]
  });
  assert.match(unknown.user, /type the model name printed on the sticker underneath/);
  assert.match(unknown.user, /Do not ask for a photo/);
  const known = Afrihelp.buildPrompt({
    verified: true,
    product: 'Fibre',
    askRouterModel: false,
    messages: [
      { from: 'client', text: 'The fibre was installed yesterday and I still cannot get online.' },
      { from: 'client', text: 'The sticker says TP-Link EX511.' }
    ],
    sources: [source]
  });
  assert.equal(known.user.includes('sticker underneath'), false);
});
