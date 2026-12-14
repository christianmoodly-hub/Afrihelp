import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sandbox = { console: console, URL: URL, AbortController: AbortController };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
['extension/lib/chunk.js'].forEach(function (file) {
  const full = path.join(root, file);
  vm.runInContext(fs.readFileSync(full, 'utf8'), sandbox, { filename: full });
});
const Afrihelp = sandbox.Afrihelp;

const ORIGIN = 'https://help.afrihost.com';
const SEED_TOPICS = [
  'afrihost-mobile',
  'hardware',
  'adsl-and-vdsl',
  'email',
  'fibre-broadband',
  'other-products',
  'voip',
  'domains-and-hosting',
  'fixed-wireless-internet',
  'accounts',
  'network-management',
  'clientzone-app',
  'clientzone',
  'home-network',
  'security'
];

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

let lastFetchAt = 0;

async function politeFetch(url) {
  if (/dev-cms|graphql/i.test(url)) {
    throw new Error('Refusing the dev CMS. Crawl public Help Centre pages only.');
  }
  const wait = Afrihelp.gapWait(lastFetchAt, Date.now(), Afrihelp.FETCH_GAP_MS);
  if (wait) await sleep(wait);
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, 25000);
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': Afrihelp.CRAWL_UA,
        'Accept': 'text/html,application/xhtml+xml'
      }
    });
    lastFetchAt = Date.now();
    return response;
  } finally {
    clearTimeout(timer);
  }
}

function allowed(url, robotsText) {
  const parsed = new URL(url);
  if (parsed.hostname !== 'help.afrihost.com') return false;
  return Afrihelp.robotsAllows(parsed.pathname, robotsText);
}

async function readPage(url, robotsText) {
  if (!allowed(url, robotsText)) {
    console.log('skip (robots)', url);
    return '';
  }
  const response = await politeFetch(url);
  if (!response.ok) {
    console.log('skip', response.status, url);
    return '';
  }
  if (new URL(response.url).hostname !== 'help.afrihost.com') {
    console.log('skip (left help centre)', url);
    return '';
  }
  return response.text();
}

function writeIndex(chunks, fetchedAt) {
  const file = path.join(root, 'extension', 'knowledge', 'index.json');
  const body = JSON.stringify({
    fetchedAt: fetchedAt,
    source: ORIGIN + '/',
    chunks: chunks
  });
  const temp = file + '.tmp';
  fs.writeFileSync(temp, body);
  fs.renameSync(temp, file);
}

const fetchedAt = new Date().toISOString();
const robotsResponse = await politeFetch(ORIGIN + '/robots.txt');
const robotsText = robotsResponse.status === 404 ? '' : await robotsResponse.text();
if (robotsResponse.status !== 404 && !robotsResponse.ok) {
  throw new Error('Could not read robots.txt (' + robotsResponse.status + ').');
}
console.log(robotsText ? 'robots.txt loaded' : 'robots.txt absent; public pages allowed');

let topicUrls = [];
const home = await readPage(ORIGIN + '/', robotsText);
if (home) topicUrls = Afrihelp.helpLinks(home).topics;
if (!topicUrls.length) {
  topicUrls = SEED_TOPICS.map(function (slug) { return ORIGIN + '/topic/' + slug + '/'; });
}
console.log('topics', topicUrls.length);

const entryProduct = new Map();
const entryQueue = [];
const seenEntries = new Set();

function queueEntry(url, product) {
  if (!url || seenEntries.has(url)) return;
  seenEntries.add(url);
  entryQueue.push(url);
  if (product) entryProduct.set(url, product);
}

for (const topicUrl of topicUrls) {
  const html = await readPage(topicUrl, robotsText);
  if (!html) continue;
  const slug = (topicUrl.match(/\/topic\/([^/]+)/) || [])[1] || '';
  const product = Afrihelp.productForTopic(slug, '');
  Afrihelp.helpLinks(html).entries.forEach(function (url) { queueEntry(url, product); });
  console.log('topic', slug, 'entries queued', entryQueue.length);
}

const chunks = [];
let cursor = 0;
while (cursor < entryQueue.length) {
  const url = entryQueue[cursor];
  cursor += 1;
  if (/\/entry\/preview\/?$/.test(url)) continue;
  const html = await readPage(url, robotsText);
  if (!html) continue;
  const discovered = entryProduct.get(url) || '';
  let articleChunks = Afrihelp.chunkArticle(html, {
    url: url,
    product: discovered,
    fetchedAt: fetchedAt
  });
  const title = articleChunks[0] ? articleChunks[0].title : '';
  const topic = Afrihelp.backLinkTopic(html);
  const product = Afrihelp.productForTopic(topic, title) || discovered;
  const router = Afrihelp.routerModel(title);
  Afrihelp.helpLinks(html).entries.forEach(function (link) { queueEntry(link, product); });
  if (!title || title === 'Untitled') continue;
  articleChunks.forEach(function (chunk) {
    chunk.product = product;
    chunk.router = router;
  });
  chunks.push.apply(chunks, articleChunks);
  console.log(cursor + '/' + entryQueue.length, title || url);
  if (cursor % 25 === 0) {
    writeIndex(chunks, fetchedAt);
    console.log('saved', cursor, 'articles,', chunks.length, 'chunks, queue', entryQueue.length);
  }
}

writeIndex(chunks, fetchedAt);
console.log('done', cursor, 'articles,', chunks.length, 'chunks');
