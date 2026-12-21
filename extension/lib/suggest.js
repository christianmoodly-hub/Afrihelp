(function () {
  var knowledgeIndex = null;

  var PHRASE_SYSTEM = 'Name the client problem in 3 to 8 plain words. Reply with the phrase only.';
  var NO_REPEAT_LINE = 'Do not repeat earlier steps. Move the conversation forward.';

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

  function applyProductFilter(draft, product) {
    if (!Afrihelp.fixWrongProductPackage) return { text: draft, changed: false };
    return Afrihelp.fixWrongProductPackage(draft, product);
  }

  async function draftFromModel(message, built, onDelta) {
    var result = await Afrihelp.callOllama(modelSettings(message, {
      onDelta: onDelta
    }), built.system, built.user);
    return { text: Afrihelp.redact(cleanDraft(result.text)), timings: result.timings };
  }

  async function suggest(message) {
    var flags = Afrihelp.effectiveClosingFlags({
      closing: !!message.closing,
      signoff: !!message.signoff,
      closingAtClientCount: message.closingAtClientCount,
      messages: message.messages || []
    });
    var closing = flags.closing;
    var signoff = flags.signoff;
    var clearedClosing = !!flags.expired;
    var override = Afrihelp.activeIntentOverride
      ? Afrihelp.activeIntentOverride(message.intentOverride, message.messages || [])
      : null;
    if (override) {
      closing = false;
      signoff = false;
      if (override.intent === 'new_question') {
        clearedClosing = true;
      }
    }
    var analysis = Afrihelp.analyse({
      messages: message.messages || [],
      verified: !!message.verified,
      closing: closing,
      signoff: signoff
    });
    var replyIntent = null;
    var intentMeta = { skipped: true, retries: 0, fallback: false, timings: {} };
    var stageNote = '';
    var usedOverride = false;

    if (override) {
      usedOverride = true;
      replyIntent = override.intent;
      intentMeta = { skipped: true, override: true, retries: 0, fallback: false, timings: {} };
      if (replyIntent === 'thanks') {
        closing = true;
        signoff = false;
        analysis = Afrihelp.analyse({
          messages: message.messages || [],
          verified: !!message.verified,
          closing: true,
          signoff: false,
          replyIntent: replyIntent
        });
      } else if (replyIntent === 'finished') {
        closing = false;
        signoff = true;
        analysis = Afrihelp.analyse({
          messages: message.messages || [],
          verified: !!message.verified,
          closing: false,
          signoff: true,
          replyIntent: replyIntent
        });
      } else {
        analysis.replyIntent = replyIntent;
      }
    } else if (!flags.sticky) {
      var classified = await Afrihelp.classifyReplyIntent({
        messages: message.messages || [],
        stage: analysis.stage,
        model: message.model,
        num_ctx: message.num_ctx,
        keep_alive: message.keep_alive,
        num_thread: message.num_thread,
        signal: message.signal,
        closing: false,
        signoff: false,
        closingAtClientCount: message.closingAtClientCount,
        intentOverride: message.intentOverride
      });
      intentMeta = classified;
      replyIntent = classified.intent || null;
      if (classified.unknown) {
        replyIntent = null;
        analysis.replyIntent = 'unknown';
      } else if (replyIntent === 'thanks') {
        closing = true;
        signoff = false;
        analysis = Afrihelp.analyse({
          messages: message.messages || [],
          verified: !!message.verified,
          closing: true,
          signoff: false,
          replyIntent: replyIntent
        });
      } else if (replyIntent === 'finished') {
        closing = false;
        signoff = true;
        analysis = Afrihelp.analyse({
          messages: message.messages || [],
          verified: !!message.verified,
          closing: false,
          signoff: true,
          replyIntent: replyIntent
        });
      } else if (replyIntent) {
        analysis.replyIntent = replyIntent;
        if (clearedClosing && replyIntent === 'new_question') {
          stageNote = 'Solving (new question after closing)';
        }
      }
    }

    var stage = analysis.stage;
    var help = [];
    var site = [];
    var helpError = '';
    var query = '';
    var crm = '';
    var mojoLinked = !!message.mojoLinked;
    var searching = stage === 'verified' || stage === 'solving' || stage === 'takeover';
    var queryParts = null;
    var knowledgeChunks = [];
    var routers = [];
    if (message.procedure && message.procedure.url) searching = searching || stage === 'solving' || !!message.procedure.url;
    if (searching) {
      if (mojoLinked) crm = Afrihelp.redact(message.crm || '');
      var status = Afrihelp.redact(message.status || '');
      try {
        var knowledge = await loadKnowledge();
        knowledgeChunks = (knowledge.docs || []).map(function (doc) { return doc.chunk; });
        routers = Afrihelp.indexRouters(knowledge);
      } catch (error) {
        helpError = failureText(error);
      }
      queryParts = Afrihelp.buildQueryParts({
        messages: analysis.messages || analysis.promptMessages || [],
        status: status,
        product: message.product || '',
        screening: message.screening || null,
        routers: routers
      });
      query = queryParts.text;
      if (query) {
        try {
          help = await searchHelp(query, message.product || '', queryParts);
        } catch (error) {
          helpError = helpError || failureText(error);
        }
        try {
          site = await searchSite(query);
        } catch (error) {
          site = [];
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
        router: article.router || '',
        score: article.score == null ? '' : article.score,
        excerpt: article.excerpt || article.snippet || '',
        steps: article.steps || [],
        lowConfidence: !!article.lowConfidence || lowConfidence
      };
    }).concat((site || []).map(function (page) {
      return { kind: 'site', title: page.title, url: page.url, score: page.score == null ? '' : page.score, excerpt: page.excerpt || '' };
    }));
    if (message.procedure && message.procedure.declined) {
      // Unpin stays until the chat changes. Do not pin again on the next draft.
    }
    var procedure = await followProcedure({
      message: message,
      stage: stage,
      help: help,
      chunks: knowledgeChunks,
      routers: routers,
      intent: replyIntent,
      messages: analysis.messages || message.messages || []
    });
    var displaySources = Afrihelp.selectSources(sources, stage);
    var promptSources = lowConfidence ? [] : displaySources;
    if (procedure && procedure.source && !procedure.complete) {
      displaySources = [procedure.source];
      promptSources = [procedure.source];
      lowConfidence = false;
    }
    var askRouterModel = stage === 'solving' && needsRouterModel(procedure, promptSources, message.messages || [], routers);
    if (procedure && procedure.complete && !signoff) {
      closing = true;
      signoff = false;
    }

    var built = Afrihelp.buildPrompt({
      messages: message.messages || [],
      status: message.status || '',
      instruction: message.instruction || '',
      product: message.product || '',
      verified: !!message.verified,
      closing: closing,
      signoff: signoff,
      crm: crm,
      mojoLinked: mojoLinked,
      screening: message.screening || null,
      sources: promptSources,
      replyIntent: analysis.replyIntent || replyIntent,
      askRouterModel: askRouterModel,
      procedureComplete: !!(procedure && procedure.complete)
    });

    var route = Afrihelp.routeFor(analysis);
    var draft = '';
    var rawDraft = '';
    var draftError = '';
    var filterFallback = false;
    var timings = null;
    var repeatGuard = 'off';
    var productFix = false;
    try {
      if (route === 'template') {
        draft = Afrihelp.redact(Afrihelp.composeTemplate(analysis));
        rawDraft = draft;
      } else {
        var modelName = String((message && message.model) || '').trim() || 'llama3.2';
        if (!Afrihelp.isLocalModel(modelName)) {
          throw new Error(Afrihelp.CLOUD_REFUSAL);
        }
        if (route === 'opening') {
          var phrase = await problemPhrase(message, analysis);
          timings = phrase.timings;
          rawDraft = Afrihelp.redact(Afrihelp.composeTemplate(analysis, phrase.text));
          var openMeta = {};
          draft = Afrihelp.finalDraft(built.stage, rawDraft, openMeta);
          filterFallback = !!openMeta.filterFallback;
        } else {
          if (message.onSources) message.onSources(displaySources);
          var first = await draftFromModel(message, built, function (text) {
            if (message.onDelta) message.onDelta(Afrihelp.redact(cleanDraft(text)));
          });
          rawDraft = first.text;
          timings = first.timings;
          var filterMeta = {};
          draft = Afrihelp.finalDraft(built.stage, rawDraft, filterMeta);
          filterFallback = !!filterMeta.filterFallback;

          if (Afrihelp.isRepeatDraft(draft, message.messages || [])) {
            repeatGuard = 'triggered';
            var retryBuilt = {
              system: built.system + '\n' + NO_REPEAT_LINE,
              user: built.user,
              stage: built.stage
            };
            var second = await draftFromModel(message, retryBuilt, function (text) {
              if (message.onDelta) message.onDelta(Afrihelp.redact(cleanDraft(text)));
            });
            rawDraft = second.text;
            timings = second.timings;
            filterMeta = {};
            draft = Afrihelp.finalDraft(built.stage, rawDraft, filterMeta);
            filterFallback = !!filterMeta.filterFallback;
            if (Afrihelp.isRepeatDraft(draft, message.messages || [])) {
              var useClarify = replyIntent === 'new_question' ||
                ((replyIntent == null || replyIntent === '') &&
                  (built.stage === 'solving' || built.stage === 'takeover'));
              if (useClarify) {
                draft = Afrihelp.clarifyingQuestion(message.messages || []);
              } else {
                // thanks / finished already use templates; null with no open problem
                // may fall back to anything-else only.
                draft = Afrihelp.redact(Afrihelp.composeTemplate({
                  stage: 'closing',
                  promptMessages: analysis.promptMessages,
                  cancel: analysis.cancel
                }));
                route = 'template';
                displaySources = [];
                promptSources = [];
              }
              rawDraft = draft;
            }
          }
        }
      }
      var productResult = applyProductFilter(draft, message.product || '');
      draft = productResult.text;
      productFix = !!productResult.changed;
      if (productFix) rawDraft = draft;
    } catch (error) {
      if (error && error.name === 'AbortError') throw error;
      draftError = error && error.message ? error.message : String(error);
    }
    return {
      ok: !draftError,
      draft: draft,
      error: draftError,
      filterFallback: filterFallback,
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
      timings: timings,
      mojoLinked: mojoLinked,
      replyIntent: replyIntent,
      intentSkipped: !!intentMeta.skipped && !usedOverride,
      intentOverride: usedOverride,
      intentNote: usedOverride && Afrihelp.overrideNote ? Afrihelp.overrideNote(replyIntent) : '',
      agentState: intentMeta.agentState || null,
      intentUnknown: !!intentMeta.unknown,
      intentFallback: !!intentMeta.fallback,
      intentRetries: intentMeta.retries || 0,
      intentTimings: intentMeta.timings || {},
      repeatGuard: repeatGuard,
      productFix: productFix,
      closing: closing,
      signoff: signoff,
      clearedClosing: clearedClosing,
      stageNote: stageNote || '',
      procedure: procedure,
      askRouterModel: askRouterModel
    };
  }

  function sourceRouter(source, routers) {
    if (!source) return '';
    if (source.router) return source.router;
    var hits = Afrihelp.mentionedRouters(source.title || '', routers || []);
    return hits[0] || '';
  }

  function needsRouterModel(procedure, sources, messages, routers) {
    var source = (procedure && procedure.source) || (sources && sources[0]) || null;
    if (!sourceRouter(source, routers) && !(source && source.router)) return false;
    var known = Afrihelp.mentionedRouters((messages || []).map(function (item) {
      return item && item.text ? item.text : '';
    }).join(' '), routers || []);
    return known.length === 0;
  }

  function lastClientText(messages) {
    var list = messages || [];
    for (var i = list.length - 1; i >= 0; i--) {
      if (list[i] && list[i].from === 'client' && list[i].text) return list[i].text;
    }
    return '';
  }

  async function followProcedure(input) {
    var message = input.message || {};
    var prior = message.procedure || null;
    var help = input.help || [];
    var chunks = input.chunks || [];
    if (!Afrihelp.articleSteps || !Afrihelp.shouldPin) return null;
    if (prior && prior.declined) {
      return { pinned: false, declined: true, newTopic: false };
    }
    var chosenUrl = (prior && prior.url) || '';
    var chosen = null;
    if (chosenUrl) {
      chosen = {
        title: prior.title,
        url: prior.url,
        router: prior.router || '',
        score: prior.score
      };
    } else if (message.procedureUrl) {
      help.forEach(function (hit) {
        if (!chosen && hit.url === message.procedureUrl) chosen = hit;
      });
    }
    if (!chosen && help[0]) chosen = help[0];
    if (!chosen && message.procedureUrl) {
      chunks.forEach(function (chunk) {
        if (!chosen && chunk.url === message.procedureUrl) {
          chosen = { title: chunk.title, url: chunk.url, router: chunk.router || '', score: Afrihelp.RELEVANCE_THRESHOLD };
        }
      });
    }
    if (!chosen) return null;
    var parts = Afrihelp.articleParts ? Afrihelp.articleParts(chunks, chosen.url) : [];
    var steps = Afrihelp.flattenProcedure ? Afrihelp.flattenProcedure(parts) : Afrihelp.articleSteps(chunks, chosen.url);
    if (steps.length < 3) return null;
    if (!prior && !message.procedureUrl && !Afrihelp.shouldPin({
      stage: input.stage,
      score: chosen.score,
      steps: steps,
      parts: parts,
      declined: false
    })) return null;
    if (!prior && message.procedureUrl && input.stage !== 'solving') return null;

    var previous = {
      part: prior && prior.part ? prior.part : 1,
      step: prior && prior.step ? prior.step : 1
    };
    var clientCount = Afrihelp.clientMessageCount ? Afrihelp.clientMessageCount(input.messages) : 0;
    var holdManual = !!(prior && prior.manual && Number(prior.manualClientCount) === clientCount);
    var tracked = { part: previous.part, step: previous.step, ok: true, pendingBack: prior && prior.pendingBack };
    if (holdManual) {
      tracked = { part: previous.part, step: previous.step, ok: true, pendingBack: null };
    } else if (!message.skipStepTrack) {
      tracked = await Afrihelp.trackProcedureStep({
        parts: parts,
        previous: previous,
        pendingBack: prior && prior.pendingBack,
        messages: input.messages,
        model: message.model,
        num_ctx: message.num_ctx,
        keep_alive: message.keep_alive,
        num_thread: message.num_thread,
        signal: message.signal
      });
    } else if (message.trackedStep) {
      var accepted = Afrihelp.acceptTrackedPlace(message.trackedStep, parts, previous);
      var smoothed = Afrihelp.smoothPlace(parts, previous, accepted, prior && prior.pendingBack);
      tracked = { part: smoothed.place.part, step: smoothed.place.step, ok: true, pendingBack: smoothed.pendingBack };
    }
    var pin = {
      title: chosen.title,
      url: chosen.url,
      router: chosen.router || sourceRouter(chosen, input.routers),
      score: chosen.score,
      parts: parts,
      steps: steps,
      part: tracked.part,
      step: tracked.step
    };
    var complete = Afrihelp.procedureComplete(pin, input.intent, lastClientText(input.messages));
    var latestText = lastClientText(input.messages);
    var newTopic = false;
    if (!complete && latestText && input.intent === 'new_question') {
      var latestHits = Afrihelp.retrieve(chunks, latestText, { product: message.product || '', limit: 12 });
      var pinnedLatest = null;
      latestHits.forEach(function (hit) {
        if (!pinnedLatest && hit.url === chosen.url) pinnedLatest = hit;
      });
      newTopic = Afrihelp.looksLikeNewTopic({
        intent: input.intent,
        latestHit: latestHits[0],
        pinnedHit: pinnedLatest || { url: chosen.url, title: chosen.title, score: 0 }
      });
    }
    return {
      pinned: true,
      title: pin.title,
      url: pin.url,
      router: pin.router,
      score: pin.score,
      part: pin.part,
      step: pin.step,
      partTotal: parts[pin.part - 1] ? parts[pin.part - 1].steps.length : 0,
      total: steps.length,
      parts: parts,
      steps: steps,
      manual: holdManual,
      manualClientCount: holdManual ? clientCount : null,
      pendingBack: tracked.pendingBack || null,
      complete: complete,
      newTopic: newTopic,
      candidates: Afrihelp.otherProcedureCandidates(help, pin.url),
      source: complete ? null : Afrihelp.pinnedSource(pin),
      trackOk: tracked.ok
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

  async function searchHelp(query, product, parts) {
    if (!query || query.length < 3) return [];
    var hits = Afrihelp.retrieve(await loadKnowledge(), query, { product: product || '', limit: 8, parts: parts || null });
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
        router: hit.router || '',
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
