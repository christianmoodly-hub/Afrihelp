'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { loadAfrihelp, root } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/ollama.js',
  'extension/lib/intent.js'
]);

const casesDir = path.join(root, 'tests/intent-cases');

function loadCases() {
  return fs.readdirSync(casesDir)
    .filter(function (name) { return name.endsWith('.json'); })
    .sort()
    .map(function (name) {
      return JSON.parse(fs.readFileSync(path.join(casesDir, name), 'utf8'));
    });
}

function argValue(flag) {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag && args[i + 1]) return args[i + 1];
  }
  return '';
}

function hasFlag(flag) {
  return process.argv.slice(2).indexOf(flag) !== -1;
}

function clipRaw(text) {
  var raw = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if (raw.length > 200) return raw.slice(0, 200);
  return raw;
}

function pad(value, width) {
  var text = String(value == null ? '' : value);
  while (text.length < width) text += ' ';
  return text;
}

async function main() {
  var model = argValue('--model') || 'llama3.2';
  var showRaw = hasFlag('--raw');
  if (!Afrihelp.isLocalModel(model)) {
    console.error(Afrihelp.CLOUD_REFUSAL);
    process.exit(2);
  }

  var check = await Afrihelp.checkOllama({ model: model });
  if (!check.ok) {
    console.error(check.message || 'Ollama is not reachable at 127.0.0.1:11434.');
    process.exit(2);
  }
  if (check.selectedKind === 'cloud') {
    console.error(Afrihelp.CLOUD_REFUSAL);
    process.exit(2);
  }
  if (check.selectedKind === 'not-installed') {
    console.error('Model ' + model + ' is not installed locally. Run: ollama pull ' + model);
    process.exit(2);
  }

  var cases = loadCases();
  var agree = 0;
  var agreeStage = 0;
  var wrongSignoff = 0;
  var mildMiss = 0;
  var wrongMiss = 0;
  var agreeA = 0;
  var totalA = 0;
  var agreeB = 0;
  var totalB = 0;
  var parseFailA = 0;
  var parseFailB = 0;
  var byIntent = {};

  console.log('Intent bench · model ' + model + ' · ' + cases.length + ' cases');
  console.log('Scores draft stage first, then step A and step B.');
  console.log('');

  for (var i = 0; i < cases.length; i++) {
    var fixture = cases[i];
    var started = Date.now();
    var result = await Afrihelp.classifyReplyIntent({
      messages: fixture.messages || [],
      stage: 'solving',
      model: model,
      num_ctx: 4096,
      keep_alive: '30m'
    });
    var wantA = fixture.expectedAgentState || '';
    var gotA = result.agentState || '(none)';
    var aOk = !wantA || gotA === wantA;
    if (wantA) {
      totalA += 1;
      if (aOk) agreeA += 1;
    }
    if (!result.agentState && result.unknown && !result.ranStepB) {
      parseFailA += 1;
      if (showRaw) {
        console.log('  A parse fail · ' + (result.firstParseError || result.parseError || 'unparsed') +
          ' · first: ' + clipRaw(result.firstRaw || result.raw));
        if (result.retries) {
          console.log('  A retry fail · ' + (result.parseError || 'unparsed') +
            ' · retry: ' + clipRaw(result.raw));
        }
      }
    }
    var elapsed = Date.now() - started;
    var got = result.intent || '(none)';
    var want = fixture.expected;
    var ok = got === want;
    if (ok) agree += 1;
    if (!byIntent[want]) byIntent[want] = { agree: 0, total: 0 };
    byIntent[want].total += 1;
    if (ok) byIntent[want].agree += 1;

    var gotStage = Afrihelp.draftStageForIntent(result.unknown ? null : result.intent);
    var wantStage = fixture.expectedStage || Afrihelp.draftStageForIntent(want);
    var stageOk = gotStage === wantStage;
    if (stageOk) agreeStage += 1;
    else if (wantStage === 'solving' && gotStage === 'anything-else') mildMiss += 1;
    else wrongMiss += 1;
    if (gotStage === 'sign-off' && wantStage !== 'sign-off') wrongSignoff += 1;

    var bNote = 'B skipped';
    if (result.ranStepB) {
      if (fixture.expectStepB !== false) {
        totalB += 1;
        var bGot = result.stepBIntent || got;
        if (bGot === want) agreeB += 1;
        bNote = bGot === want ? 'B ok' : 'B want ' + want;
      } else {
        bNote = 'B ran';
      }
      if (result.fallback) {
        parseFailB += 1;
        if (showRaw) {
          console.log('  B parse fail · ' + (result.parseError || result.firstParseError || 'unparsed') +
            ' · raw: ' + clipRaw(result.raw || result.firstRaw));
        }
      }
    } else if (fixture.expectStepB) {
      totalB += 1;
      bNote = 'B missing';
    }

    console.log(
      pad(fixture.id, 28) +
      pad(gotStage, 14) +
      pad(stageOk ? 'stage ok' : 'want ' + wantStage, 18) +
      pad('A ' + gotA, 32) +
      pad(wantA ? (aOk ? 'A ok' : 'A want ' + wantA) : 'A n/a', 28) +
      pad(got, 14) +
      pad(ok ? 'ok' : 'want ' + want, 16) +
      pad(bNote, 16) +
      elapsed + 'ms'
    );
  }

  console.log('');
  console.log('Stage agreement: ' + agreeStage + '/' + cases.length);
  console.log('Wrong sign-offs: ' + wrongSignoff);
  console.log('Mild-direction misses: ' + mildMiss);
  console.log('Wrong-direction misses: ' + wrongMiss);
  console.log('Final intent agreement: ' + agree + '/' + cases.length);
  console.log('Step A agreement: ' + agreeA + '/' + totalA);
  console.log('Step B agreement: ' + agreeB + '/' + totalB);
  console.log('Step A parse failures: ' + parseFailA);
  console.log('Step B parse failures: ' + parseFailB);
  Object.keys(byIntent).sort().forEach(function (intent) {
    var row = byIntent[intent];
    console.log(pad(intent, 16) + row.agree + '/' + row.total);
  });

  var stageRate = cases.length ? (agreeStage / cases.length) : 0;
  var parseFails = parseFailA + parseFailB;
  console.log((stageRate >= 0.85 ? 'PASS' : 'FAIL') + ' stage agreement at least 85%');
  console.log((wrongSignoff === 0 ? 'PASS' : 'FAIL') + ' zero wrong sign-offs');
  console.log((parseFails === 0 ? 'PASS' : 'FAIL') + ' 0 parse failures');
}

main().catch(function (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
