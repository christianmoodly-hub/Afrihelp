const path = require('node:path');
const { loadAfrihelp, root } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/chat.js',
  'extension/lib/prompt.js',
  'extension/lib/ollama.js'
].map(function (file) { return path.join(root, file); }));

const SENTENCE = 'The client says the fibre line is down at the house and wants the next step. ';
const TARGETS = { solving: 900, opening: 330 };

function argValue(flag) {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag && args[i + 1]) return args[i + 1];
  }
  return '';
}

function argList(flag) {
  const args = process.argv.slice(2);
  const values = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag && args[i + 1]) values.push(args[i + 1]);
  }
  return values;
}

function pad(value, width) {
  var text = String(value);
  while (text.length < width) text += ' ';
  return text;
}

function buildText(label, repeats) {
  var header = 'Stage: ' + label + '\nRules: Give the next step from the source and show empathy.\nChat:\nClient: ';
  return header + SENTENCE.repeat(Math.max(1, repeats));
}

function guessRepeats(target) {
  var systemTokens = Math.round(Afrihelp.SYSTEM_PROMPT.length / 4) + 20;
  var sentenceTokens = Math.max(8, Math.round(SENTENCE.length / 4));
  return Math.max(1, Math.round((target - systemTokens) / sentenceTokens));
}

function threadSettings(model, thread, predict) {
  var settings = {
    model: model,
    num_ctx: 4096,
    temperature: 0,
    keep_alive: '30m',
    num_predict: predict
  };
  if (thread !== '' && thread != null) settings.num_thread = Number(thread);
  return settings;
}

async function measure(model, thread, prompt) {
  var started = Date.now();
  var firstAt = 0;
  var result = await Afrihelp.callOllama(Object.assign({
    onDelta: function () {
      if (!firstAt) firstAt = Date.now();
    }
  }, threadSettings(model, thread, 24)), Afrihelp.SYSTEM_PROMPT, prompt);
  var timings = result.timings || {};
  return {
    threads: thread === '' || thread == null ? 'unset' : String(thread),
    promptRate: timings.prompt_tokens_per_s || 0,
    evalRate: timings.eval_tokens_per_s || 0,
    promptCount: timings.prompt_eval_count || 0,
    first: firstAt ? Math.round((firstAt - started) / 10) / 100 : null
  };
}

async function sizedPrompt(model, label, target) {
  var repeats = guessRepeats(target);
  var text = buildText(label, repeats);
  var warm = await measure(model, '', text);
  var actual = warm.promptCount || 0;
  if (actual && Math.abs(actual - target) / target > 0.12) {
    repeats = Math.max(1, Math.round(repeats * target / actual));
    text = buildText(label, repeats);
    warm = await measure(model, '', text);
    actual = warm.promptCount || actual;
  }
  return { text: text, tokens: actual };
}

function printTable(title, rows) {
  console.log('\n' + title);
  console.log(pad('threads', 10) + pad('prompt tokens/s', 18) + pad('eval tokens/s', 16) + 'seconds to first token');
  rows.forEach(function (row) {
    console.log(pad(row.threads, 10) + pad(row.promptRate, 18) + pad(row.evalRate, 16) + (row.first == null ? 'n/a' : row.first + 's'));
  });
}

function fastest(rows) {
  var buckets = {};
  rows.forEach(function (row) {
    if (row.first == null) return;
    if (!buckets[row.threads]) buckets[row.threads] = [];
    buckets[row.threads].push(row.first);
  });
  var best = '';
  var bestMean = Infinity;
  Object.keys(buckets).forEach(function (key) {
    var values = buckets[key];
    var mean = values.reduce(function (sum, value) { return sum + value; }, 0) / values.length;
    if (mean < bestMean) {
      bestMean = mean;
      best = key;
    }
  });
  return { threads: best, mean: Math.round(bestMean * 100) / 100 };
}

async function main() {
  var model = argValue('--model') || process.env.OLLAMA_MODEL || 'llama3.2';
  var only = (argValue('--only') || '').toLowerCase();
  var requested = argList('--threads');
  var threads = requested.length ? requested.map(function (value) {
    return value === 'unset' ? '' : value;
  }) : ['', '4', '6', '8', '10', '12'];
  var labels = ['solving', 'opening'].filter(function (label) { return !only || label === only; });
  if (!labels.length) {
    console.error('Use --only solving or --only opening');
    process.exitCode = 1;
    return;
  }
  console.log('Model:', model);
  var prompts = {};
  var rows = [];
  var failed = 0;
  for (var p = 0; p < labels.length; p++) {
    var label = labels[p];
    console.log('\nWarm-up:', label);
    try {
      prompts[label] = await sizedPrompt(model, label, TARGETS[label]);
    } catch (error) {
      console.error('Warm-up failed:', error && error.message ? error.message : error);
      process.exitCode = 1;
      return;
    }
    console.log(label + ' prompt:', prompts[label].tokens, 'tokens (target ' + TARGETS[label] + ')');
    var table = [];
    for (var t = 0; t < threads.length; t++) {
      try {
        var row = await measure(model, threads[t], prompts[label].text);
        row.prompt = label;
        table.push(row);
        rows.push(row);
      } catch (error) {
        failed += 1;
        console.error(label, threads[t] || 'unset', error && error.message ? error.message : error);
      }
    }
    printTable(label, table);
  }
  var winner = fastest(rows);
  if (winner.threads) console.log('\nFastest thread count: ' + winner.threads + ' (mean first token ' + winner.mean + 's)');
  else console.log('\nFastest thread count: none');
  if (failed) process.exitCode = 1;
}

main().catch(function (error) {
  console.error(error && error.message ? error.message : error);
  process.exitCode = 1;
});
