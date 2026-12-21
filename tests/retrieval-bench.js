'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { loadAfrihelp, root } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/chat.js',
  'extension/lib/retrieve.js'
].map(function (file) { return path.join(root, file); }));

const index = JSON.parse(fs.readFileSync(path.join(root, 'extension', 'knowledge', 'index.json'), 'utf8'));
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'tests', 'fixtures', 'fibre-activation-tplink.json'), 'utf8'));
const routers = Afrihelp.indexRouters(index.chunks);

fixture.checkpoints.forEach(function (checkpoint) {
  const messages = fixture.messages.slice(0, checkpoint.through);
  const parts = Afrihelp.buildQueryParts({
    messages: messages,
    product: fixture.product,
    status: fixture.status,
    routers: routers
  });
  const hits = Afrihelp.retrieve(index.chunks, parts.text, {
    product: fixture.product,
    limit: 3,
    parts: parts
  });
  console.log('\n' + checkpoint.id + ' (through message ' + checkpoint.through + ')');
  console.log('query: ' + parts.text);
  hits.forEach(function (hit, i) {
    console.log((i + 1) + '. ' + hit.title + '  score=' + hit.score.toFixed(1) + (hit.router ? '  router=' + hit.router : ''));
  });
});
