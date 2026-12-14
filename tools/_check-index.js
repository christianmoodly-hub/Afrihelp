const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const sandbox = { console, URL };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
['extension/lib/chunk.js', 'extension/lib/retrieve.js'].forEach(function (file) {
  const full = path.join(root, file);
  vm.runInContext(fs.readFileSync(full, 'utf8'), sandbox, { filename: full });
});
const Afrihelp = sandbox.Afrihelp;
const index = JSON.parse(fs.readFileSync(path.join(root, 'extension/knowledge/index.json'), 'utf8'));
const stat = fs.statSync(path.join(root, 'extension/knowledge/index.json'));
console.log('bytes', stat.size, 'chunks', index.chunks.length, 'fetchedAt', index.fetchedAt);
const titles = {};
index.chunks.forEach(function (chunk) { titles[chunk.title] = (titles[chunk.title] || 0) + 1; });
console.log('articles', Object.keys(titles).length);
console.log('untitled', index.chunks.filter(function (chunk) { return chunk.title === 'Untitled'; }).map(function (chunk) { return chunk.url + ' ' + chunk.section; }));
const products = {};
index.chunks.forEach(function (chunk) { products[chunk.product || '(none)'] = (products[chunk.product || '(none)'] || 0) + 1; });
console.log(products);
const routers = {};
index.chunks.forEach(function (chunk) { if (chunk.router) routers[chunk.router] = (routers[chunk.router] || 0) + 1; });
console.log(routers);
const video = index.chunks.filter(function (chunk) { return chunk.text === 'steps in video'; }).length;
console.log('video chunks', video);

function show(label, query, options) {
  const hits = Afrihelp.retrieve(index.chunks, query, options || { limit: 8 });
  console.log('\n' + label);
  hits.forEach(function (hit) {
    console.log(hit.score.toFixed(2), hit.product, hit.title);
  });
  if (options && options.steps) {
    const steps = Afrihelp.stepsForReply(query, hits);
    console.log('steps', steps.length, steps[0] || '');
  }
}
const all = Afrihelp.retrieve(index.chunks, 'Openserve client, new router, no internet', { limit: 200 });
['fibre connection', 'pppoe username', 'log into a router'].forEach(function (needle) {
  const at = all.findIndex(function (hit) { return hit.title.toLowerCase().includes(needle); });
  console.log('rank', needle, at < 0 ? 'missing in top 40' : (at + 1), at < 0 ? '' : all[at].score.toFixed(2) + ' ' + all[at].title);
});
show('openserve', 'Openserve client, new router, no internet');
show('never', 'I have never logged into my router', { limit: 8, steps: true });
show('hosting', 'How do I set up hosting for my website?', { limit: 8 });
show('fibre', 'My fibre line will not come online', { limit: 8 });
