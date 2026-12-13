const fs = require('node:fs');
const path = require('node:path');
const { loadAfrihelp, root } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/chat.js',
  'extension/lib/prompt.js',
  'extension/lib/templates.js',
  'extension/lib/ollama.js'
].map(function (file) { return path.join(root, file); }));

const settings = {
  model: process.env.OLLAMA_MODEL || 'llama3.2',
  num_ctx: Number(process.env.OLLAMA_NUM_CTX) || 4096,
  temperature: process.env.OLLAMA_TEMPERATURE == null ? 0.3 : Number(process.env.OLLAMA_TEMPERATURE),
  keep_alive: process.env.OLLAMA_KEEP_ALIVE || '30m',
  num_predict: Number(process.env.OLLAMA_NUM_PREDICT) || 140
};

function onlyArg() {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--only' && args[i + 1]) return String(args[i + 1]).toLowerCase();
  }
  return '';
}

function matches(file, item, only) {
  if (!only) return true;
  const name = String(item.name || '').toLowerCase();
  const base = file.replace(/\.json$/i, '').toLowerCase();
  return name === only || base === only;
}

function printTimings(timings) {
  timings = timings || {};
  console.log('prompt_eval_count:', timings.prompt_eval_count || 0);
  console.log('prompt_eval_duration:', timings.prompt_eval_duration || 0);
  console.log('eval_count:', timings.eval_count || 0);
  console.log('eval_duration:', timings.eval_duration || 0);
  console.log('prompt tokens/s:', timings.prompt_tokens_per_s || 0);
  console.log('eval tokens/s:', timings.eval_tokens_per_s || 0);
  console.log('total seconds:', timings.total_seconds || 0);
}

function pad(value, width) {
  var text = String(value);
  while (text.length < width) text += ' ';
  return text;
}

async function draftOne(item) {
  const analysis = Afrihelp.analyse(item);
  const route = Afrihelp.routeFor(analysis);
  if (route === 'template') {
    return {
      kind: 'template',
      text: Afrihelp.composeTemplate(analysis),
      timings: { total_seconds: 0, eval_tokens_per_s: 0 }
    };
  }
  if (route === 'opening') {
    const phrase = await Afrihelp.callOllama(
      Object.assign({ num_predict: 16, allowEmpty: true }, settings),
      'Name the client problem in 3 to 8 plain words. Reply with the phrase only.',
      'Client messages:\n' + (analysis.promptMessages || []).filter(function (message) {
        return message.from === 'client';
      }).slice(-4).map(function (message) { return message.text; }).join('\n')
    );
    return {
      kind: 'model',
      text: Afrihelp.composeTemplate(analysis, Afrihelp.cleanProblemPhrase(phrase.text)),
      timings: phrase.timings
    };
  }
  const built = Afrihelp.buildPrompt(item);
  const result = await Afrihelp.callOllama(settings, built.system, built.user);
  return { kind: 'model', text: result.text, timings: result.timings };
}

async function main() {
  const only = onlyArg();
  const dir = path.join(root, 'tests', 'fixtures');
  const files = fs.readdirSync(dir).filter(function (name) { return name.endsWith('.json'); }).sort();
  const chosen = [];
  files.forEach(function (file) {
    const item = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    if (matches(file, item, only)) chosen.push({ file: file, item: item });
  });
  if (!chosen.length) {
    console.error('No fixture matched --only ' + only);
    console.error('Fixtures: ' + files.map(function (file) { return file.replace(/\.json$/i, ''); }).join(', '));
    process.exitCode = 1;
    return;
  }
  console.log('Model:', settings.model);
  console.log('Fixtures:', chosen.length);
  const rows = [];
  let failed = 0;
  for (let i = 0; i < chosen.length; i++) {
    const item = chosen[i].item;
    const label = item.name || chosen[i].file;
    console.log('\n=== ' + label + ' ===');
    try {
      const result = await draftOne(item);
      console.log(result.kind + ':', Afrihelp.redact(result.text));
      if (result.kind === 'model') printTimings(result.timings);
      rows.push({
        fixture: label,
        kind: result.kind,
        seconds: (result.timings && result.timings.total_seconds) || 0,
        rate: result.kind === 'template' ? 'n/a' : ((result.timings && result.timings.eval_tokens_per_s) || 0)
      });
    } catch (error) {
      failed += 1;
      console.log('DRAFT FAILED:', error && error.message ? error.message : error);
      rows.push({ fixture: label, kind: 'failed', seconds: 0, rate: 'n/a' });
    }
  }
  console.log('\nfixture                      kind      seconds  tokens/s');
  rows.forEach(function (row) {
    console.log(pad(row.fixture, 28) + ' ' + pad(row.kind, 9) + ' ' + pad(row.seconds + 's', 8) + ' ' + row.rate);
  });
  if (failed) process.exitCode = 1;
}

main().catch(function (error) {
  console.error(error && error.message ? error.message : error);
  process.exitCode = 1;
});
