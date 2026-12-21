(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var DONE_PREDICT = 16;
  var DONE_SCHEMA = {
    type: 'object',
    properties: {
      done: { type: 'string', enum: ['yes', 'no', 'unclear'] }
    },
    required: ['done']
  };
  var NEW_TOPIC_MARGIN = 8;
  // Set from the TP-Link step bench. A match must clear the score and beat the runner-up.
  var STEP_MATCH_THRESHOLD = 4;
  var STEP_MATCH_MARGIN = 1.2;
  // Words in this share of Help Centre chunks are near-universal and do not count as content.
  var STEP_UNIVERSAL_SHARE = 0.1;
  var STEP_MIN_CONTENT = 2;

  function clip(value, max) {
    var text = String(value || '').replace(/\s+/g, ' ').trim();
    if (root.Afrihelp.redact) text = root.Afrihelp.redact(text);
    if (text.length > max) text = text.slice(0, max);
    return text;
  }

  function clipLabel(value) {
    var text = String(value || '').replace(/\s+/g, ' ').trim();
    if (text.length > 40) text = text.slice(0, 40);
    return text;
  }

  function isQuantityLine(text) {
    return /^\d+\s*x\s/i.test(String(text || '').trim());
  }

  function parseProcedureLists(text) {
    var lines = String(text || '').split(/\n/);
    var lists = [];
    var current = null;
    var pending = null;
    var lastLabel = '';

    function flushStep() {
      if (pending && current) current.steps.push(pending.text);
      pending = null;
    }

    function flushList() {
      flushStep();
      if (current && current.steps.length) lists.push(current);
      current = null;
    }

    function nextNumber(from) {
      var i;
      for (i = from; i < lines.length; i++) {
        var found = String(lines[i] || '').match(/^\s*(\d+)\.\s+/);
        if (found) return Number(found[1]);
      }
      return 0;
    }

    lines.forEach(function (line, index) {
      var raw = String(line || '');
      var match = raw.match(/^\s*(\d+)\.\s+(.+)/);
      if (match) {
        var n = Number(match[1]);
        flushStep();
        if (!current || n === 1 || n <= current.lastN) {
          flushList();
          current = { label: clipLabel(lastLabel), steps: [], lastN: 0 };
        }
        pending = { text: match[2].trim() };
        current.lastN = n;
        return;
      }
      var extra = raw.trim();
      if (!extra) return;
      var upcoming = nextNumber(index + 1);
      var continues = pending && current && upcoming === current.lastN + 1;
      if (continues) {
        pending.text = (pending.text + ' ' + extra).replace(/\s+/g, ' ').trim();
        return;
      }
      flushList();
      lastLabel = extra;
    });
    flushList();

    var kept = [];
    lists.forEach(function (list) {
      if (list.steps.length < 3) return;
      var quantity = list.steps.filter(isQuantityLine).length;
      if (quantity > list.steps.length / 2) return;
      kept.push({
        label: list.label || ('Part ' + (kept.length + 1)),
        steps: list.steps
      });
    });
    kept.forEach(function (list, index) {
      if (!list.label) list.label = 'Part ' + (index + 1);
    });
    return kept;
  }

  function flattenProcedure(parts) {
    var steps = [];
    (parts || []).forEach(function (part) {
      (part.steps || []).forEach(function (step) { steps.push(step); });
    });
    return steps;
  }

  function parseNumberedSteps(text) {
    return flattenProcedure(parseProcedureLists(text));
  }

  function articleText(chunks, url) {
    var parts = [];
    (chunks || []).forEach(function (chunk) {
      if (!chunk || chunk.url !== url) return;
      if (chunk.text) parts.push(chunk.text);
    });
    return parts.join('\n');
  }

  function articleParts(chunks, url) {
    return parseProcedureLists(articleText(chunks, url));
  }

  function articleSteps(chunks, url) {
    return flattenProcedure(articleParts(chunks, url));
  }

  function shouldPin(input) {
    input = input || {};
    if (input.stage !== 'solving') return false;
    if (input.declined) return false;
    var score = Number(input.score);
    if (!root.Afrihelp.isConfident || !root.Afrihelp.isConfident(score)) return false;
    var steps = input.steps || flattenProcedure(input.parts || []);
    return steps.length >= 3;
  }

  function partCount(parts) {
    return (parts || []).length;
  }

  function stepCount(parts, part) {
    var list = (parts || [])[part - 1];
    return list && list.steps ? list.steps.length : 0;
  }

  function validPlace(parts, place) {
    if (!place) return false;
    var part = Number(place.part);
    var step = Number(place.step);
    if (!isFinite(part) || !isFinite(step) || Math.round(part) !== part || Math.round(step) !== step) return false;
    return part >= 1 && part <= partCount(parts) && step >= 1 && step <= stepCount(parts, part);
  }

  function firstPlace() {
    return { part: 1, step: 1 };
  }

  function ordinalOf(parts, place) {
    if (!validPlace(parts, place)) return 0;
    var n = 0;
    var i;
    for (i = 1; i < place.part; i++) n += stepCount(parts, i);
    return n + place.step;
  }

  function placeAt(parts, ordinal) {
    var left = Math.max(1, Number(ordinal) || 1);
    var part;
    for (part = 1; part <= partCount(parts); part++) {
      var count = stepCount(parts, part);
      if (left <= count) return { part: part, step: left };
      left -= count;
    }
    var last = partCount(parts);
    return { part: last || 1, step: stepCount(parts, last) || 1 };
  }

  function shiftPlace(parts, place, delta) {
    var next = ordinalOf(parts, place) + (Number(delta) || 0);
    var max = ordinalOf(parts, { part: partCount(parts), step: stepCount(parts, partCount(parts)) });
    if (next < 1) next = 1;
    if (next > max) next = max;
    return placeAt(parts, next);
  }

  function stepText(parts, place) {
    if (!validPlace(parts, place)) return '';
    return parts[place.part - 1].steps[place.step - 1] || '';
  }

  function partLabel(parts, part) {
    var list = (parts || [])[part - 1];
    return list && list.label ? list.label : ('Part ' + part);
  }

  function samePlace(a, b) {
    return !!(a && b && Number(a.part) === Number(b.part) && Number(a.step) === Number(b.step));
  }

  function stepDocuments(parts) {
    var docs = [];
    (parts || []).forEach(function (part, partIndex) {
      (part.steps || []).forEach(function (step, stepIndex) {
        docs.push({
          title: '',
          url: 'step:' + (partIndex + 1) + '.' + (stepIndex + 1),
          text: String(step || '').split(/(?<=\.)\s+/)[0],
          part: partIndex + 1,
          step: stepIndex + 1
        });
      });
    });
    return docs;
  }

  function foldBandTokens(value) {
    return String(value || '')
      .replace(/2\s*[.,]\s*4\s*ghz/gi, ' band24 ')
      .replace(/5\s*ghz/gi, ' band5 ');
  }

  function setStepCorpus(indexOrChunks) {
    if (!indexOrChunks) {
      root.Afrihelp.stepCorpus = null;
      return null;
    }
    if (indexOrChunks.docs && indexOrChunks.df) {
      root.Afrihelp.stepCorpus = indexOrChunks;
      return indexOrChunks;
    }
    if (root.Afrihelp.prepareKnowledge) {
      root.Afrihelp.stepCorpus = root.Afrihelp.prepareKnowledge(indexOrChunks);
      return root.Afrihelp.stepCorpus;
    }
    return null;
  }

  function stepCorpusIndex() {
    return root.Afrihelp.stepCorpus || null;
  }

  function stepQueryTokens(text) {
    var folded = foldBandTokens(text);
    if (root.Afrihelp.queryTokens) return root.Afrihelp.queryTokens(folded);
    return String(folded || '').toLowerCase().split(/[^a-z0-9]+/).filter(function (word) {
      return word.length > 2;
    });
  }

  function tokenShare(corpus, token) {
    if (!corpus || !corpus.n) return 0;
    return ((corpus.df && corpus.df[token]) || 0) / corpus.n;
  }

  function isContentToken(corpus, token) {
    if (!token) return false;
    if (!corpus || !corpus.n) return true;
    return tokenShare(corpus, token) < STEP_UNIVERSAL_SHARE;
  }

  function tokenWeight(corpus, localDf, localN, token) {
    if (corpus && root.Afrihelp.tokenIdf) return root.Afrihelp.tokenIdf(corpus, token);
    if (corpus) {
      var docs = (corpus.df && corpus.df[token]) || 0;
      return Math.log(1 + (corpus.n - docs + 0.5) / (docs + 0.5));
    }
    var localDocs = localDf[token] || 0;
    return Math.log(1 + (localN - localDocs + 0.5) / (localDocs + 0.5));
  }

  function scoreStepQuery(parts, query) {
    var docs = stepDocuments(parts).map(function (doc) {
      return {
        title: doc.title,
        url: doc.url,
        text: foldBandTokens(doc.text),
        part: doc.part,
        step: doc.step,
        tokens: stepQueryTokens(doc.text)
      };
    });
    if (!docs.length || !String(query || '').trim()) return [];
    var queryTokens = stepQueryTokens(query);
    if (!queryTokens.length) return [];
    var corpus = stepCorpusIndex();
    var localDf = {};
    docs.forEach(function (doc) {
      var seen = {};
      doc.tokens.forEach(function (token) {
        if (seen[token]) return;
        seen[token] = 1;
        localDf[token] = (localDf[token] || 0) + 1;
      });
    });
    var localN = docs.length;
    var avgdl = 0;
    docs.forEach(function (doc) { avgdl += doc.tokens.length || 1; });
    avgdl = avgdl / docs.length;
    var ranked = [];
    docs.forEach(function (doc) {
      var tf = {};
      doc.tokens.forEach(function (token) { tf[token] = (tf[token] || 0) + 1; });
      var present = {};
      doc.tokens.forEach(function (token) { present[token] = 1; });
      var score = 0;
      var contentMatches = 0;
      var seenContent = {};
      var k1 = 1.2;
      var b = 0.75;
      var length = doc.tokens.length || 1;
      queryTokens.forEach(function (token) {
        if (!present[token]) return;
        var weight = tokenWeight(corpus, localDf, localN, token);
        var freq = tf[token] || 0;
        var norm = freq * (k1 + 1) / (freq + k1 * (1 - b + b * length / avgdl));
        score += weight * norm;
        if (isContentToken(corpus, token) && !seenContent[token]) {
          seenContent[token] = 1;
          contentMatches += 1;
        }
      });
      if (score <= 0) return;
      ranked.push({
        part: doc.part,
        step: doc.step,
        score: score,
        contentMatches: contentMatches
      });
    });
    ranked.sort(function (a, b) { return b.score - a.score; });
    return ranked;
  }

  function acceptStepMatch(hits) {
    if (!hits || !hits.length) return null;
    var best = hits[0];
    var second = hits[1] ? hits[1].score : 0;
    if (best.contentMatches < STEP_MIN_CONTENT) return null;
    if (best.score < STEP_MATCH_THRESHOLD) return null;
    if (best.score - second < STEP_MATCH_MARGIN) return null;
    return {
      part: best.part,
      step: best.step,
      score: best.score,
      second: second,
      contentMatches: best.contentMatches
    };
  }

  function agentMessages(messages) {
    var list = [];
    (messages || []).forEach(function (message) {
      if (!message || message.system || message.keepalive || !message.text) return;
      if (message.from === 'you' || message.from === 'agent') list.push(message);
    });
    return list;
  }

  function matchAgentSteps(parts, messages) {
    var agents = agentMessages(messages);
    if (!agents.length) return null;
    var latest = agents[agents.length - 1].text;
    var pair = agents.length > 1
      ? agents[agents.length - 2].text + '\n' + latest
      : latest;
    var latestHits = scoreStepQuery(parts, latest);
    var one = acceptStepMatch(latestHits);
    if (one || agents.length < 2) return one;
    var two = acceptStepMatch(scoreStepQuery(parts, pair));
    if (two && latestHits[0] && latestHits[0].part === two.part && latestHits[0].step === two.step) return two;
    return null;
  }

  function clipPlain(value, max) {
    var text = String(value || '').replace(/\s+/g, ' ').trim();
    if (root.Afrihelp.redact) text = root.Afrihelp.redact(text);
    if (text.length > max) text = text.slice(0, max);
    return text;
  }

  function clientReplyUsable(message) {
    if (!message || message.from !== 'client' || message.system || message.keepalive || message.image) return false;
    var text = String(message.text || '').trim();
    if (!text || text === '[client sent an image]' || text === '[client sent a voice note]') return false;
    return true;
  }

  function parseDonePayload(text) {
    var raw = String(text || '').trim();
    if (!raw) return 'unclear';
    var value = null;
    try { value = JSON.parse(raw); } catch (error) {
      var match = raw.match(/\{[\s\S]*\}/);
      if (match) {
        try { value = JSON.parse(match[0]); } catch (inner) { value = null; }
      }
    }
    var done = value && value.done ? String(value.done).toLowerCase() : '';
    if (done === 'yes' || done === 'no' || done === 'unclear') return done;
    return 'unclear';
  }

  async function askStepDone(input) {
    input = input || {};
    var step = clipPlain(input.stepText, 120);
    var reply = clipPlain(input.reply, 150);
    if (!step || !reply || !root.Afrihelp.callOllama) return { done: 'unclear', ok: false };
    var format = DONE_SCHEMA;
    if (root.Afrihelp.structuredFormat) format = await root.Afrihelp.structuredFormat(DONE_SCHEMA);
    var user = 'The agent asked the client to do: ' + step + '. The client replied: ' + reply + '. Has the client finished this step?';
    try {
      var result = await root.Afrihelp.callOllama({
        model: input.model,
        num_ctx: input.num_ctx,
        temperature: 0,
        num_predict: DONE_PREDICT,
        keep_alive: input.keep_alive,
        num_thread: input.num_thread,
        format: format,
        stream: false,
        allowEmpty: true,
        signal: input.signal
      }, 'Answer whether the client finished the one step. Reply with JSON only: {"done":"yes"} or {"done":"no"} or {"done":"unclear"}.', user);
      return { done: parseDonePayload(result && result.text), ok: true, raw: result && result.text, timings: result && result.timings };
    } catch (error) {
      if (error && error.name === 'AbortError') throw error;
      return { done: 'unclear', ok: false, error: error && error.message };
    }
  }

  function acceptTrackedPlace(raw, parts, previous) {
    var fallback = validPlace(parts, previous) ? { part: previous.part, step: previous.step } : firstPlace();
    var value = raw;
    if (typeof raw === 'string') {
      try { value = JSON.parse(raw); } catch (error) { return fallback; }
    }
    if (!value || typeof value !== 'object') return fallback;
    var place = { part: Number(value.part), step: Number(value.step) };
    if (!validPlace(parts, place)) return fallback;
    return place;
  }

  function clientMessageCount(messages) {
    var count = 0;
    (messages || []).forEach(function (message) {
      if (message && message.from === 'client' && message.text && !message.system && !message.keepalive) count += 1;
    });
    return count;
  }

  function agentMessageCount(messages) {
    return agentMessages(messages).length;
  }

  function lastUsefulMessage(messages) {
    var list = messages || [];
    for (var i = list.length - 1; i >= 0; i--) {
      var message = list[i];
      if (!message || message.system || message.keepalive) continue;
      if (message.from === 'client' || message.from === 'you' || message.from === 'agent') return message;
    }
    return null;
  }

  function pointerResult(parts, place, known, mechanism, given, extra) {
    var safe = validPlace(parts, place) ? { part: place.part, step: place.step } : firstPlace();
    var result = {
      part: safe.part,
      step: safe.step,
      stepKnown: !!known && validPlace(parts, safe),
      mechanism: known ? mechanism : 'unknown',
      given: given && validPlace(parts, given) ? { part: given.part, step: given.step } : null,
      done: extra && extra.done ? extra.done : null
    };
    return result;
  }

  async function followStepPointer(input) {
    input = input || {};
    var parts = input.parts || [];
    var messages = input.messages || [];
    var prior = input.prior || {};
    var clientCount = clientMessageCount(messages);
    var agentCount = agentMessageCount(messages);
    var previous = validPlace(parts, prior) ? { part: prior.part, step: prior.step } : firstPlace();

    if (prior.manual && Number(prior.manualClientCount) === clientCount && validPlace(parts, prior)) {
      return pointerResult(parts, prior, true, 'manual', { part: prior.part, step: prior.step });
    }

    var place = previous;
    var known = false;
    var mechanism = 'unknown';
    var given = prior.given && validPlace(parts, prior.given) ? { part: prior.given.part, step: prior.given.step } : null;

    if (prior.copiedStep && Number(prior.copiedAgentCount) === agentCount && validPlace(parts, prior.copiedStep)) {
      place = { part: prior.copiedStep.part, step: prior.copiedStep.step };
      known = true;
      mechanism = 'copied draft';
      given = { part: place.part, step: place.step };
    } else {
      var matched = matchAgentSteps(parts, messages);
      if (matched) {
        place = { part: matched.part, step: matched.step };
        known = true;
        mechanism = 'lexical match';
        given = { part: place.part, step: place.step };
      } else if (prior.stepKnown && prior.mechanism === 'yes/no advance' && Number(prior.judgedClientCount) === clientCount) {
        place = previous;
        known = true;
        mechanism = 'yes/no advance';
        given = null;
      } else {
        place = previous;
        known = false;
        mechanism = 'unknown';
      }
    }

    var latest = lastUsefulMessage(messages);
    var alreadyJudged = Number(prior.judgedClientCount) === clientCount && clientCount > 0;
    if (latest && latest.from === 'client' && given && !alreadyJudged && !input.skipDone) {
      if (!clientReplyUsable(latest)) {
        return pointerResult(parts, place, known, mechanism, given);
      }
      var asked = await askStepDone({
        stepText: stepText(parts, given),
        reply: latest.text,
        model: input.model,
        num_ctx: input.num_ctx,
        keep_alive: input.keep_alive,
        num_thread: input.num_thread,
        signal: input.signal
      });
      if (asked.done === 'yes') {
        var advanced = shiftPlace(parts, given, 1);
        var moved = !samePlace(advanced, given);
        return pointerResult(parts, moved ? advanced : given, true, moved ? 'yes/no advance' : mechanism, null, { done: 'yes' });
      }
      return pointerResult(parts, given, true, mechanism === 'unknown' ? (prior.mechanism || 'lexical match') : mechanism, given, { done: asked.done });
    }

    if (alreadyJudged && prior.stepKnown && latest && latest.from === 'client') {
      return pointerResult(parts, previous, true, prior.mechanism || mechanism, prior.given || null, { done: prior.done || null });
    }

    return pointerResult(parts, place, known, mechanism, given);
  }

  function pinnedSource(pin) {
    var parts = pin && pin.parts;
    if (!parts || flattenProcedure(parts).length < 3) return null;
    var place = validPlace(parts, pin) ? { part: pin.part, step: pin.step } : firstPlace();
    var next = shiftPlace(parts, place, 1);
    var currentText = stepText(parts, place);
    var nextText = samePlace(place, next) ? '' : stepText(parts, next);
    var titles = [];
    parts.forEach(function (part, partIndex) {
      (part.steps || []).forEach(function (step, stepIndex) {
        titles.push('Part ' + (partIndex + 1) + ', step ' + (stepIndex + 1) + ': ' + clip(step, 80));
      });
    });
    var steps = [currentText];
    if (nextText) steps.push(nextText);
    return {
      kind: 'help',
      title: pin.title,
      url: pin.url,
      router: pin.router || '',
      score: pin.score,
      pinned: true,
      part: place.part,
      step: place.step,
      partLabel: partLabel(parts, place.part),
      stepTotal: stepCount(parts, place.part),
      stepList: titles.join(' '),
      steps: steps,
      nextPartLabel: nextText ? partLabel(parts, next.part) : '',
      excerpt: steps.join('\n')
    };
  }

  function looksLikeNewTopic(input) {
    input = input || {};
    if (input.intent !== 'new_question') return false;
    var latest = input.latestHit;
    var pinned = input.pinnedHit;
    if (!latest || !pinned) return false;
    if ((latest.url || latest.title) === (pinned.url || pinned.title)) return false;
    var latestScore = Number(latest.score);
    var pinnedScore = Number(pinned.score);
    if (!isFinite(latestScore) || !isFinite(pinnedScore)) return false;
    if (!root.Afrihelp.isConfident(latestScore)) return false;
    return latestScore >= pinnedScore + NEW_TOPIC_MARGIN && latestScore > pinnedScore;
  }

  function clientConfirmed(intent, lastClientText) {
    if (intent === 'thanks' || intent === 'finished') return true;
    if (root.Afrihelp.isAck && root.Afrihelp.isAck(lastClientText)) return true;
    return false;
  }

  function procedureComplete(pin, intent, lastClientText) {
    var parts = pin && pin.parts;
    if (!parts || !parts.length) return false;
    var lastPart = parts.length;
    var lastStep = stepCount(parts, lastPart);
    if (Number(pin.part) !== lastPart || Number(pin.step) !== lastStep) return false;
    return clientConfirmed(intent, lastClientText);
  }

  function otherCandidates(hits, pinnedUrl) {
    return (hits || []).filter(function (hit) {
      return hit && (hit.url || hit.title) !== pinnedUrl;
    }).slice(0, 3).map(function (hit) {
      return { title: hit.title, url: hit.url, score: hit.score, router: hit.router || '' };
    });
  }

  function applyProcedureAction(state, action) {
    action = action || {};
    if (action.type === 'clear' || action.type === 'unpin') return action.type === 'unpin' ? { declined: true } : null;
    if (action.type === 'change') {
      var opened = {};
      Object.keys(state || {}).forEach(function (key) { opened[key] = state[key]; });
      opened.changeOpen = true;
      return opened;
    }
    if (action.type === 'pick') {
      return { url: action.url || '', title: action.title || '', part: 1, step: 1, pinned: true };
    }
    if (action.type === 'keep') {
      var kept = {};
      Object.keys(state || {}).forEach(function (key) { kept[key] = state[key]; });
      kept.newTopic = false;
      return kept;
    }
    if (action.type === 'move') {
      var moved = {};
      Object.keys(state || {}).forEach(function (key) { moved[key] = state[key]; });
      var place = shiftPlace(state && state.parts, { part: state.part, step: state.step }, action.delta);
      moved.part = place.part;
      moved.step = place.step;
      moved.partTotal = stepCount(state && state.parts, place.part);
      moved.manual = true;
      moved.stepKnown = true;
      moved.mechanism = 'manual';
      moved.given = { part: place.part, step: place.step };
      moved.copiedStep = null;
      return moved;
    }
    if (action.type === 'copy') {
      var copied = {};
      Object.keys(state || {}).forEach(function (key) { copied[key] = state[key]; });
      if (!state || !state.stepKnown || !validPlace(state.parts, state)) return copied;
      copied.copiedStep = { part: state.part, step: state.step };
      copied.copiedAgentCount = Number(action.agentCount) || 0;
      copied.given = { part: state.part, step: state.step };
      copied.mechanism = 'copied draft';
      copied.stepKnown = true;
      return copied;
    }
    return state || null;
  }

  root.Afrihelp.applyProcedureAction = applyProcedureAction;
  root.Afrihelp.parseProcedureLists = parseProcedureLists;
  root.Afrihelp.parseNumberedSteps = parseNumberedSteps;
  root.Afrihelp.flattenProcedure = flattenProcedure;
  root.Afrihelp.articleParts = articleParts;
  root.Afrihelp.articleSteps = articleSteps;
  root.Afrihelp.articleText = articleText;
  root.Afrihelp.shouldPin = shouldPin;
  root.Afrihelp.acceptTrackedPlace = acceptTrackedPlace;
  root.Afrihelp.shiftPlace = shiftPlace;
  root.Afrihelp.matchAgentSteps = matchAgentSteps;
  root.Afrihelp.scoreStepQuery = scoreStepQuery;
  root.Afrihelp.setStepCorpus = setStepCorpus;
  root.Afrihelp.askStepDone = askStepDone;
  root.Afrihelp.followStepPointer = followStepPointer;
  root.Afrihelp.pinnedSource = pinnedSource;
  root.Afrihelp.looksLikeNewTopic = looksLikeNewTopic;
  root.Afrihelp.procedureComplete = procedureComplete;
  root.Afrihelp.otherProcedureCandidates = otherCandidates;
  root.Afrihelp.clientMessageCount = clientMessageCount;
  root.Afrihelp.agentMessageCount = agentMessageCount;
  root.Afrihelp.STEP_MATCH_THRESHOLD = STEP_MATCH_THRESHOLD;
  root.Afrihelp.STEP_MATCH_MARGIN = STEP_MATCH_MARGIN;
  root.Afrihelp.STEP_UNIVERSAL_SHARE = STEP_UNIVERSAL_SHARE;
  root.Afrihelp.STEP_MIN_CONTENT = STEP_MIN_CONTENT;
  root.Afrihelp.DONE_SCHEMA = DONE_SCHEMA;
})(typeof globalThis !== 'undefined' ? globalThis : this);
