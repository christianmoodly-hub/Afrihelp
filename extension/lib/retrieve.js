(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var STOP = {
    the: 1, and: 1, for: 1, you: 1, your: 1, this: 1, that: 1, with: 1, have: 1,
    from: 1, what: 1, when: 1, please: 1, client: 1, clients: 1, they: 1, them: 1,
    their: 1, just: 1, can: 1, are: 1, was: 1, but: 1, how: 1, why: 1, its: 1,
    has: 1, had: 1, she: 1, her: 1, his: 1, him: 1, our: 1, out: 1, get: 1, got: 1,
    any: 1, all: 1, into: 1, about: 1, there: 1, been: 1, will: 1, would: 1,
    verified: 1, account: 1, navigate: 1, click: 1, not: 1, the: 1, hello: 1,
    thanks: 1, thank: 1, okay: 1, yeah: 1, sure: 1, alright: 1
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

  var RELATED = {
    Fibre: { Fibre: 1, DSL: 1, Hardware: 1, 'Home network': 1, Network: 1 },
    DSL: { DSL: 1, Fibre: 1, Hardware: 1, 'Home network': 1 },
    LTE: { LTE: 1, Hardware: 1, Network: 1 },
    AirMobile: { AirMobile: 1 },
    Hosting: { Hosting: 1, Domains: 1, Email: 1 },
    Domains: { Domains: 1, Hosting: 1 },
    VoIP: { VoIP: 1 },
    Billing: { Billing: 1, ClientZone: 1 },
    ClientZone: { ClientZone: 1, Billing: 1 },
    Email: { Email: 1, Hosting: 1 },
    Hardware: { Hardware: 1, Fibre: 1, DSL: 1, LTE: 1, 'Home network': 1 },
    'Home network': { 'Home network': 1, Fibre: 1, DSL: 1, Hardware: 1 },
    Network: { Network: 1, Fibre: 1, LTE: 1 },
    Security: { Security: 1 },
    Other: { Other: 1 },
    General: { General: 1, Fibre: 1, DSL: 1, LTE: 1, VoIP: 1, AirMobile: 1, Billing: 1 },
    Glossary: { Glossary: 1, General: 1, Fibre: 1, DSL: 1, LTE: 1, VoIP: 1, AirMobile: 1 }
  };

  // Calibrated on replay fixtures plus the Phase 2.2 confidence queries.
  // Strong matches (Openserve setup, Slow Fibre Speeds, Wi-Fi name change) land above this.
  // Weak / mismatched hits (router admin password vs Wi-Fi password articles) land below it.
  var RELEVANCE_THRESHOLD = 24;

  var PRODUCT_MATCH_BOOST = 1.15;

  var INTENTS = [
    {
      id: 'router-login',
      test: /never\s+logged|haven'?t\s+logged|have\s+not\s+logged|not\s+logged\s+in|how\s+do\s+i\s+log\s*in|guide\s+me|walk\s+me\s+through|log\s+in\s+to\s+(?:a\s+|my\s+|the\s+|your\s+)?router|router\s+login/i,
      boost: [/how to log into a router/i],
      phrases: ['log in to router', 'router login']
    },
    {
      id: 'openserve-setup',
      test: /no\s+internet|not\s+connecting|new\s+router|openserve|vodacom/i,
      boost: [
        /set up your fibre connection.*openserve|openserve.*vodacom/i,
        /pppoe username and password/i
      ],
      phrases: ['pppoe', 'openserve', 'no internet']
    },
    {
      id: 'ont-lights',
      test: /red\s+light|ont\b|box\s+on\s+the\s+wall|lights?\s+on\s+the\s+(?:box|ont|wall)/i,
      boost: [/ont lights and their meanings/i, /what is a fibre ont/i],
      phrases: ['ont', 'red light']
    },
    {
      id: 'wifi-name',
      test: /wifi\s+name|wi-?fi\s+name|change\s+(?:my\s+)?ssid|ssid\s+name/i,
      boost: [/wifi name and password/i, /ssid/i],
      phrases: ['wifi name', 'ssid']
    },
    {
      id: 'fibre-slow',
      test: /fibre\s+is\s+slow|slow\s+fibre|speeds?\s+are\s+slow|slow\s+speeds?/i,
      boost: [/slow fibre speeds/i],
      phrases: ['slow fibre', 'slow speeds']
    },
    {
      id: 'rica-docs',
      crossProduct: true,
      test: /\brica\b|sim\s+regist/i,
      boost: [/rica/i, /sim regist/i],
      phrases: ['rica', 'documents', 'upload']
    },
    {
      id: 'clientzone-nav',
      crossProduct: true,
      test: /client\s*zone|\bmy account\b/i,
      boost: [/client\s*zone|my account/i],
      phrases: ['clientzone', 'my account']
    },
    {
      id: 'uploads-docs',
      crossProduct: true,
      test: /\bupload\b.{0,40}\bdocuments?\b|\bdocuments?\b.{0,40}\bupload\b|\bupload\b.{0,40}\b(rica|id|proof)\b/i,
      boost: [/upload|document/i],
      phrases: ['upload', 'documents']
    },
    {
      id: 'invoices-statements',
      crossProduct: true,
      test: /\binvoices?\b|\bstatements?\b/i,
      boost: [/invoice|statement/i],
      phrases: ['invoice', 'statement']
    },
    {
      id: 'debit-payment',
      crossProduct: true,
      test: /debit\s+order|payment\s+(?:problem|issue|failed|failing)|failed\s+payment/i,
      boost: [/debit order|payment/i],
      phrases: ['debit order', 'payment']
    },
    {
      id: 'clientzone-login',
      crossProduct: true,
      test: /password\s+reset|reset\s+(?:my\s+)?password|log\s*in(?:\s+to)?\s+client\s*zone|client\s*zone\s+log\s*in/i,
      boost: [/password|client\s*zone|log\s*in/i],
      phrases: ['password reset', 'clientzone login']
    },
    {
      id: 'contact-details',
      crossProduct: true,
      test: /updat(?:e|ing)\s+contact|change\s+(?:my\s+)?(?:email|phone|cellphone|contact)/i,
      boost: [/contact|email|phone|cellphone/i],
      phrases: ['contact details']
    }
  ];

  function normalize(value) {
    var text = String(value || '').toLowerCase();
    text = text.replace(/log(?:ged|ging)?\s+into/g, 'log in to');
    text = text.replace(/\blogin\b/g, 'log in');
    text = text.replace(/log in to\s+(?:a|my|the|your)\s+router/g, 'log in to router');
    return text.replace(/\s+/g, ' ').trim();
  }

  function productMatches(wanted, actual) {
    var need = String(wanted || '').trim();
    var have = String(actual || '').trim();
    if (!need) return true;
    if (!have) return false;
    if (need.toLowerCase() === have.toLowerCase()) return true;
    var family = RELATED[need] || RELATED[need.charAt(0).toUpperCase() + need.slice(1)];
    if (!family) {
      var key;
      for (key in RELATED) {
        if (key.toLowerCase() === need.toLowerCase()) {
          family = RELATED[key];
          break;
        }
      }
    }
    if (!family) return false;
    return !!family[have] || Object.keys(family).some(function (name) {
      return name.toLowerCase() === have.toLowerCase();
    });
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

  function intentPhrases(value) {
    var text = String(value || '');
    var extra = [];
    INTENTS.forEach(function (intent) {
      if (!intent.test.test(text)) return;
      (intent.phrases || []).forEach(function (phrase) {
        if (extra.indexOf(phrase) === -1) extra.push(phrase);
      });
    });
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
    intentPhrases(value).forEach(add);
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

  function hasCrossProductTopic(query) {
    var text = String(query || '');
    return INTENTS.some(function (intent) {
      return intent.crossProduct && intent.test.test(text);
    });
  }

  function wantsHostingUpload(query) {
    return /\bhosting\b|\bwebsite\b|\bftp\b|\bfilezilla\b|\bcpanel\b/i.test(String(query || ''));
  }

  function isUploadNoiseArticle(doc) {
    var blob = String(doc.chunk.title || '') + ' ' + String(doc.chunk.url || '') + ' ' + String(doc.chunk.section || '');
    return /\bfilezilla\b|\bftp\b|publish\s+your\s+website/i.test(blob);
  }

  function bareMessage(text) {
    return normalize(text).replace(/[^\w\s]/g, '').replace(/\s+/g, ' ').trim();
  }

  function isFillerMessage(text) {
    if (root.Afrihelp.isGreeting && root.Afrihelp.isGreeting(text)) return true;
    if (root.Afrihelp.isAck && root.Afrihelp.isAck(text)) return true;
    var value = bareMessage(text);
    if (!value) return true;
    return /^(please help|help please|help me|anyone|excuse me|good day|morning|afternoon|evening)$/.test(value);
  }

  function clientTexts(messages) {
    return (messages || []).map(function (message) {
      if (!message) return '';
      if (message.system || message.from === 'system') return '';
      if (message.from && message.from !== 'client') return '';
      return String(message.text || '').replace(/\s+/g, ' ').trim();
    }).filter(Boolean);
  }

  function outgoingTexts(messages) {
    return (messages || []).map(function (message) {
      if (!message) return '';
      if (message.system || message.from === 'system') return '';
      if (message.from !== 'you' && message.from !== 'bot' && message.from !== 'agent') return '';
      return String(message.text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    }).filter(Boolean);
  }

  function compactRouter(value) {
    return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  }

  function indexRouters(chunks) {
    var seen = {};
    var list = [];
    var docs = chunks && chunks.docs ? chunks.docs.map(function (doc) { return doc.chunk; }) : (chunks || []);
    docs.forEach(function (chunk) {
      var router = String(chunk && chunk.router || '').trim();
      if (!router || seen[router]) return;
      seen[router] = 1;
      list.push(router);
    });
    return list;
  }

  function routerParts(router) {
    var words = String(router || '').split(/[^A-Za-z0-9]+/).filter(Boolean);
    var models = [];
    var brandWords = [];
    words.forEach(function (word) {
      if (/\d/.test(word) && word.length >= 3) models.push(word.toLowerCase());
      else if (!/\d/.test(word)) brandWords.push(word);
    });
    return {
      compact: compactRouter(router),
      brand: compactRouter(brandWords.join('')),
      models: models
    };
  }

  function mentionedRouters(text, routers) {
    var blob = String(text || '');
    var compact = compactRouter(blob);
    var lower = blob.toLowerCase();
    var hits = [];
    (routers || []).forEach(function (router) {
      var parts = routerParts(router);
      var matched = false;
      if (parts.compact && compact.indexOf(parts.compact) !== -1) matched = true;
      if (!matched) {
        parts.models.forEach(function (model) {
          if (matched) return;
          if (lower.indexOf(model) !== -1 || compact.indexOf(compactRouter(model)) !== -1) matched = true;
        });
      }
      if (!matched && parts.brand && parts.brand.length >= 4 && compact.indexOf(parts.brand) !== -1) matched = true;
      if (matched && hits.indexOf(router) === -1) hits.push(router);
    });
    return hits;
  }

  function chatBlob(messages) {
    return (messages || []).map(function (message) {
      if (!message || message.system || message.from === 'system') return '';
      return String(message.text || '');
    }).join(' ');
  }

  function chatProblem(input) {
    input = input || {};
    if (input.screening && input.screening.summary) {
      return String(input.screening.summary).replace(/\s+/g, ' ').trim();
    }
    var list = input.messages || [];
    var i;
    for (i = 0; i < list.length; i++) {
      if (root.Afrihelp.isProblemMessage && root.Afrihelp.isProblemMessage(list[i])) {
        return String(list[i].text || '').replace(/\s+/g, ' ').trim();
      }
    }
    return '';
  }

  function buildQueryParts(input) {
    input = input || {};
    var clients = clientTexts(input.messages).filter(function (text) {
      return !isFillerMessage(text);
    });
    var recentClients = clients.slice(-2);
    var recent = recentClients.concat(outgoingTexts(input.messages).slice(-2));
    var routers = input.routers || [];
    var hardware = mentionedRouters(chatBlob(input.messages), routers).join(' ');
    var problem = chatProblem(input);
    var support = [];
    if (input.product) support.push(String(input.product));
    if (input.status) support.push(String(input.status));
    var latestClient = recentClients.length ? recentClients[recentClients.length - 1] : '';
    // Expand the standing problem, not a later step, so a wifi-name aside cannot rewrite the query.
    var core = expandQuery([support.join(' '), problem, hardware, latestClient].join(' '));
    var text = (core + ' ' + recent.join(' ')).replace(/\s+/g, ' ').trim();
    return {
      problem: problem,
      hardware: hardware,
      recent: recent.join(' '),
      latestClient: latestClient,
      support: support.join(' '),
      routers: mentionedRouters([problem, hardware, chatBlob(input.messages)].join(' '), routers),
      text: text
    };
  }

  function buildQuery(input) {
    // Never include the next-reply instruction in retrieval.
    return buildQueryParts(input).text;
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

  function intentBoost(doc, query) {
    var title = String(doc.chunk.title || '');
    var score = 0;
    INTENTS.forEach(function (intent) {
      if (!intent.test.test(query)) return;
      (intent.boost || []).forEach(function (pattern) {
        if (pattern.test(title)) score += 28;
      });
    });
    return score;
  }

  function mentionsMesh(query) {
    return /\bmesh\b|\bextender\b|\brepeater\b|\bdeco\b/i.test(String(query || ''));
  }

  function isMeshArticle(doc) {
    var blob = String(doc.chunk.title || '') + ' ' + String(doc.chunk.url || '') + ' ' + String(doc.chunk.section || '');
    return /\bmesh\b|\bextender\b|\brepeater\b|\bdeco\b/i.test(blob);
  }

  function wantsRouterAdminAccess(query) {
    return /settings\s+page|can'?t\s+get\s+into|cannot\s+get\s+into|admin\s+password|router\s+password|get\s+into\s+the\s+settings/i.test(String(query || ''));
  }

  function isWifiCredentialArticle(doc) {
    var blob = String(doc.chunk.title || '') + ' ' + String(doc.chunk.url || '');
    return /\bssid\b|wifi password|wi-?fi password|wifi name|wi-?fi name/i.test(blob);
  }

  function isConfident(score) {
    return Number(score) >= RELEVANCE_THRESHOLD;
  }

  function retrieve(indexOrChunks, query, options) {
    options = options || {};
    var index = indexOrChunks && indexOrChunks.docs ? indexOrChunks : prepareKnowledge(indexOrChunks || []);
    var limit = options.limit || 8;
    var crossProduct = hasCrossProductTopic(query);
    // Hard filter only when the agent picked a product and the query is not a cross-product topic.
    // Query-text inference never hard-filters; it may only boost.
    var pickerProduct = options.product ? String(options.product).trim() : '';
    var hardFilterProduct = (!crossProduct && pickerProduct) ? pickerProduct : '';
    var boostProduct = crossProduct ? '' : (pickerProduct || inferProduct(query));
    var originalText = normalize(query);
    var expandedText = expandQuery(query);
    var originalTokens = tokenize(originalText);
    var expandedTokens = tokenize(expandedText);
    var weighted = [];
    var seenToken = {};
    function remember(token, weight) {
      if (!token) return;
      if (seenToken[token] != null) {
        if (weight > seenToken[token]) {
          seenToken[token] = weight;
          weighted.forEach(function (item) {
            if (item.token === token) item.weight = weight;
          });
        }
        return;
      }
      seenToken[token] = weight;
      weighted.push({ token: token, weight: weight });
    }
    function addPart(text, weight) {
      tokenize(normalize(text)).forEach(function (token) { remember(token, weight); });
      tokenize(expandQuery(text)).forEach(function (token) { remember(token, weight * 0.45); });
    }
    if (options.parts) {
      addPart(options.parts.problem, 2.6);
      addPart(options.parts.hardware, 2.4);
      addPart(options.parts.support, 1.15);
      addPart(options.parts.recent, 0.7);
    } else {
      originalTokens.forEach(function (token) { remember(token, 1); });
      expandedTokens.forEach(function (token) { remember(token, 0.45); });
    }
    if (!weighted.length) return [];
    var catalog = indexRouters(index);
    var chatRouters = (options.parts && options.parts.routers && options.parts.routers.length)
      ? options.parts.routers
      : mentionedRouters(query, catalog);
    var namedModel = chatRouters.length > 0;
    var meshOk = mentionsMesh(query);
    var hostingUpload = wantsHostingUpload(query);
    var ranked = [];
    index.docs.forEach(function (doc) {
      var chunkProduct = String(doc.chunk.product || '');
      if (hardFilterProduct && !productMatches(hardFilterProduct, chunkProduct)) return;
      var score = bm25(index, doc, weighted) + titleBoost(index, doc, originalTokens, originalText, expandedText);
      var intentText = options.parts
        ? [options.parts.problem, options.parts.latestClient].join(' ')
        : query;
      score += intentBoost(doc, intentText);
      if (boostProduct && productMatches(boostProduct, chunkProduct)) score *= PRODUCT_MATCH_BOOST;
      var rankText = options.parts ? [options.parts.problem, options.parts.hardware, query].join(' ') : query;
      if (/\bfibre\b|\bfiber\b/i.test(rankText) && !/\bdhcp\b/i.test(rankText) && /pppoe/i.test(String(doc.chunk.title || ''))) {
        score *= 1.08;
      }
      if (/\bfibre\b|\bfiber\b/i.test(rankText) && !/\bdhcp\b/i.test(rankText) && /\bdhcp\b/i.test(String(doc.chunk.title || ''))) {
        score *= 0.92;
      }
      var chunkRouters = doc.chunk.router
        ? [doc.chunk.router]
        : mentionedRouters(String(doc.chunk.title || ''), catalog);
      if (!namedModel && (doc.chunk.router || chunkRouters.length)) score *= 0.55;
      else if (namedModel && chunkRouters.length) {
        var same = chunkRouters.some(function (router) { return chatRouters.indexOf(router) !== -1; });
        if (!same) {
          var sameBrand = chunkRouters.some(function (router) {
            var brand = routerParts(router).brand;
            return chatRouters.some(function (wanted) { return brand && brand === routerParts(wanted).brand; });
          });
          score *= sameBrand ? 0.85 : 0.42;
        } else {
          score *= 1.4;
        }
      }
      if (!meshOk && isMeshArticle(doc)) score *= 0.12;
      if (wantsRouterAdminAccess(query) && isWifiCredentialArticle(doc)) score *= 0.2;
      if (options.parts && isWifiCredentialArticle(doc)) {
        var latest = String(options.parts.latestClient || '');
        var wifiAsk = INTENTS.some(function (intent) { return intent.id === 'wifi-name' && intent.test.test(latest); });
        var onlineProblem = /cannot get online|no internet|not connecting|get online/i.test(String(options.parts.problem || ''));
        if (onlineProblem && !wifiAsk) score *= 0.35;
      }
      if (!hostingUpload && isUploadNoiseArticle(doc)) score *= 0.18;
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

  function needsGuidedSteps(query) {
    var text = String(query || '');
    var noInternet = /no\s+internet|not\s+connecting|offline|no\s+connection|line\s+is\s+down/i.test(text);
    var neverLoggedIn = /never\s+logged|haven'?t\s+logged|have\s+not\s+logged|not\s+logged\s+in|never\s+done\s+(?:it|this|that)/i.test(text);
    var notTechnical = /not\s+technical|i'?m\s+not\s+tech|guide\s+me|walk\s+me\s+through/i.test(text);
    return noInternet || neverLoggedIn || notTechnical;
  }

  function isRealStep(line) {
    var text = String(line || '').replace(/\s+/g, ' ').trim();
    if (!text || text.length < 8) return false;
    if (/^how to\b/i.test(text)) return false;
    if (/^read (this|these|our)\b/i.test(text)) return false;
    if (/help centre article/i.test(text)) return false;
    if (/read .{0,40}\barticle/i.test(text)) return false;
    if (/still need assistance/i.test(text)) return false;
    if (/get in touch with our/i.test(text)) return false;
    if (/please get in touch/i.test(text)) return false;
    if (/for (easy|further) steps on\b/i.test(text)) return false;
    if (/^https?:\/\//i.test(text)) return false;
    if (/^www\./i.test(text)) return false;
    return true;
  }

  function numberedSteps(text) {
    return String(text || '').split('\n').map(function (line) {
      var match = line.match(/^\s*\d+\.\s+(.+)/);
      return match ? match[1].trim() : '';
    }).filter(isRealStep);
  }

  function isWifiStep(text) {
    return /\bwi-?fi\b|\bwireless\b|\bnetwork cable\b|\bethernet\b|\blaptop\b|\bphone\b/i.test(String(text || '')) &&
      /\bconnect\b|\bplug\b|\bjoin\b/i.test(String(text || ''));
  }

  function wifiFirstStep(hits) {
    var i;
    var j;
    for (i = 0; i < (hits || []).length; i++) {
      var steps = numberedSteps(hits[i].text);
      for (j = 0; j < steps.length; j++) {
        if (isWifiStep(steps[j])) return steps[j];
      }
    }
    return 'Connect your phone or laptop to the router\'s Wi-Fi, or plug in a network cable.';
  }

  function stepsForReply(query, hits) {
    if (needsGuidedSteps(query)) {
      return [wifiFirstStep(hits)];
    }
    var top = (hits || [])[0];
    return top ? numberedSteps(top.text) : [];
  }

  root.Afrihelp.RELEVANCE_THRESHOLD = RELEVANCE_THRESHOLD;
  root.Afrihelp.PRODUCT_MATCH_BOOST = PRODUCT_MATCH_BOOST;
  root.Afrihelp.isConfident = isConfident;
  root.Afrihelp.expandQuery = expandQuery;
  root.Afrihelp.buildQuery = buildQuery;
  root.Afrihelp.buildQueryParts = buildQueryParts;
  root.Afrihelp.indexRouters = indexRouters;
  root.Afrihelp.mentionedRouters = mentionedRouters;
  root.Afrihelp.chatProblem = chatProblem;
  root.Afrihelp.productMatches = productMatches;
  root.Afrihelp.prepareKnowledge = prepareKnowledge;
  root.Afrihelp.retrieve = retrieve;
  root.Afrihelp.stepsForReply = stepsForReply;
  root.Afrihelp.inferProduct = inferProduct;
  root.Afrihelp.hasCrossProductTopic = hasCrossProductTopic;
  root.Afrihelp.needsGuidedSteps = needsGuidedSteps;
  root.Afrihelp.isRealStep = isRealStep;
  root.Afrihelp.queryTokens = function (value) {
    return tokenize(normalize(value));
  };
  root.Afrihelp.tokenIdf = idf;
})(typeof globalThis !== 'undefined' ? globalThis : this);
