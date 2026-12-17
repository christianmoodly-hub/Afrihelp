(function () {
  var packEntries = null;
  var knowledgeIndex = null;

  var PHRASE_SYSTEM = 'Name the client problem in 3 to 8 plain words. Reply with the phrase only.';

  function modelSettings(message, extra) {
    var settings = {
      model: message.model,
      num_ctx: message.num_ctx,
      temperature: message.temperature,
      keep_alive: message.keep_alive,
      num_predict: message.num_predict,
      num_thread: message.num_thread,
      signal: message.signal
    };
    extra = extra || {};
    Object.keys(extra).forEach(function (key) { settings[key] = extra[key]; });
    return settings;
  }

  function failureText(error) {
    if (error && error.name === 'AbortError') throw error;
    return error && error.message ? error.message : String(error);
  }

  function clientTexts(messages) {
    return (messages || []).filter(function (item) { return item.from === 'client'; }).map(function (item) { return item.text; });
  }

  async function suggest(message) {
    var analysis = Afrihelp.analyse({
      messages: message.messages || [],
      verified: !!message.verified,
      closing: !!message.closing,
      signoff: !!message.signoff
    });
    var stage = analysis.stage;
    var help = [];
    var site = [];
    var library = [];
    var helpError = '';
    var query = '';
    var crm = '';
    if (stage === 'verified' || stage === 'solving' || stage === 'takeover') {
      crm = Afrihelp.redact(message.crm || '');
      var status = Afrihelp.redact(message.status || '');
      query = Afrihelp.buildQuery({
        messages: analysis.messages || analysis.promptMessages || [],
        status: status,
        product: message.product || ''
      });
      if (query) {
        try {
          help = await searchHelp(query, message.product || '');
        } catch (error) {
          helpError = helpError || failureText(error);
        }
        try {
          site = await searchSite(query);
        } catch (error) {
          site = [];
        }
        try {
          // Trainer notes are secondary and hard-filtered by product + relevance.
          library = Afrihelp.searchEntries(await loadPack(), Afrihelp.helpQuery(query), message.product || '')
            .slice(0, 2);
        } catch (error) {
          helpError = helpError || failureText(error);
        }
      }
    }

    var topHelpScore = help && help[0] && help[0].score != null ? Number(help[0].score) : 0;
    var lowConfidence = !!(help && help.length && !Afrihelp.isConfident(topHelpScore));
    var sources = (help || []).map(function (article) {
      return {
        kind: 'help',
        title: article.title,
        url: article.url,
        score: article.score == null ? '' : article.score,
        excerpt: article.excerpt || article.snippet || '',
        steps: article.steps || [],
        lowConfidence: !!article.lowConfidence || lowConfidence
      };
    }).concat((site || []).map(function (page) {
      return { kind: 'site', title: page.title, url: page.url, score: page.score == null ? '' : page.score, excerpt: page.excerpt || '' };
    })).concat(library.map(function (hit) {
      var entry = hit.entry || hit;
      return {
        kind: 'trainer',
        title: (entry.product ? entry.product + ': ' : '') + (entry.symptom || 'Trainer note'),
        url: '',
        score: hit.score,
        verified: !!entry.verified,
        excerpt: entry.fix || ''
      };
    }));
    var displaySources = Afrihelp.selectSources(sources, stage);
    // Below the threshold, keep sources for the UI/debug but do not feed them to the model.
    var promptSources = lowConfidence ? [] : displaySources;

    var built = Afrihelp.buildPrompt({
      messages: message.messages || [],
      status: message.status || '',
      instruction: message.instruction || '',
      product: message.product || '',
      verified: !!message.verified,
      closing: !!message.closing,
      signoff: !!message.signoff,
      crm: crm,
      crmKind: message.crmKind || '',
      screening: message.screening || null,
      sources: promptSources
    });

    var route = Afrihelp.routeFor(analysis);
    var draft = '';
    var rawDraft = '';
    var draftError = '';
    var timings = null;
    try {
      if (route === 'template') {
        draft = Afrihelp.redact(Afrihelp.composeTemplate(analysis));
        rawDraft = draft;
      } else {
        // Refuse cloud model names before any Ollama request that carries chat text.
        var modelName = String((message && message.model) || '').trim() || 'llama3.2';
        if (!Afrihelp.isLocalModel(modelName)) {
          throw new Error(Afrihelp.CLOUD_REFUSAL);
        }
        if (route === 'opening') {
          var phrase = await problemPhrase(message, analysis);
          timings = phrase.timings;
          draft = Afrihelp.redact(Afrihelp.composeTemplate(analysis, phrase.text));
          rawDraft = draft;
        } else {
          if (message.onSources) message.onSources(displaySources);
          var result = await Afrihelp.callOllama(modelSettings(message, {
            onDelta: function (text) {
              if (message.onDelta) message.onDelta(Afrihelp.redact(cleanDraft(text)));
            }
          }), built.system, built.user);
          rawDraft = Afrihelp.redact(cleanDraft(result.text));
          draft = Afrihelp.finalDraft(built.stage, rawDraft);
          timings = result.timings;
        }
      }
    } catch (error) {
      if (error && error.name === 'AbortError') throw error;
      draftError = error && error.message ? error.message : String(error);
    }
    return {
      ok: !draftError,
      draft: draft,
      error: draftError,
      help: help.concat(site),
      helpError: helpError,
      query: query,
      stage: built.stage,
      adjusted: draft !== rawDraft,
      instant: route === 'template',
      route: route,
      thirdParty: built.thirdParty,
      system: built.system,
      prompt: built.user,
      sources: displaySources,
      lowConfidence: lowConfidence,
      threshold: Afrihelp.RELEVANCE_THRESHOLD,
      topScore: topHelpScore || '',
      timings: timings
    };
  }

  async function problemPhrase(message, analysis) {
    var chat = clientTexts(analysis.promptMessages).slice(-4).join('\n');
    var result = await Afrihelp.callOllama(
      modelSettings(message, { num_predict: 16, allowEmpty: true }),
      PHRASE_SYSTEM,
      'Client messages:\n' + (chat || '(none)')
    );
    return { text: Afrihelp.cleanProblemPhrase(result && result.text), timings: result.timings };
  }

  async function loadPack() {
    if (packEntries) return packEntries;
    var response = await fetch(chrome.runtime.getURL('knowledge/pack.json'));
    if (!response.ok) throw new Error('The notes pack could not be read.');
    var pack = await response.json();
    packEntries = pack.entries || [];
    return packEntries;
  }

  function cleanDraft(text) {
    return String(text || '').replace(/^(client|agent|you)\s*:\s*/i, '').trim();
  }

  async function loadKnowledge() {
    if (knowledgeIndex) return knowledgeIndex;
    var response = await fetch(chrome.runtime.getURL('knowledge/index.json'));
    if (!response.ok) throw new Error('Knowledge index is missing. Run npm run knowledge.');
    var data = await response.json();
    knowledgeIndex = Afrihelp.prepareKnowledge(data.chunks || []);
    knowledgeIndex.fetchedAt = data.fetchedAt || '';
    return knowledgeIndex;
  }

  async function searchHelp(query, product) {
    if (!query || query.length < 3) return [];
    var hits = Afrihelp.retrieve(await loadKnowledge(), query, { product: product || '', limit: 8 });
    var confident = !!(hits[0] && Afrihelp.isConfident(hits[0].score));
    var steps = confident ? Afrihelp.stepsForReply(query, hits) : [];
    if (steps.length === 1) {
      var owner = null;
      hits.forEach(function (hit) {
        if (!owner && hit.text.toLowerCase().indexOf(steps[0].slice(0, 40).toLowerCase()) !== -1) owner = hit;
      });
      if (owner) hits = [owner].concat(hits.filter(function (hit) { return hit !== owner; }));
    }
    return hits.slice(0, 3).map(function (hit, index) {
      var replySteps = index === 0 && steps.length === 1 ? steps : [];
      var excerpt = replySteps.length === 1 ? replySteps[0] : hit.text;
      return {
        title: hit.title,
        url: hit.url,
        score: hit.score,
        excerpt: String(excerpt || '').slice(0, 1800),
        steps: replySteps,
        lowConfidence: !confident
      };
    });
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

  Afrihelp.suggest = suggest;
})();
