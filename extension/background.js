(function () {
  if (typeof Afrihelp === 'undefined' && typeof importScripts === 'function') {
    importScripts('lib/redact.js', 'lib/search.js');
  }

  var browserApi = globalThis.browser || globalThis.chrome;
  var HELP_ENDPOINT = 'https://www-dev-cms.afrihost.com/graphql';

  browserApi.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || message.type !== 'suggest') return undefined;
    suggest(message).then(sendResponse, function (error) {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  });

  async function suggest(message) {
    var chat = Afrihelp.redact(message.chat || '');
    var notes = Afrihelp.redact(message.notes || '');
    var query = Afrihelp.helpQuery(chat + ' ' + notes, message.product || '');
    var help = [];
    var helpError = '';
    try {
      help = await searchHelp(query);
    } catch (error) {
      helpError = error && error.message ? error.message : String(error);
    }

    var model = String(message.model || 'llama3.2').trim() || 'llama3.2';
    var draft = '';
    var draftError = '';
    try {
      draft = Afrihelp.redact(await callOllama(model, replyPrompt(message, chat, notes, help)));
    } catch (error) {
      draftError = error && error.message ? error.message : String(error);
    }
    return { ok: !draftError, draft: draft, error: draftError, help: help, helpError: helpError, query: query };
  }

  function replyPrompt(message, chat, notes, help) {
    var hits = (message.notesHits || []).slice(0, 3).map(function (hit) {
      return hit.product + ': ' + hit.symptom + '\nAsk: ' + ((hit.probe || [])[0] || '') + '\nFix: ' + (hit.fix || '') + '\nSource: ' + (hit.source || '');
    }).join('\n\n');
    var articles = (help || []).slice(0, 2).map(function (article) {
      return article.title + ' (' + article.url + ')\n' + String(article.excerpt || article.snippet || '').slice(0, 900);
    }).join('\n\n');
    return [
      'Write the next WhatsApp reply for an Afrihost support agent to copy.',
      'Use only the notes and Help Centre excerpts for fees, dates, and technical steps.',
      'If those facts do not answer the client, say you are checking and ask one useful question. Do not invent a procedure.',
      'Sound warm and brief. South African English. No markdown.',
      'Do not include real names, phone numbers, or account numbers. Use [brackets] for anything the agent must fill in.',
      message.cancel ? 'The client mentioned cancellation. Ask why before agreeing to cancel.' : '',
      '',
      'Product: ' + (message.product || 'unknown'),
      'Agent notes: ' + (notes || '(none)'),
      '',
      'Chat:',
      chat || '(no messages)',
      '',
      'Notes:',
      hits || '(no matching note)',
      '',
      'Help Centre:',
      articles || '(no article)'
    ].filter(function (line) { return line !== ''; }).join('\n');
  }

  async function callOllama(model, prompt) {
    var response;
    try {
      response = await fetch('http://127.0.0.1:11434/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: model,
          stream: false,
          messages: [
            { role: 'system', content: 'You draft one WhatsApp message. Reply with the message only.' },
            { role: 'user', content: prompt }
          ]
        })
      });
    } catch (error) {
      var reason = error && error.message ? error.message : 'network error';
      throw new Error('Firefox could not reach Ollama at 127.0.0.1:11434 (' + reason + '). Ollama can still be running. If a VPN or proxy is on, set Firefox’s “No proxy for” list to localhost, 127.0.0.1. If that is already set, quit Ollama from the system tray, run setx OLLAMA_ORIGINS * in Command Prompt, start Ollama again, and reload this sidebar.');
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
