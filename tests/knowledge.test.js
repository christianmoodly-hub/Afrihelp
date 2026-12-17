const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadAfrihelp, root } = require('./loadAfrihelp');

const Afrihelp = loadAfrihelp([
  'extension/lib/redact.js',
  'extension/lib/chat.js',
  'extension/lib/prompt.js',
  'extension/lib/chunk.js',
  'extension/lib/retrieve.js',
  'extension/lib/search.js'
].map(function (file) { return path.join(root, file); }));

function fixture(name) {
  return fs.readFileSync(path.join(root, 'tests', 'fixtures', 'help', name), 'utf8');
}

function words(count, seed) {
  const out = [];
  for (let i = 0; i < count; i++) out.push(seed + i);
  return out.join(' ');
}

function numbered(text) {
  return String(text || '').split('\n').filter(function (line) { return /^\d+\.\s/.test(line); });
}

test('a step list split by images stays one chunk, and the next heading stays another', function () {
  const chunks = Afrihelp.chunkArticle(fixture('pppoe-password.html'), {
    url: 'https://help.afrihost.com/entry/where-do-i-get-my-pppoe-username-and-password/',
    product: 'DSL',
    fetchedAt: '2026-12-14T00:00:00.000Z'
  });
  const steps = chunks.filter(function (chunk) { return chunk.text.includes('Reset Password'); });
  assert.equal(steps.length, 1);
  assert.equal(steps[0].text.includes('Log into'), true);
  assert.ok(numbered(steps[0].text).length >= 8);
  chunks.forEach(function (chunk) {
    assert.equal(chunk.title, 'Where do I get my PPPoE username and password');
    assert.equal(chunk.url, 'https://help.afrihost.com/entry/where-do-i-get-my-pppoe-username-and-password/');
  });
});

test('login steps stay together and the reset steps stay in their own chunk', function () {
  const chunks = Afrihelp.chunkArticle(fixture('log-into-router.html'), {
    url: 'https://help.afrihost.com/entry/how-to-log-into-a-router/',
    product: 'DSL'
  });
  const login = chunks.find(function (chunk) { return chunk.text.includes('Connect to the router via WiFi'); });
  const reset = chunks.find(function (chunk) { return chunk.text.includes('paper clip'); });
  assert.ok(login);
  assert.ok(reset);
  assert.equal(login.text.includes('Enter your routers IP address'), true);
  assert.equal(login.text.includes('paper clip'), false);
  assert.equal(reset.text.includes('Connect to the router via WiFi'), false);
  assert.equal(login.text.includes('first time'), true);
  assert.equal(login.title, 'How to log into a router');
  assert.equal(login.url, 'https://help.afrihost.com/entry/how-to-log-into-a-router/');
});

test('prose can split on paragraphs and a long step list cannot', function () {
  const html = '<h1>Long article</h1>' +
    [1, 2, 3, 4, 5, 6].map(function (n) { return '<p>' + words(50, 'para' + n + 'x') + '</p>'; }).join('') +
    '<h2>First procedure</h2>' +
    '<ul><li>Alpha ' + words(30, 'alpha') + '</li></ul>' +
    '<ul><li>Beta ' + words(30, 'beta') + '</li><li>Gamma ' + words(30, 'gamma') + '</li></ul>' +
    '<h2>Second procedure</h2>' +
    '<ol><li>One</li><li>Two</li><li>Three</li><li>Four</li></ol>';
  const chunks = Afrihelp.chunkArticle(html, {
    url: 'https://help.afrihost.com/entry/long-article/',
    product: 'Fibre'
  });
  const prose = chunks.filter(function (chunk) { return chunk.section === 'Introduction'; });
  assert.ok(prose.length >= 2);
  const first = chunks.find(function (chunk) { return chunk.text.includes('Alpha'); });
  const second = chunks.find(function (chunk) { return chunk.text.includes('One'); });
  assert.equal(first.text.includes('Beta'), true);
  assert.equal(first.text.includes('Gamma'), true);
  assert.equal(first.text.includes('\n1. '), true);
  assert.equal(numbered(second.text).length, 4);
  assert.equal(first.text.includes('One'), false);
});

test('video-only content is marked and written steps are kept beside a video', function () {
  const only = Afrihelp.chunkArticle(
    '<h1 class="scroll-heading">How to watch the restart</h1><p>Watch the video.</p><div id="video"><div class="video-thumbnail-container"><p>How to watch the restart</p></div></div>',
    { url: 'https://help.afrihost.com/entry/watch-restart/', product: 'Fibre' }
  );
  assert.equal(only.length, 1);
  assert.equal(only[0].text, 'steps in video');
  assert.equal(only[0].title, 'How to watch the restart');
  assert.equal(only[0].url, 'https://help.afrihost.com/entry/watch-restart/');

  const mixed = Afrihelp.chunkArticle(fixture('prepaid-fibre.html'), {
    url: 'https://help.afrihost.com/entry/how-to-sign-up-for-prepaid-fibre/',
    product: 'Fibre'
  });
  const video = mixed.filter(function (chunk) { return chunk.text === 'steps in video'; });
  const steps = mixed.find(function (chunk) { return chunk.text.includes('Navigate to the'); });
  assert.equal(video.length, 1);
  assert.ok(steps);
  assert.equal(steps.text.includes('Complete My Order'), true);
  assert.equal(steps.text === 'steps in video', false);
});

test('router models and products come from the title and topic', function () {
  assert.equal(Afrihelp.routerModel('How to set up your Huawei WS5200 Fibre Router for a PPPoE connection'), 'Huawei WS5200');
  assert.equal(Afrihelp.routerModel('How to set up your Huawei AX3 WS7100 V2 FOR PPPoE connection'), 'Huawei AX3 WS7100');
  assert.equal(Afrihelp.routerModel('How to set up your TP-LINK EX511 Fibre Router for a PPPOE connection'), 'TP-Link EX511');
  assert.equal(Afrihelp.routerModel('How to set up a D-Link 825 Fibre Router for a PPPoE connection'), 'D-Link 825');
  assert.equal(Afrihelp.routerModel('How to log into a router'), '');
  assert.equal(Afrihelp.productForTopic('fibre-broadband'), 'Fibre');
  assert.equal(Afrihelp.productForTopic('fixed-wireless-internet'), 'LTE');
  assert.equal(Afrihelp.productForTopic('voip'), 'VoIP');
  assert.equal(Afrihelp.productForTopic('domains-and-hosting', 'How to set up hosting'), 'Hosting');
  assert.equal(Afrihelp.productForTopic('domains-and-hosting', 'How to transfer a domain'), 'Domains');
  const chunk = Afrihelp.chunkArticle('<h1>How to set up your TP-LINK EX511 Fibre Router for a PPPOE connection</h1><p>Use the PPPoE username.</p>', {
    url: 'https://help.afrihost.com/entry/ex511/',
    product: 'Fibre'
  })[0];
  assert.equal(chunk.router, 'TP-Link EX511');
  assert.equal(chunk.product, 'Fibre');
});

test('public entry links are kept and the dev CMS is ignored', function () {
  const html = fixture('openserve-setup.html') +
    '<a href="https://www-dev-cms.afrihost.com/graphql">cms</a>' +
    '<a href="/entry/how-to-log-into-a-router#video">video</a>';
  const links = Afrihelp.helpLinks(html);
  assert.equal(links.entries.includes('https://help.afrihost.com/entry/how-to-set-up-your-huawei-ws5200-fibre-router-for-a-pppoe-connection/'), true);
  assert.equal(links.entries.includes('https://help.afrihost.com/entry/how-to-set-up-a-d-link-825-fibre-router-for-a-pppoe-connection/'), true);
  assert.equal(links.entries.includes('https://help.afrihost.com/entry/how-to-log-into-a-router/'), true);
  assert.equal(links.entries.some(function (url) { return url.includes('dev-cms') || url.includes('graphql'); }), false);
  assert.equal(new Set(links.entries).size, links.entries.length);
});

test('robots.txt is checked and requests wait at least one second', function () {
  assert.equal(Afrihelp.FETCH_GAP_MS >= 1000, true);
  assert.equal(Afrihelp.gapWait(0, 5000), 0);
  assert.equal(Afrihelp.gapWait(1000, 1200), 800);
  assert.equal(Afrihelp.gapWait(1000, 2500), 0);
  assert.equal(Afrihelp.robotsAllows('/entry/how-to-log-into-a-router/', ''), true);
  assert.equal(Afrihelp.robotsAllows('/entry/how-to-log-into-a-router/', 'User-agent: *\nDisallow: /secret'), true);
  assert.equal(Afrihelp.robotsAllows('/secret/page', 'User-agent: *\nDisallow: /secret'), false);
  const ua = Afrihelp.CRAWL_UA;
  assert.match(ua, /Afrihelp/);
  assert.equal(Afrihelp.robotsAllows('/topic/fibre-broadband/', 'User-agent: *\nDisallow:\n\nUser-agent: ' + ua.split(' ')[0] + '\nDisallow: /topic'), false);
});

test('title matches outrank the same words buried in a long article', function () {
  const buried = Afrihelp.chunkArticle(
    '<h1>General notes</h1><p>pppoe ' + words(180, 'filler') + '</p>',
    { url: 'https://help.afrihost.com/entry/general-notes/', product: 'Fibre' }
  );
  const titled = Afrihelp.chunkArticle(
    '<h1>Where do I get my PPPoE username and password</h1><p>Open ClientZone.</p>',
    { url: 'https://help.afrihost.com/entry/where-do-i-get-my-pppoe-username-and-password/', product: 'DSL' }
  );
  const hits = Afrihelp.retrieve(buried.concat(titled), 'pppoe', { limit: 2 });
  assert.match(hits[0].title, /PPPoE username and password/);
});

function knowledgeChunks() {
  return Afrihelp.chunkArticle(fixture('openserve-setup.html'), {
    url: 'https://help.afrihost.com/entry/how-to-set-up-your-fibre-connection-openserve-and-vodacom/',
    product: 'Fibre'
  }).concat(Afrihelp.chunkArticle(fixture('pppoe-password.html'), {
    url: 'https://help.afrihost.com/entry/where-do-i-get-my-pppoe-username-and-password/',
    product: 'DSL'
  })).concat(Afrihelp.chunkArticle(fixture('log-into-router.html'), {
    url: 'https://help.afrihost.com/entry/how-to-log-into-a-router/',
    product: 'DSL'
  })).concat(Afrihelp.chunkArticle(fixture('prepaid-fibre.html'), {
    url: 'https://help.afrihost.com/entry/how-to-sign-up-for-prepaid-fibre/',
    product: 'Fibre'
  })).concat(Afrihelp.chunkArticle(
    '<h1>How to set up your Huawei AX3 WS7100 Fibre Router for a PPPoE connection</h1><p>Enter the PPPoE username and password on the WAN page.</p>',
    { url: 'https://help.afrihost.com/entry/how-to-set-up-your-huawei-ax3-ws7100-fibre-router-for-pppoe-connection/', product: 'Fibre' }
  )).concat(Afrihelp.chunkArticle(
    '<h1>How to activate your Openserve fibre connection</h1><p>Activation starts once the router is online.</p>',
    { url: 'https://help.afrihost.com/entry/how-to-activate-your-openserve-ttconnect-unifybrfibre-and-vodacom-fibre-connection/', product: 'Fibre' }
  )).concat(Afrihelp.chunkArticle(
    '<h1>How to create a hosting package</h1><ol><li>Open the hosting control panel.</li><li>Choose a package.</li></ol>',
    { url: 'https://help.afrihost.com/entry/how-to-create-a-hosting-package/', product: 'Hosting' }
  )).concat(Afrihelp.chunkArticle(
    '<h1>LTE signal lost</h1><p>The radio is not connecting even when the lights are on.</p>',
    { url: 'https://help.afrihost.com/entry/lte-signal-lost/', product: 'LTE' }
  ));
}

test('an Openserve client with a new router and no internet gets the setup, PPPoE, and login articles', function () {
  const hits = Afrihelp.retrieve(knowledgeChunks(), 'Openserve client, new router, no internet', { limit: 8 });
  const titles = hits.map(function (hit) { return hit.title; });
  assert.equal(titles.some(function (title) { return /set up your fibre connection/i.test(title) && /openserve/i.test(title) && /vodacom/i.test(title); }), true);
  assert.equal(titles.some(function (title) { return /pppoe username and password/i.test(title); }), true);
  assert.equal(titles.some(function (title) { return /log into a router/i.test(title); }), true);
  assert.equal(titles.some(function (title) { return /hosting package/i.test(title); }), false);
});

test('someone who has never logged into the router gets exactly one Wi-Fi step', function () {
  const query = 'I have never logged into my router, please guide me';
  const hits = Afrihelp.retrieve(knowledgeChunks(), query, { limit: 8 });
  const steps = Afrihelp.stepsForReply(query, hits);
  assert.equal(steps.length, 1);
  assert.match(steps[0], /wifi|wi-fi|network cable/i);
  assert.doesNotMatch(steps[0], /paper clip|factory settings|how to set up/i);
  const prompt = Afrihelp.buildPrompt({
    verified: true,
    messages: [{ from: 'client', text: query }],
    sources: [{
      kind: 'help',
      title: 'How to log into a router',
      url: 'https://help.afrihost.com/entry/how-to-log-into-a-router/',
      excerpt: steps[0],
      steps: steps
    }]
  });
  const lines = prompt.user.split('\n').filter(function (line) { return /^\d+\.\s/.test(line); });
  assert.equal(lines.length, 1);
  assert.match(prompt.user, /Give exactly this one step/);
  assert.match(prompt.user, /wifi|wi-fi|network cable/i);
});

test('stepsForReply keeps real numbered steps and drops titles and link lists', function () {
  const hits = [{
    title: 'How to log into a router',
    text: [
      '1. How to set up your Fibre Connection',
      '2. Read this article for easy steps on How to set up your Fibre Connection',
      '3. Connect to the router via WiFi or network cable.',
      '4. Enter your routers IP address in the search bar.'
    ].join('\n')
  }];
  const steps = Afrihelp.stepsForReply('show me the login steps', hits);
  assert.equal(steps.length, 2);
  assert.equal(steps[0], 'Connect to the router via WiFi or network cable.');
  assert.equal(steps[1], 'Enter your routers IP address in the search bar.');
  assert.equal(steps.some(function (step) { return /^how to\b/i.test(step); }), false);
  assert.equal(steps.some(function (step) { return /read this article/i.test(step); }), false);
  const guided = Afrihelp.stepsForReply('guide me, I am not technical', hits);
  assert.equal(guided.length, 1);
  assert.match(guided[0], /wifi|wi-fi|network cable/i);
  const wifiName = Afrihelp.stepsForReply('how do I change my wifi name', hits);
  assert.equal(Afrihelp.needsGuidedSteps('how do I change my wifi name'), false);
  assert.equal(wifiName[0], 'Connect to the router via WiFi or network cable.');
});

test('buildQuery uses the last client messages and status, never the instruction', function () {
  const query = Afrihelp.buildQuery({
    product: 'Fibre',
    status: 'Openserve line active. ID verified.',
    instruction: 'Ask them to open ClientZone hosting first',
    messages: [
      { from: 'client', text: 'Hi' },
      { from: 'client', text: 'thanks' },
      { from: 'client', text: 'There is no internet on the new router' },
      { from: 'client', text: 'I have never logged into my router' },
      { from: 'you', text: 'Please check the PPPoE username on the router' }
    ]
  });
  assert.match(query, /no internet|new router/i);
  assert.match(query, /never log in to router|router login/i);
  assert.match(query, /fibre/i);
  assert.match(query, /openserve/i);
  assert.match(query, /PPPoE|router/i);
  assert.doesNotMatch(query, /Ask them to open ClientZone hosting first/);
  assert.doesNotMatch(query, /\bhi\b|\bthanks\b/i);
});

test('a hosting question does not return fibre articles, and a fibre question does not return hosting ones', function () {
  const chunks = knowledgeChunks().concat(Afrihelp.chunkArticle(
    '<h1>Fibre line password</h1><p>Reset the fibre service password in ClientZone.</p>',
    { url: 'https://help.afrihost.com/entry/fibre-line-password/', product: 'Fibre' }
  ), Afrihelp.chunkArticle(
    '<h1>Hosting password</h1><p>Reset the hosting service password in ClientZone.</p>',
    { url: 'https://help.afrihost.com/entry/hosting-password/', product: 'Hosting' }
  ));
  const hosting = Afrihelp.retrieve(chunks, 'where is my password', { product: 'Hosting', limit: 8 });
  const fibre = Afrihelp.retrieve(chunks, 'where is my password', { product: 'Fibre', limit: 8 });
  assert.ok(hosting.length);
  assert.ok(fibre.length);
  // Picker product still hard-filters when the query is not a cross-product topic.
  assert.equal(hosting.some(function (hit) { return hit.product === 'Fibre'; }), false);
  assert.equal(fibre.some(function (hit) { return hit.product === 'Hosting'; }), false);
  // Query-text product inference only boosts; ranking should still prefer the matching product.
  const asked = Afrihelp.retrieve(chunks, 'How do I set up hosting for my website?', { limit: 8 });
  const line = Afrihelp.retrieve(chunks, 'My fibre line will not come online', { limit: 8 });
  assert.ok(asked.length);
  assert.ok(line.length);
  assert.equal(asked[0].product, 'Hosting');
  assert.equal(line[0].product, 'Fibre');
});

test('the built Help Centre index passes the three acceptance chats', function () {
  const file = path.join(root, 'extension', 'knowledge', 'index.json');
  const index = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(index.chunks.length > 100);
  const openserve = Afrihelp.retrieve(index.chunks, 'Openserve client, new router, no internet', { limit: 8 });
  const titles = openserve.map(function (hit) { return hit.title; });
  assert.equal(titles.some(function (title) { return /set up your fibre connection/i.test(title) && /openserve/i.test(title) && /vodacom/i.test(title); }), true);
  assert.equal(titles.some(function (title) { return /pppoe username and password/i.test(title); }), true);
  assert.equal(titles.some(function (title) { return /log into a router/i.test(title); }), true);
  assert.equal(titles.some(function (title) { return hitProduct(openserve, title) === 'Hosting'; }), false);

  const never = 'I have never logged into my router, guide me';
  const loginHits = Afrihelp.retrieve(index.chunks, never, { limit: 8 });
  const steps = Afrihelp.stepsForReply(never, loginHits);
  assert.equal(steps.length, 1);
  assert.match(steps[0], /wifi|wi-fi|network cable/i);

  const hosting = Afrihelp.retrieve(index.chunks, 'How do I set up hosting for my website?', { limit: 8 });
  const fibre = Afrihelp.retrieve(index.chunks, 'My fibre line will not come online', { limit: 8 });
  assert.ok(hosting.length);
  assert.ok(fibre.length);
  assert.equal(hosting.some(function (hit) { return hit.product === 'Fibre'; }), false);
  assert.equal(fibre.some(function (hit) { return hit.product === 'Hosting'; }), false);
});

test('the Openserve new-router regression chat ranks the setup articles above mesh and hosting', function () {
  const fixture = JSON.parse(fs.readFileSync(path.join(root, 'tests', 'fixtures', 'openserve-new-router.json'), 'utf8'));
  const query = Afrihelp.buildQuery({
    messages: fixture.messages,
    status: fixture.status,
    product: fixture.product,
    instruction: fixture.instruction
  });
  assert.doesNotMatch(query, /hosting|ask them to open/i);

  const index = JSON.parse(fs.readFileSync(path.join(root, 'extension', 'knowledge', 'index.json'), 'utf8'));
  const hits = Afrihelp.retrieve(index.chunks, query, { product: fixture.product, limit: 8 });
  const top = hits.slice(0, 5).map(function (hit) { return hit.title; });
  // Outgoing agent lines about router login can surface PPPoE/login articles beside setup.
  fixture.expectHelpTitles.forEach(function (title) {
    assert.equal(top.includes(title), true, 'missing from top 5: ' + title + ' got ' + top.join(' | '));
  });
  top.slice(0, 3).forEach(function (title) {
    fixture.expectNotAboveHelp.forEach(function (word) {
      assert.equal(new RegExp(word, 'i').test(title), false, 'mesh-like title above expected help: ' + title);
    });
  });
  assert.equal(hits.some(function (hit) { return (fixture.expectNoProducts || []).includes(hit.product); }), false);

  const pack = JSON.parse(fs.readFileSync(path.join(root, 'extension', 'knowledge', 'pack.json'), 'utf8'));
  const notes = Afrihelp.searchEntries(pack.entries, Afrihelp.helpQuery(query), fixture.product);
  assert.equal(notes.some(function (hit) { return hit.entry.product === 'Hosting'; }), false);

  const steps = Afrihelp.stepsForReply(query, hits);
  assert.equal(steps.length, 1);
  assert.match(steps[0], /wifi|wi-fi|network cable/i);
});

test('trainer notes are hard-filtered by product', function () {
  const pack = JSON.parse(fs.readFileSync(path.join(root, 'extension', 'knowledge', 'pack.json'), 'utf8'));
  const fibre = Afrihelp.searchEntries(pack.entries, Afrihelp.helpQuery('cancel fibre notice period fee'), 'Fibre');
  const hosting = Afrihelp.searchEntries(pack.entries, Afrihelp.helpQuery('hosting website package control panel'), 'Hosting');
  assert.ok(fibre.length);
  assert.equal(fibre.some(function (hit) { return hit.entry.product === 'Hosting'; }), false);
  assert.ok(hosting.length);
  assert.equal(hosting.some(function (hit) { return hit.entry.product === 'Fibre'; }), false);
});

test('unrelated trainer notes stay hidden behind the higher relevance bar', function () {
  const pack = JSON.parse(fs.readFileSync(path.join(root, 'extension', 'knowledge', 'pack.json'), 'utf8'));
  const weak = Afrihelp.searchEntries(pack.entries, Afrihelp.helpQuery('please help account'), 'Fibre');
  assert.equal(weak.length, 0);
});

test('confidence queries match the calibrated threshold', function () {
  const index = JSON.parse(fs.readFileSync(path.join(root, 'extension', 'knowledge', 'index.json'), 'utf8'));
  assert.equal(Afrihelp.RELEVANCE_THRESHOLD, 24);

  const weak = Afrihelp.retrieve(index.chunks, "my router password doesn't work and I can't get into the settings page", { limit: 5 });
  assert.ok(weak.length);
  assert.equal(Afrihelp.isConfident(weak[0].score), false);

  const slow = Afrihelp.retrieve(index.chunks, 'my fibre is slow', { product: 'Fibre', limit: 5 });
  assert.match(slow[0].title, /slow fibre speeds/i);
  assert.equal(Afrihelp.isConfident(slow[0].score), true);

  const red = Afrihelp.retrieve(index.chunks, 'red light on the box on the wall', { product: 'Fibre', limit: 5 });
  assert.match(red[0].title, /ont lights and their meanings/i);
  assert.equal(Afrihelp.isConfident(red[0].score), true);

  const wifi = Afrihelp.retrieve(index.chunks, 'how do I change my wifi name', { limit: 5 });
  assert.match(wifi[0].title, /wifi name and password|ssid/i);
  assert.equal(Afrihelp.isConfident(wifi[0].score), true);
  assert.equal(Afrihelp.needsGuidedSteps('how do I change my wifi name'), false);
  const wifiSteps = Afrihelp.stepsForReply('how do I change my wifi name', wifi);
  assert.ok(wifiSteps.length);
  assert.doesNotMatch(wifiSteps[0], /^connect your phone or laptop/i);
});

test('terms pages chunk by clause number and skip provider PDFs', function () {
  const chunks = Afrihelp.chunkTermsPage(fixture('fibre-terms.html'), {
    url: 'https://www.afrihost.com/terms-and-conditions/fibre',
    slug: 'fibre',
    fetchedAt: '2026-12-15T00:00:00.000Z'
  });
  assert.ok(chunks.length >= 4);
  assert.equal(chunks[0].product, 'Fibre');
  assert.match(chunks[0].text, /^1\.1 /);
  assert.equal(chunks.some(function (chunk) { return /\.pdf\b/i.test(chunk.text); }), false);
  assert.equal(chunks.some(function (chunk) { return /scheduled maintenance|installation delay/i.test(chunk.text); }), false);
  assert.equal(chunks.some(function (chunk) { return /^8\.1 /.test(chunk.text) && /notice period/i.test(chunk.text); }), true);

  const index = JSON.parse(fs.readFileSync(path.join(root, 'extension', 'knowledge', 'index.json'), 'utf8'));
  const terms = index.chunks.filter(function (chunk) { return /terms-and-conditions/i.test(chunk.url || ''); });
  assert.ok(terms.length > 100);
  assert.equal(terms.some(function (chunk) { return chunk.product === 'Fibre' && /^8\./.test(chunk.section || chunk.text); }), true);
  assert.equal(terms.some(function (chunk) { return /\.pdf\b/i.test(chunk.text); }), false);
});

function hitProduct(hits, title) {
  const hit = hits.find(function (item) { return item.title === title; });
  return hit ? hit.product : '';
}
