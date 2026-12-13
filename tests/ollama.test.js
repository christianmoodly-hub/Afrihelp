const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadAfrihelp, root } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([path.join(root, 'extension/lib/ollama.js')]);

test('modelInstalled matches the exact name or name:latest only', function () {
  assert.equal(Afrihelp.modelInstalled(['llama3.2'], 'llama3.2'), true);
  assert.equal(Afrihelp.modelInstalled(['llama3.2:latest'], 'llama3.2'), true);
  assert.equal(Afrihelp.modelInstalled(['llama3.2:7b'], 'llama3.2'), false);
  assert.equal(Afrihelp.modelInstalled(['llama3.1:latest'], 'llama3.2'), false);
  assert.equal(Afrihelp.modelInstalled(['llama3.2:latest:extra'], 'llama3.2'), false);
  assert.equal(Afrihelp.modelInstalled(['llama3.2:latest'], ' llama3.2 '), true);
});
