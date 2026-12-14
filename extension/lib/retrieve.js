(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var STOP = {
    the: 1, and: 1, for: 1, you: 1, your: 1, this: 1, that: 1, with: 1, have: 1,
    from: 1, what: 1, when: 1, please: 1, client: 1, clients: 1, they: 1, them: 1,
    their: 1, just: 1, can: 1, are: 1, was: 1, but: 1, how: 1, why: 1, its: 1,
    has: 1, had: 1, she: 1, her: 1, his: 1, him: 1, our: 1, out: 1, get: 1, got: 1,
    any: 1, all: 1, into: 1, about: 1, there: 1, been: 1, will: 1, would: 1,
    verified: 1, account: 1, navigate: 1, click: 1, not: 1, the: 1
  };

  var PHRASES = [
    ['log in to router', 'router login'],
    ['no internet', 'not connecting'],
    ['pppoe', 'username and password']
  ];

  var INFER = [
    ['fixed wireless', 'LTE'],
    ['airmobile', 'AirMobile'],
    ['hosting', 'Hosting'],
    ['domains', 'Domains'],
    ['domain', 'Domains'],
    ['fibre', 'Fibre'],
    ['lte', 'LTE'],
    ['voip', 'VoIP'],
    ['dsl', 'DSL']
  ];

  function normalize(value) {
    var text = String(value || '').toLowerCase();
    text = text.replace(/log(?:ged|ging)?\s+into/g, 'log in to');
    text = text.replace(/\blogin\b/g, 'log in');
    text = text.replace(/log in to\s+(?:a|my|the|your)\s+router/g, 'log in to router');
    return text.replace(/\s+/g, ' ').trim();
  }

  function pairExtras(text) {
    var extra = [];
    function add(phrase) {
      if (text.indexOf(phrase) === -1 && extra.indexOf(phrase) === -1) extra.push(phrase);
    }
    var round;
    var blob = text;
    for (round = 0; round < 2; round++) {
      PHRASES.forEach(function (pair) {
        if (blob.indexOf(pair[0]) !== -1) add(pair[1]);
        if (blob.indexOf(pair[1]) !== -1) add(pair[0]);
      });
      blob = text + ' ' + extra.join(' ');
    }
    return extra;
  }

  function expandQuery(value) {
    var text = normalize(value);
    var extra = pairExtras(text);
    function add(phrase) {
      if (text.indexOf(phrase) === -1 && extra.indexOf(phrase) === -1) extra.push(phrase);
    }
    var blob = text + ' ' + extra.join(' ');
    if (/\bopenserve\b|\bvodacom\b/.test(blob) && /\brouter\b|\binternet\b|\bconnect/.test(blob)) add('pppoe');
    blob = text + ' ' + extra.join(' ');
    if (/\brouter\b/.test(blob) && /no internet|not connecting/.test(blob)) add('log in to router');
    pairExtras(text + ' ' + extra.join(' ')).forEach(add);
    return (text + (extra.length ? ' ' + extra.join(' ') : '')).replace(/\s+/g, ' ').trim();
  }

  function expandDocument(value) {
    var text = normalize(value);
    var extra = pairExtras(text);
    return (text + (extra.length ? ' ' + extra.join(' ') : '')).replace(/\s+/g, ' ').trim();
  }

  function tokenize(value) {
    return String(value || '').split(/[^a-z0-9]+/).filter(function (word) {
      return word.length > 2 && !STOP[word];
    });
  }

  function inferProduct(query) {
    var text = String(query || '').toLowerCase();
    var found = [];
    INFER.forEach(function (pair) {
      var name = pair[1];
      if (text.indexOf(pair[0]) === -1) return;
      if (found.indexOf(name) === -1) found.push(name);
    });
    return found.length === 1 ? found[0] : '';
  }

  function wantedProduct(query, options) {
    options = options || {};
    if (options.product) return String(options.product);
    return inferProduct(query);
  }

  function prepareKnowledge(chunks) {
    var list = (chunks || []).map(function (chunk, index) {
      var title = chunk.title || '';
      var router = chunk.router || '';
      var expandedTitle = normalize(title + ' ' + router);
      var bodyTokens = tokenize(expandDocument(title + ' ' + router + ' ' + (chunk.product || '') + ' ' + (chunk.text || '')));
      var titleTokens = tokenize(expandedTitle);
      return {
        chunk: chunk,
        index: index,
        bodyTokens: bodyTokens,
        titleTokens: titleTokens,
        expandedTitle: expandedTitle,
        length: bodyTokens.length || 1
      };
    });
    var df = {};
    var total = 0;
    list.forEach(function (doc) {
      total += doc.length;
      var seen = {};
      doc.bodyTokens.forEach(function (token) {
        if (seen[token]) return;
        seen[token] = 1;
        df[token] = (df[token] || 0) + 1;
      });
    });
    return {
      docs: list,
      df: df,
      avgdl: list.length ? total / list.length : 1,
      n: list.length
    };
  }

  function idf(index, token) {
    var n = index.n || 0;
    var docs = index.df[token] || 0;
    return Math.log(1 + (n - docs + 0.5) / (docs + 0.5));
  }

  function bm25(index, doc, weightedTokens) {
    var tf = {};
    doc.bodyTokens.forEach(function (token) { tf[token] = (tf[token] || 0) + 1; });
    var k1 = 1.2;
    var b = 0.75;
    var score = 0;
    weightedTokens.forEach(function (item) {
      var freq = tf[item.token] || 0;
      if (!freq) return;
      var weight = idf(index, item.token) * item.weight;
      var norm = freq * (k1 + 1) / (freq + k1 * (1 - b + b * doc.length / index.avgdl));
      score += weight * norm;
    });
    return score;
  }

  function titleBoost(index, doc, queryTokens, originalText, expandedText) {
    var present = {};
    doc.titleTokens.forEach(function (token) { present[token] = 1; });
    var score = 0;
    queryTokens.forEach(function (token) {
      if (present[token]) score += 3 * idf(index, token);
    });
    PHRASES.forEach(function (pair) {
      var titleHit = pair.some(function (phrase) { return doc.expandedTitle.indexOf(phrase) !== -1; });
      var queryHit = pair.some(function (phrase) { return originalText.indexOf(phrase) !== -1; });
      if (titleHit && queryHit) score += 8;
    });
    if (expandedText.indexOf('username and password') !== -1 && doc.expandedTitle.indexOf('username and password') !== -1) {
      score += 10;
    }
    return score;
  }

  function retrieve(indexOrChunks, query, options) {
    options = options || {};
    var index = indexOrChunks && indexOrChunks.docs ? indexOrChunks : prepareKnowledge(indexOrChunks || []);
    var limit = options.limit || 8;
    var product = wantedProduct(query, options).toLowerCase();
    var originalText = normalize(query);
    var expandedText = expandQuery(query);
    var originalTokens = tokenize(originalText);
    var expandedTokens = tokenize(expandedText);
    var weighted = [];
    var seenToken = {};
    originalTokens.forEach(function (token) {
      seenToken[token] = 1;
      weighted.push({ token: token, weight: 1 });
    });
    expandedTokens.forEach(function (token) {
      if (seenToken[token]) return;
      seenToken[token] = 1;
      weighted.push({ token: token, weight: 0.45 });
    });
    if (!weighted.length) return [];
    var namedModel = /ws5200|ws7100|ax3|ex511|\b825\b|huawei|tp-?link|d-?link/i.test(query);
    var ranked = [];
    index.docs.forEach(function (doc) {
      var chunkProduct = String(doc.chunk.product || '');
      if (product && chunkProduct.toLowerCase() !== product) return;
      var score = bm25(index, doc, weighted) + titleBoost(index, doc, originalTokens, originalText, expandedText);
      if (!namedModel && doc.chunk.router) score *= 0.55;
      if (score <= 0) return;
      ranked.push({
        title: doc.chunk.title,
        url: doc.chunk.url,
        product: doc.chunk.product,
        router: doc.chunk.router || '',
        section: doc.chunk.section,
        text: doc.chunk.text,
        fetchedAt: doc.chunk.fetchedAt || '',
        videoOnly: !!doc.chunk.videoOnly,
        score: score
      });
    });
    var bestByUrl = {};
    ranked.forEach(function (hit) {
      var key = hit.url || hit.title;
      if (!bestByUrl[key] || hit.score > bestByUrl[key].score) bestByUrl[key] = hit;
    });
    ranked = Object.keys(bestByUrl).map(function (key) { return bestByUrl[key]; });
    ranked.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return String(a.title).localeCompare(String(b.title));
    });
    return ranked.slice(0, limit);
  }

  function neverLoggedIn(query) {
    return /never\s+logged\s+into|never\s+log(?:ged)?\s+in|have\s+not\s+logged|haven't\s+logged|not\s+logged\s+into/i.test(String(query || ''));
  }

  function firstTimeStep(text) {
    var match = String(text || '').match(/if you are setting up your router for the first time[^.]{0,220}\./i);
    return match ? match[0].replace(/\s+/g, ' ').trim() : '';
  }

  function numberedSteps(text) {
    return String(text || '').split('\n').map(function (line) {
      var match = line.match(/^\s*\d+\.\s+(.+)/);
      return match ? match[1].trim() : '';
    }).filter(Boolean);
  }

  function stepsForReply(query, hits) {
    if (neverLoggedIn(query)) {
      var i;
      for (i = 0; i < (hits || []).length; i++) {
        var step = firstTimeStep(hits[i].text);
        if (step) return [step];
      }
    }
    var top = (hits || [])[0];
    return top ? numberedSteps(top.text) : [];
  }

  root.Afrihelp.expandQuery = expandQuery;
  root.Afrihelp.prepareKnowledge = prepareKnowledge;
  root.Afrihelp.retrieve = retrieve;
  root.Afrihelp.stepsForReply = stepsForReply;
  root.Afrihelp.inferProduct = inferProduct;
})(typeof globalThis !== 'undefined' ? globalThis : this);
