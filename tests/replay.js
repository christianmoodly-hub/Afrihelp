const fs = require('node:fs');
const path = require('node:path');
const { loadAfrihelp, root } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/chat.js',
  'extension/lib/prompt.js',
  'extension/lib/ollama.js'
].map(function (file) { return path.join(root, file); }));

const settings = {
  model: process.env.OLLAMA_MODEL || 'llama3.2',
  num_ctx: Number(process.env.OLLAMA_NUM_CTX) || 4096,
  temperature: process.env.OLLAMA_TEMPERATURE == null ? 0.3 : Number(process.env.OLLAMA_TEMPERATURE),
  keep_alive: process.env.OLLAMA_KEEP_ALIVE || '30m'
};

function printTimings(timings) {
  timings = timings || {};
  console.log('prompt_eval_count:', timings.prompt_eval_count || 0);
  console.log('prompt_eval_duration:', timings.prompt_eval_duration || 0);
  console.log('eval_count:', timings.eval_count || 0);
  console.log('eval_duration:', timings.eval_duration || 0);
  console.log('prompt tokens/s:', timings.prompt_tokens_per_s || 0);
  console.log('eval tokens/s:', timings.eval_tokens_per_s || 0);
}

async function main() {
  const dir = path.join(root, 'tests', 'fixtures');
  const files = fs.readdirSync(dir).filter(function (name) { return name.endsWith('.json'); }).sort();
  console.log('Model:', settings.model);
  console.log('Fixtures:', files.length);
  let failed = 0;
  for (let i = 0; i < files.length; i++) {
    const item = JSON.parse(fs.readFileSync(path.join(dir, files[i]), 'utf8'));
    const built = Afrihelp.buildPrompt(item);
    console.log('\n=== ' + (item.name || files[i]) + ' ===');
    console.log('stage:', built.stage, '(expected ' + item.expectedStage + ')');
    try {
      const result = await Afrihelp.callOllama(settings, built.system, built.user);
      console.log(Afrihelp.redact(result.text));
      printTimings(result.timings);
    } catch (error) {
      failed += 1;
      console.log('DRAFT FAILED:', error && error.message ? error.message : error);
    }
  }
  if (failed) process.exitCode = 1;
}

main().catch(function (error) {
  console.error(error && error.message ? error.message : error);
  process.exitCode = 1;
});
