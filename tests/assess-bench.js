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

function pad(value, width) {
  var text = String(value == null ? '' : value);
  while (text.length < width) text += ' ';
  return text;
}

async function main() {
  var model = argValue('--model') || 'llama3.2';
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
  var groupMs = { opening: [], troubleshooting: [], closing: [] };

  console.log('Assess bench · model ' + model + ' · ' + cases.length + ' cases');
  console.log('');

  for (var i = 0; i < cases.length; i++) {
    var fixture = cases[i];
    var started = Date.now();
    var result = await Afrihelp.assessChat({
      messages: fixture.messages || [],
      model: model,
      num_ctx: 4096,
      temperature: 0,
      keep_alive: '30m',
      accountVerified: !!fixture.accountVerified,
      cancelHint: !!fixture.cancelHint,
      mojoLink: fixture.mojoLink || null,
      mojoLinkStatus: fixture.mojoLink ? 'matched' : ''
    });
    var elapsed = Date.now() - started;
    var byId = {};
    (result.items || []).forEach(function (item) { byId[item.id] = item.verdict; });

    ['opening', 'troubleshooting', 'closing'].forEach(function (group) {
      var timings = result.groupTimings && result.groupTimings[group];
      if (timings && timings.total_seconds != null) groupMs[group].push(Number(timings.total_seconds) || 0);
    });

    var expected = fixture.expected || {};
    var ids = Object.keys(expected);
    var agrees = 0;
    var details = [];
    ids.forEach(function (id) {
      if (!itemStats[id]) itemStats[id] = { agree: 0, total: 0 };
      itemStats[id].total += 1;
      var got = byId[id] || '(none)';
      var want = expected[id];
      var ok = got === want;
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
  console.log('Group timing (Ollama total_seconds averages when present)');
  Object.keys(groupMs).forEach(function (group) {
    var list = groupMs[group];
    if (!list.length) {
      console.log(pad(group, 20) + 'n/a');
      return;
    }
    var avg = list.reduce(function (sum, value) { return sum + value; }, 0) / list.length;
    console.log(pad(group, 20) + avg.toFixed(2) + 's avg over ' + list.length + ' timed calls');
  });
}

main().catch(function (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
