(function () {
  if (typeof Afrihelp === 'undefined' && typeof importScripts === 'function') {
    importScripts('lib/redact.js', 'lib/search.js');
  }

  var browserApi = globalThis.browser || globalThis.chrome;
  var HELP_ENDPOINT = 'https://www-dev-cms.afrihost.com/graphql';
  var MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash'];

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

    var stored = await browserApi.storage.local.get('geminiApiKey');
    var apiKey = String(stored.geminiApiKey || '').trim();
    if (!apiKey) {
      return { ok: true, needKey: true, help: help, helpError: helpError, query: query };
    }

    var prompt = buildPrompt(message, chat, notes, help);
    var generated;
    try {
      generated = await callGemini(apiKey, prompt);
    } catch (error) {
      return {
        ok: false,
        error: error && error.message ? error.message : String(error),
        help: help,
        helpError: helpError
      };
    }

    var parsed = parseModel(generated);
    parsed.drafts = (parsed.drafts || []).map(function (draft) {
      return {
        label: draft.label || 'Draft',
        text: Afrihelp.redact(draft.text || ''),
        sources: draft.sources || []
      };
    }).filter(function (draft) { return draft.text; });
    parsed.generalNote = Afrihelp.redact(parsed.generalNote || '');
    parsed.ok = true;
    parsed.help = help;
    parsed.helpError = helpError;
    parsed.query = query;
    return parsed;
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

  function buildPrompt(message, chat, notes, help) {
    var hits = message.notesHits || [];
    return [
      'You draft WhatsApp replies for an Afrihost first-line support agent.',
      'The agent copies the text and sends it themselves. You do not send anything.',
      'Use only the training notes and Help Centre excerpts for Afrihost procedure, fees, dates, and technical steps.',
      'If those sources do not answer the client, set noRecord to true. Do not invent a procedure.',
      'When noRecord is true, the draft may only apologise, ask one clarifying question, and say you are checking. sources must be an empty array.',
      'generalNote is optional and only used when noRecord is true. One or two sentences of general troubleshooting. It must not sound like Afrihost policy. Leave it as an empty string when noRecord is false.',
      'Write for the stage given. Opening: empathy and one clear question, no fix yet. Troubleshooting: the next question or the sourced fix, not a long list. Closing: offer further assistance and a short pleasantry.',
      'If cancellation is mentioned, ask why and whether you can put it right before you agree to cancel.',
      'Never include real names, phone numbers, emails, or account numbers. Use [name], [product], [problem], and other [brackets] for anything the agent must fill in.',
      'South African English. Short enough for WhatsApp. No markdown.',
      'Unverified notes are still usable, but do not state a fee or a time limit more strongly than the note does.',
      'Return only JSON with this shape: {"noRecord":false,"generalNote":"","drafts":[{"label":"Next message","text":"...","sources":["note or article title"]}]}',
      'Give two drafts when you have a sourced answer: the next message, and a shorter alternative. Give one draft when noRecord is true.',
      '',
      'Stage: ' + (message.stage || 'troubleshooting'),
      'Product: ' + (message.product || 'unknown'),
      'Cancellation mentioned: ' + (message.cancel ? 'yes' : 'no'),
      'QA items to satisfy in the wording:',
      (message.qa || []).map(function (item) { return '- ' + item; }).join('\n') || '- none',
      '',
      'Agent notes (already redacted):',
      notes || '(none)',
      '',
      'Chat (already redacted):',
      chat || '(no chat read yet)',
      '',
      'Training notes, best matches first. A low score may be unrelated:',
      JSON.stringify(hits),
      '',
      'Help Centre excerpts:',
      JSON.stringify((help || []).map(function (article) {
        return { title: article.title, url: article.url, excerpt: article.excerpt };
      }))
    ].join('\n');
  }

  async function callGemini(apiKey, prompt) {
    var lastError = 'Gemini did not return a draft.';
    for (var i = 0; i < MODELS.length; i++) {
      var response = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/' + MODELS[i] + ':generateContent?key=' + encodeURIComponent(apiKey),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.2, maxOutputTokens: 900 }
          })
        }
      );
      var body = await response.json().catch(function () { return {}; });
      if (response.status === 404) {
        lastError = 'Model ' + MODELS[i] + ' is not available on this key.';
        continue;
      }
      if (!response.ok) {
        var message = body.error && body.error.message ? body.error.message : ('Gemini request failed (' + response.status + ').');
        throw new Error(message);
      }
      var parts = body.candidates && body.candidates[0] && body.candidates[0].content && body.candidates[0].content.parts;
      var text = (parts || []).map(function (part) { return part.text || ''; }).join('');
      if (text) return text;
      var reason = body.candidates && body.candidates[0] && body.candidates[0].finishReason;
      lastError = reason ? ('Gemini returned no text (' + reason + ').') : 'Gemini returned no text.';
    }
    throw new Error(lastError);
  }

  function parseModel(text) {
    var cleaned = String(text || '').trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/, '');
    var start = cleaned.indexOf('{');
    var end = cleaned.lastIndexOf('}');
    if (start === -1 || end === -1) {
      return { noRecord: false, generalNote: '', drafts: [{ label: 'Draft', text: cleaned, sources: [] }] };
    }
    try {
      var parsed = JSON.parse(cleaned.slice(start, end + 1));
      if (!parsed.drafts) parsed.drafts = [];
      return parsed;
    } catch (error) {
      return { noRecord: false, generalNote: '', drafts: [{ label: 'Draft', text: cleaned, sources: [] }] };
    }
  }
})();
