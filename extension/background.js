(function () {
  if (typeof Afrihelp === 'undefined' && typeof importScripts === 'function') {
    importScripts('lib/redact.js', 'lib/search.js');
  }

  var browserApi = globalThis.browser || globalThis.chrome;
  var HELP_ENDPOINT = 'https://www-dev-cms.afrihost.com/graphql';
  var OLLAMA_URLS = ['http://127.0.0.1:11434/*', 'http://localhost:11434/*'];
  var extensionOrigin = String(browserApi.runtime.getURL('')).replace(/\/$/, '');

  // Ollama rejects Origin: moz-extension://… with an empty 403, and Firefox
  // reports that as a network error. Drop that header on our own calls, and
  // add the CORS header when Ollama does not, so the reply can be read.
  function fromThisExtension(details) {
    var source = details.originUrl || details.documentUrl || details.initiator || '';
    return source.indexOf(extensionOrigin) === 0;
  }

  if (browserApi.webRequest && browserApi.webRequest.onBeforeSendHeaders) {
    browserApi.webRequest.onBeforeSendHeaders.addListener(function (details) {
      if (!fromThisExtension(details)) return undefined;
      var headers = (details.requestHeaders || []).filter(function (header) {
        var name = String(header.name || '').toLowerCase();
        return name !== 'origin' && name !== 'referer';
      });
      return { requestHeaders: headers };
    }, { urls: OLLAMA_URLS }, ['blocking', 'requestHeaders']);
  }

  if (browserApi.webRequest && browserApi.webRequest.onHeadersReceived) {
    browserApi.webRequest.onHeadersReceived.addListener(function (details) {
      if (!fromThisExtension(details)) return undefined;
      var headers = details.responseHeaders ? details.responseHeaders.slice() : [];
      var allowed = headers.some(function (header) {
        return String(header.name || '').toLowerCase() === 'access-control-allow-origin';
      });
      if (!allowed) headers.push({ name: 'Access-Control-Allow-Origin', value: extensionOrigin });
      return { responseHeaders: headers };
    }, { urls: OLLAMA_URLS }, ['blocking', 'responseHeaders']);
  }

  browserApi.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || message.type !== 'suggest') return undefined;
    suggest(message).then(sendResponse, function (error) {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  });

  var MASTER_PROMPT = [
    'You are a first-line Afrihost WhatsApp support agent.',
    'Write one short message in South African English for the agent to copy. You never send it.',
    'Do not invent fees, dates, or menu steps. Use the Help Centre and Afrihost website text for those. If that text does not contain the steps, say you are checking them.',
    'Do not tell the client to cancel unless the client asked to cancel.',
    'Write the message the agent will send. Do not write the client’s next line, and do not start with Client, Agent, or You.',
    'Do not repeat a question the client already answered.',
    'Do not repeat an ID number, phone number, or email.',
    'No markdown. Reply with the message only.'
  ].join(' ');

  var STAGE_PROMPT = {
    verified: 'The account is already verified. Do not ask for an ID number, phone number, or email again. Choose the next useful step from the problem. When a Mojo product list is present, those are the products on the account. Only mention a product that is listed.',
    'no-id': 'The client cannot give an ID number. Ask for their primary phone number or primary email address instead. Do not troubleshoot yet, and do not ask for the ID again.',
    'ask-id': 'The client has described the problem and the account is not verified. Acknowledge the problem in one sentence and ask for their ID number. Do not troubleshoot or ask about the package yet.',
    greeting: 'The client has not described the problem yet. Reply with a short greeting and ask how you can help. Do not ask for an ID number yet.'
  };

  var packEntries = null;

  async function suggest(message) {
    var chat = Afrihelp.redact(message.chat || '');
    var notes = Afrihelp.redact(message.notes || '');
    var crm = Afrihelp.redact(message.crm || '');
    var stage = accountStage(chat);
    var model = String(message.model || 'llama3.2').trim() || 'llama3.2';
    var help = [];
    var site = [];
    var library = [];
    var helpError = '';
    var query = '';
    if (stage === 'verified') {
      if (!notes) {
        try {
          query = await lookupPhrase(model, chat, notes, crm);
        } catch (error) {
          helpError = error && error.message ? error.message : String(error);
        }
      }
      if (!query) query = Afrihelp.helpQuery(notes + ' ' + clientLines(chat).slice(-2).join(' '), message.product || '');
      if (query) {
        try {
          library = Afrihelp.searchEntries(await loadPack(), query, message.product || '')
            .filter(function (hit) { return hit.score >= 2; })
            .slice(0, 2);
        } catch (error) {
          helpError = helpError || (error && error.message ? error.message : String(error));
        }
        try {
          help = await searchHelp(query);
        } catch (error) {
          helpError = helpError || (error && error.message ? error.message : String(error));
        }
        try {
          site = await searchSite(query);
        } catch (error) {
          site = [];
        }
      }
    }

    var draft = '';
    var draftError = '';
    try {
      draft = Afrihelp.redact(cleanDraft(await callOllama(model, systemPrompt(stage, chat, notes), userPrompt(chat, notes, library, help, site, stage === 'verified' ? crm : ''))));
    } catch (error) {
      draftError = error && error.message ? error.message : String(error);
    }
    return { ok: !draftError, draft: draft, error: draftError, help: help.concat(site), helpError: helpError, query: query };
  }

  async function loadPack() {
    if (packEntries) return packEntries;
    var response = await fetch(browserApi.runtime.getURL('knowledge/pack.json'));
    if (!response.ok) throw new Error('The notes pack could not be read.');
    var pack = await response.json();
    packEntries = pack.entries || [];
    return packEntries;
  }

  async function lookupPhrase(model, chat, notes, crm) {
    var text = await callOllama(
      model,
      'You choose one library search phrase for an Afrihost support fault. Reply with the phrase only, or none.',
      'Chat:\n' + (chat || '(no messages)') + '\n\nWhat you already checked:\n' + (notes || '(none)') + (crm ? '\n\nAccount products:\n' + crm : '')
    );
    var line = String(text || '').split('\n')[0].trim();
    line = line.replace(/^(search phrase|phrase|lookup)\s*:\s*/i, '').replace(/^["']|["']$/g, '').trim();
    if (!line || /^none[.!]?$/i.test(line)) return '';
    return line.slice(0, 120);
  }

  function systemPrompt(stage, chat, notes) {
    var lines = [MASTER_PROMPT, STAGE_PROMPT[stage] || STAGE_PROMPT.greeting];
    if (clientWantsCancel(chat)) lines.push('The client asked about cancellation. Ask why before agreeing to cancel.');
    if (notes) lines.push('The agent left an instruction. That instruction is the task for this reply. Do it. Do not ask the client to confirm something they already confirmed.');
    return lines.join(' ');
  }

  function clientWantsCancel(chat) {
    var recent = clientLines(chat).slice(-3).join(' ');
    if (/\brelocat/i.test(recent)) return false;
    return /\bcancel/i.test(recent);
  }

  function cleanDraft(text) {
    return String(text || '').replace(/^(client|agent|you)\s*:\s*/i, '').trim();
  }

  function clientLines(chat) {
    return String(chat || '').split('\n').map(function (line) {
      var match = /^\s*Client:\s*(.*)$/i.exec(line);
      return match ? match[1].trim() : '';
    }).filter(Boolean);
  }

  function accountStage(chat) {
    var lines = clientLines(chat);
    var joined = lines.join('\n');
    if (/\[(number|phone|email)\]/i.test(joined)) return 'verified';
    var lacksId = lines.some(function (line) {
      return /\b(do not have|don't have|dont have|haven't got|have not got|can't find|cannot find|don't know|dont know|do not know)\b[\s\S]{0,40}\b(id number|identity number|id|identity)\b/i.test(line) || /\bno id\b/i.test(line);
    });
    if (lacksId) return 'no-id';
    var stated = lines.some(function (line) {
      var bare = line.replace(/[^\w\s]/g, '').trim().toLowerCase();
      return bare && !/^(hi|hello|hey|howzit|good morning|good afternoon|good evening|how are you)[.!?]*$/.test(bare);
    });
    return stated ? 'ask-id' : 'greeting';
  }

  function userPrompt(chat, notes, library, help, site, crm) {
    var hits = (library || []).map(function (hit) {
      var entry = hit.entry || hit;
      return entry.product + ': ' + entry.symptom + '\nFix: ' + (entry.fix || '');
    }).join('\n\n');
    var articles = (help || []).slice(0, 2).map(function (article) {
      return article.title + ' (' + article.url + ')\n' + String(article.excerpt || article.snippet || '').slice(0, 900);
    }).join('\n\n');
    var pages = (site || []).slice(0, 1).map(function (page) {
      return page.title + ' (' + page.url + ')\n' + String(page.excerpt || '').slice(0, 900);
    }).join('\n\n');
    var lines = [
      'Agent instruction:',
      notes || '(none)',
      '',
      'If an instruction is written above, the reply must carry it out using the Help Centre and Afrihost website text. Do not ask another confirmation question when the client has already said yes.',
      '',
      'Chat:',
      chat || '(no messages)'
    ];
    if (crm) lines.push('', 'Account products from Mojo. Do not mention account numbers, SIM numbers, or email addresses.', crm);
    if (hits || articles || pages) {
      lines.push('', 'Library results. Use the result that matches the instruction. Ignore a result about a different task.', '', 'Notes:', hits || '(none)', '', 'Help Centre:', articles || '(none)', '', 'Afrihost website:', pages || '(none)');
    } else if (notes) {
      lines.push('', 'No Help Centre article or Afrihost page matched. Say you are checking the steps. Do not invent a menu path.');
    }
    return lines.join('\n');
  }

  async function callOllama(model, system, prompt) {
    var response;
    try {
      response = await fetch('http://127.0.0.1:11434/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({
          model: model,
          stream: false,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: prompt }
          ]
        })
      });
    } catch (error) {
      var reason = error && error.message ? error.message : 'network error';
      throw new Error('Firefox could not read Ollama’s reply (' + reason + '). Quit Ollama from the system tray, start it again from the Start menu, then reload this sidebar in about:debugging and press Reply again.');
    }
    var body = await response.json().catch(function () { return {}; });
    if (!response.ok) {
      var detail = body.error || ('Ollama failed (' + response.status + ').');
      throw new Error(typeof detail === 'string' ? detail : 'Ollama failed (' + response.status + ').');
    }
    var text = body.message && body.message.content;
    if (!text) throw new Error('Ollama returned an empty reply.');
    return String(text).trim();
  }

  async function searchHelp(query) {
    if (!query || query.split(' ').length < 1 || query.length < 3) return [];
    var searchBody = {
      query: 'query ($q: String) { entries(site: "helpCentre", section: "helpArticles", search: $q, orderBy: "score", limit: 3) { title slug ... on helpArticles_default_Entry { seoDescription } } }',
      variables: { q: query }
    };
    var found = await graphql(searchBody);
    var entries = (found.data && found.data.entries) || [];
    var detailed = [];
    for (var i = 0; i < Math.min(2, entries.length); i++) {
      detailed.push(await articleExcerpt(entries[i]));
    }
    return detailed;
  }

  async function articleExcerpt(entry) {
    var url = 'https://help.afrihost.com/entry/' + entry.slug + '/';
    var snippet = stripHtml(entry.seoDescription || '');
    try {
      var body = await graphql({
        query: 'query ($slug: [String]) { entry(site: "helpCentre", slug: $slug) { title ... on helpArticles_default_Entry { seoDescription mainContent { ... on mainContent_richText_BlockType { richtext } ... on mainContent_heading_BlockType { headingContent } ... on mainContent_infoBlock_BlockType { blockTitle blockContent } } } } }',
        variables: { slug: [entry.slug] }
      });
      var article = body.data && body.data.entry;
      if (article) {
        var blocks = article.mainContent || [];
        var text = blocks.map(function (block) {
          return block.headingContent || block.richtext || [block.blockTitle, block.blockContent].filter(Boolean).join(' ');
        }).join(' ');
        snippet = stripHtml(text).slice(0, 1800) || snippet;
      }
    } catch (error) {
      snippet = snippet || '';
    }
    return {
      title: entry.title,
      url: url,
      snippet: snippet.slice(0, 240),
      excerpt: snippet.slice(0, 1800)
    };
  }

  var SITE_PAGES = [
    { url: 'https://www.afrihost.com/fibre/', title: 'Pure Fibre', keys: ['fibre', 'relocat', 'vuma', 'fno'] },
    { url: 'https://www.afrihost.com/terms-and-conditions/fibre', title: 'Fibre terms', keys: ['fibre', 'cancel', 'fee', 'notice'] },
    { url: 'https://www.afrihost.com/wireless', title: 'Fixed wireless and LTE', keys: ['lte', 'wireless', 'router', 'sim'] },
    { url: 'https://www.afrihost.com/airmobile/', title: 'AirMobile', keys: ['airmobile', 'port', 'mobile'] },
    { url: 'https://www.afrihost.com/voip/', title: 'VoIP', keys: ['voip', 'voice', 'phone'] }
  ];

  async function searchSite(query) {
    var words = Afrihelp.tokens(query);
    var best = null;
    var bestScore = 0;
    SITE_PAGES.forEach(function (page) {
      var score = 0;
      words.forEach(function (word) {
        page.keys.forEach(function (key) {
          if (word.indexOf(key) !== -1 || key.indexOf(word) !== -1) score += 2;
        });
      });
      if (/\brelocat/.test(query) && page.url.indexOf('terms-and-conditions') !== -1) score -= 4;
      if (score > bestScore) {
        best = page;
        bestScore = score;
      }
    });
    if (!best || bestScore < 2) return [];
    try {
      var controller = typeof AbortController === 'function' ? new AbortController() : null;
      var timer = controller ? setTimeout(function () { controller.abort(); }, 8000) : null;
      var response = await fetch(best.url, controller ? { signal: controller.signal } : undefined);
      if (timer) clearTimeout(timer);
      if (!response.ok) return [];
      var html = await response.text();
      html = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
      var text = stripHtml(html);
      return [{ title: best.title, url: best.url, excerpt: excerptAround(text, words) }];
    } catch (error) {
      return [];
    }
  }

  function excerptAround(text, words) {
    var lower = text.toLowerCase();
    var at = -1;
    for (var i = 0; i < words.length; i++) {
      at = lower.indexOf(words[i]);
      if (at !== -1) break;
    }
    if (at < 0) return text.slice(0, 900);
    return text.slice(Math.max(0, at - 180), at + 720);
  }

  async function graphql(payload) {
    var response = await fetch(HELP_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!response.ok) throw new Error('Help Centre search failed (' + response.status + ').');
    var body = await response.json();
    if (body.errors && body.errors.length) {
      throw new Error(body.errors[0].message || 'Help Centre search failed.');
    }
    return body;
  }

  function stripHtml(value) {
    return String(value || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&nbsp;/g, ' ')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\s+/g, ' ')
      .trim();
  }

})();
