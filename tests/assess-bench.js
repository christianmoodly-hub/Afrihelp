'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { loadAfrihelp, root } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/ollama.js',
  'extension/lib/assess.js'
]);

const casesDir = path.join(root, 'tests/assess-cases');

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
  var polarity = argValue('--polarity') || 'double';
  var showRaw = hasFlag('--raw');
  if (polarity !== 'single' && polarity !== 'double') {
    console.error('Use --polarity single or --polarity double.');
    process.exit(2);
  }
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
  var itemStats = {};
  var falseGreen = {};
  var metCount = {};
  var parseFails = 0;
  var caseTimes = [];
  var languageItems = [
    'empathy', 'delay_cue', 'probing', 'solution', 'first_contact_resolution',
    'further_assistance', 'salutation', 'validate_client_product', 'retention'
  ];

  console.log('Assess bench · model ' + model + ' · polarity ' + polarity + ' · ' + cases.length + ' cases');
  console.log('');

  for (var i = 0; i < cases.length; i++) {
    var fixture = cases[i];
    var started = Date.now();
    var result = await Afrihelp.assessChat({
      messages: fixture.messages || [],
      model: model,
      num_ctx: 4096,
      temperature: 0,
      keep_alive: '2m',
      polarity: polarity,
      accountVerified: !!fixture.accountVerified,
      cancelHint: !!fixture.cancelHint,
      mojoLink: fixture.mojoLink || null,
      mojoLinkStatus: fixture.mojoLink ? 'matched' : ''
    });
    var elapsed = Date.now() - started;
    caseTimes.push(elapsed);
    var byId = {};
    (result.items || []).forEach(function (item) {
      byId[item.id] = item;
      if (item.parseError) parseFails += 1;
    });

    var expected = fixture.expected || {};
    var ids = Object.keys(expected);
    var agrees = 0;
    var details = [];
    ids.forEach(function (id) {
      if (!itemStats[id]) itemStats[id] = { agree: 0, total: 0, unsure: 0, committed: 0, committedRight: 0 };
      if (!falseGreen[id]) falseGreen[id] = 0;
      if (!metCount[id]) metCount[id] = 0;
      itemStats[id].total += 1;
      var gotItem = byId[id] || {};
      var got = gotItem.verdict || '(none)';
      var want = expected[id];
      var ok = got === want;
      if (got === 'unsure') itemStats[id].unsure += 1;
      else {
        itemStats[id].committed += 1;
        if (ok) itemStats[id].committedRight += 1;
      }
      if (got === 'met') metCount[id] += 1;
      if (got === 'met' && (want === 'missing' || want === 'unsure')) falseGreen[id] += 1;
      if (showRaw && (!ok || gotItem.parseError)) {
        console.log('  ' + id + ' · ' + (gotItem.parseError || 'no-parse-error') +
          ' · ' + clipRaw(gotItem.raw));
      }
      if (ok) {
        itemStats[id].agree += 1;
        agrees += 1;
      }
      details.push(id + '=' + got + (ok ? '' : ' (want ' + want + ')'));
    });

    console.log(
      pad(fixture.id, 28) +
      pad(agrees + '/' + ids.length, 8) +
      pad(elapsed + 'ms', 10) +
      details.join('; ')
    );
  }

  console.log('');
  console.log('Agreement by item');
  Object.keys(itemStats).sort().forEach(function (id) {
    var row = itemStats[id];
    console.log(pad(id, 28) + row.agree + '/' + row.total);
  });
  console.log('');
  console.log('Committed accuracy and Not sure rate');
  Object.keys(itemStats).sort().forEach(function (id) {
    var row = itemStats[id];
    var committedRate = row.committed ? row.committedRight / row.committed : null;
    var unsureRate = row.total ? row.unsure / row.total : 0;
    var flag = '';
    if (languageItems.indexOf(id) !== -1) {
      flag = (committedRate != null && committedRate >= 0.85 ? ' PASS' : ' FAIL') + ' committed accuracy at least 85%';
      flag += (unsureRate <= 0.40 ? ' · PASS' : ' · FAIL') + ' Not sure rate at most 40%';
    }
    var committedText = committedRate == null
      ? 'n/a'
      : row.committedRight + '/' + row.committed + ' (' + Math.round(committedRate * 100) + '%)';
    console.log(pad(id, 28) + 'committed ' + committedText +
      ' · Not sure ' + row.unsure + '/' + row.total +
      ' (' + Math.round(unsureRate * 100) + '%)' + flag);
  });
  var greenTotal = 0;
  var metTotal = 0;
  console.log('');
  console.log('False greens (model met, expected missing or unsure)');
  Object.keys(itemStats).sort().forEach(function (id) {
    var greens = falseGreen[id] || 0;
    var mets = metCount[id] || 0;
    greenTotal += greens;
    metTotal += mets;
    var rate = mets ? greens / mets : 0;
    console.log(pad(id, 28) + greens + ' false greens / ' + mets + ' met (' + Math.round(rate * 100) + '%)');
  });
  var overallRate = metTotal ? greenTotal / metTotal : 0;
  console.log('Overall false greens: ' + greenTotal + ' / ' + metTotal + ' met (' + Math.round(overallRate * 100) + '%)');
  var greenOk = overallRate <= 0.10;
  console.log((greenOk ? 'PASS' : 'FAIL') + ' overall false-green rate at most 10%');
  console.log('Parse failures: ' + parseFails);
  console.log((parseFails === 0 ? 'PASS' : 'FAIL') + ' 0 parse failures');
  if (!greenOk || parseFails !== 0) process.exitCode = 1;
  if (caseTimes.length) {
    var avg = caseTimes.reduce(function (sum, value) { return sum + value; }, 0) / caseTimes.length;
    var max = Math.max.apply(null, caseTimes);
    console.log('Scorecard time avg ' + Math.round(avg) + 'ms, max ' + max + 'ms');
    console.log('Time is reported only. It depends on the model chosen.');
  }
}

main().catch(function (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
