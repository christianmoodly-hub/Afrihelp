'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { root } = require('./loadAfrihelp');

const fetchHolder = { impl: globalThis.fetch };

function loadOllama() {
  const sandbox = {
    console: console,
    get fetch() { return fetchHolder.impl; },
    AbortController: AbortController,
    URL: URL,
    TextDecoder: TextDecoder
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(
    fs.readFileSync(path.join(root, 'extension/lib/ollama.js'), 'utf8'),
    sandbox,
    { filename: 'extension/lib/ollama.js' }
  );
  return sandbox.Afrihelp;
}

const Afrihelp = loadOllama();

test('modelInstalled matches the exact name or name:latest only', function () {
  assert.equal(Afrihelp.modelInstalled(['llama3.2'], 'llama3.2'), true);
  assert.equal(Afrihelp.modelInstalled(['llama3.2:latest'], 'llama3.2'), true);
  assert.equal(Afrihelp.modelInstalled(['llama3.2:7b'], 'llama3.2'), false);
  assert.equal(Afrihelp.modelInstalled(['llama3.1:latest'], 'llama3.2'), false);
  assert.equal(Afrihelp.modelInstalled(['llama3.2:latest:extra'], 'llama3.2'), false);
  assert.equal(Afrihelp.modelInstalled(['llama3.2:latest'], ' llama3.2 '), true);
});

test('isLocalModel accepts local names and sized tag entries', function () {
  assert.equal(Afrihelp.isLocalModel('llama3.2'), true);
  assert.equal(Afrihelp.isLocalModel('llama3.2:latest'), true);
  assert.equal(Afrihelp.isLocalModel({
    name: 'llama3.2:latest',
    model: 'llama3.2:latest',
    size: 2019393189,
    digest: 'a80c4f17acd55265feec403c7a580402535a66b9'
  }), true);
});

test('isLocalModel refuses :cloud and -cloud names', function () {
  assert.equal(Afrihelp.isLocalModel('gemma3:cloud'), false);
  assert.equal(Afrihelp.isLocalModel('foo-cloud'), false);
  assert.equal(Afrihelp.isLocalModel({
    name: 'minimax-m2.5:cloud',
    model: 'minimax-m2.5:cloud',
    size: 0,
    remote_model: 'minimax-m2.5',
    remote_host: 'https://ollama.com'
  }), false);
});

test('isLocalModel refuses tag entries with no size or size 0', function () {
  assert.equal(Afrihelp.isLocalModel({ name: 'ghost', model: 'ghost' }), false);
  assert.equal(Afrihelp.isLocalModel({ name: 'ghost', model: 'ghost', size: 0 }), false);
  assert.equal(Afrihelp.isLocalModel({ name: 'ghost', model: 'ghost', size: '0' }), false);
});

test('isLocalModel refuses remote_host or remote_model fields', function () {
  assert.equal(Afrihelp.isLocalModel({
    name: 'alias',
    model: 'alias',
    size: 100,
    remote_host: 'https://ollama.com'
  }), false);
  assert.equal(Afrihelp.isLocalModel({
    name: 'alias',
    model: 'alias',
    size: 100,
    remote_model: 'upstream'
  }), false);
});

test('classifySelected reports local, cloud, and not-installed', function () {
  const tags = [
    { name: 'llama3.2:latest', model: 'llama3.2:latest', size: 2019393189 },
    {
      name: 'gemma3:cloud',
      model: 'gemma3:cloud',
      size: 0,
      remote_model: 'gemma3',
      remote_host: 'https://ollama.com'
    }
  ];
  assert.equal(Afrihelp.classifySelected('llama3.2', tags), 'local');
  assert.equal(Afrihelp.classifySelected('gemma3:cloud', tags), 'cloud');
  assert.equal(Afrihelp.classifySelected('missing-model', tags), 'not-installed');
});

test('callOllama refuses a cloud model name before posting chat text', async function () {
  const previous = fetchHolder.impl;
  let called = 0;
  fetchHolder.impl = async function () {
    called += 1;
    throw new Error('fetch should not run for a cloud model name');
  };
  try {
    await assert.rejects(
      function () {
        return Afrihelp.callOllama({ model: 'gemma3:cloud' }, 'system', 'Client: hello');
      },
      function (error) {
        assert.equal(error.message, Afrihelp.CLOUD_REFUSAL);
        return true;
      }
    );
    assert.equal(called, 0);
  } finally {
    fetchHolder.impl = previous;
  }
});

test('callOllama refuses a remote_host tag entry before posting chat text', async function () {
  const previous = fetchHolder.impl;
  let chatCalls = 0;
  fetchHolder.impl = async function (url) {
    const href = String(url);
    if (href.indexOf('/api/tags') !== -1) {
      return {
        ok: true,
        status: 200,
        json: async function () {
          return {
            models: [{
              name: 'alias',
              model: 'alias',
              size: 42,
              remote_host: 'https://ollama.com',
              remote_model: 'upstream'
            }]
          };
        }
      };
    }
    if (href.indexOf('/api/chat') !== -1) {
      chatCalls += 1;
      return { ok: true, status: 200, body: null, json: async function () { return {}; } };
    }
    throw new Error('unexpected url ' + href);
  };
  try {
    await assert.rejects(
      function () {
        return Afrihelp.callOllama({ model: 'alias' }, 'system', 'Client: secret chat');
      },
      function (error) {
        assert.equal(error.message, Afrihelp.CLOUD_REFUSAL);
        return true;
      }
    );
    assert.equal(chatCalls, 0);
  } finally {
    fetchHolder.impl = previous;
  }
});

test('checkOllama separates local and cloud models from synthetic /api/tags', async function () {
  const previous = fetchHolder.impl;
  fetchHolder.impl = async function (url) {
    assert.match(String(url), /127\.0\.0\.1:11434\/api\/tags/);
    return {
      ok: true,
      status: 200,
      json: async function () {
        return {
          models: [
            { name: 'llama3.2:latest', model: 'llama3.2:latest', size: 2019393189 },
            {
              name: 'minimax-m2.5:cloud',
              model: 'minimax-m2.5:cloud',
              size: 0,
              remote_model: 'minimax-m2.5',
              remote_host: 'https://ollama.com'
            },
            { name: 'empty-size', model: 'empty-size' }
          ]
        };
      }
    };
  };
  try {
    const cloud = await Afrihelp.checkOllama({ model: 'minimax-m2.5:cloud' });
    assert.equal(cloud.ok, true);
    // Arrays from the VM sandbox are a different realm; compare as plain lists.
    assert.deepEqual(Array.from(cloud.localModels), ['llama3.2:latest']);
    assert.deepEqual(Array.from(cloud.cloudModels), ['minimax-m2.5:cloud', 'empty-size']);
    assert.equal(cloud.selectedKind, 'cloud');
    assert.equal(cloud.modelFound, false);
    assert.equal(cloud.message, Afrihelp.CLOUD_REFUSAL);

    const local = await Afrihelp.checkOllama({ model: 'llama3.2' });
    assert.equal(local.selectedKind, 'local');
    assert.equal(local.modelFound, true);

    const missing = await Afrihelp.checkOllama({ model: 'not-here' });
    assert.equal(missing.selectedKind, 'not-installed');
  } finally {
    fetchHolder.impl = previous;
  }
});

test('extension network allowlist is only localhost and *.afrihost.com', function () {
  const dir = path.join(root, 'extension');
  const files = [];
  function walk(folder) {
    fs.readdirSync(folder, { withFileTypes: true }).forEach(function (entry) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'knowledge') return;
        walk(full);
        return;
      }
      if (/\.(js|html|json|css)$/.test(entry.name)) files.push(full);
    });
  }
  walk(dir);

  function hostAllowed(host) {
    if (host === '127.0.0.1' || host === 'localhost') return true;
    if (host === 'web.whatsapp.com') return true; // tabs.query / content-script match only
    if (host === '*.afrihost.com' || /(^|\.)afrihost\.com$/i.test(host)) return true;
    return false;
  }

  const hosts = new Set();
  const urlRe = /https?:\/\/([^\/"'`\s]+)/gi;

  files.forEach(function (file) {
    const text = fs.readFileSync(file, 'utf8');
    let match;
    urlRe.lastIndex = 0;
    while ((match = urlRe.exec(text))) {
      const host = match[1].split(':')[0].toLowerCase();
      if (!host || host.indexOf('${') !== -1) continue;
      hosts.add(host);
    }
  });

  const forbidden = [];
  hosts.forEach(function (host) {
    if (hostAllowed(host)) return;
    forbidden.push(host);
  });
  assert.deepEqual(forbidden, [], 'unexpected hosts: ' + forbidden.join(', ') + ' from ' + Array.from(hosts).join(', '));
});
