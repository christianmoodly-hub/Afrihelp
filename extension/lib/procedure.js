(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var STEP_PREDICT = 24;
  var STEP_SCHEMA = {
    type: 'object',
    properties: {
      part: { type: 'integer' },
      step: { type: 'integer' }
    },
    required: ['part', 'step']
  };
  var NEW_TOPIC_MARGIN = 8;
  var MAX_FORWARD = 3;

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

  function smoothPlace(parts, previous, proposed, pendingBack) {
    var from = validPlace(parts, previous) ? previous : firstPlace();
    if (!validPlace(parts, proposed)) {
      return { place: from, pendingBack: null, accepted: false };
    }
    var prevOrd = ordinalOf(parts, from);
    var nextOrd = ordinalOf(parts, proposed);
    if (nextOrd > prevOrd + MAX_FORWARD) {
      return { place: placeAt(parts, prevOrd + MAX_FORWARD), pendingBack: null, accepted: true };
    }
    if (nextOrd < prevOrd) {
      if (samePlace(pendingBack, proposed)) {
        return { place: proposed, pendingBack: null, accepted: true };
      }
      return { place: from, pendingBack: { part: proposed.part, step: proposed.step }, accepted: false };
    }
    return { place: proposed, pendingBack: null, accepted: true };
  }

  function parseStepPayload(text) {
    var raw = String(text || '').trim();
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (error) {
      var match = raw.match(/\{[\s\S]*\}/);
      if (!match) return null;
      try { return JSON.parse(match[0]); } catch (inner) { return null; }
    }
  }

  function recentStepMessages(messages) {
    var lines = [];
    (messages || []).forEach(function (message) {
      if (!message || message.system || message.keepalive || !message.text) return;
      var who = 'Client';
      if (message.from === 'you' || message.from === 'agent') who = 'Agent';
      else if (message.from === 'bot') who = 'Afrihost AI';
      lines.push(who + ': ' + clip(message.text, 150));
    });
    return lines.slice(-6);
  }

  function stepPrompt(parts, messages) {
    var lines = [];
    (parts || []).forEach(function (part, partIndex) {
      (part.steps || []).forEach(function (step, stepIndex) {
        lines.push('Part ' + (partIndex + 1) + ', step ' + (stepIndex + 1) + ': ' + clip(step, 80));
      });
    });
    return [
      'Which of these steps is the client on now, or about to do?',
      'Steps:',
      lines.join('\n') || '(none)',
      'Last messages:',
      recentStepMessages(messages).join('\n') || '(none)',
      'Reply with JSON only: {"part": <integer>, "step": <integer>}'
    ].join('\n');
  }

  function clientMessageCount(messages) {
    var count = 0;
    (messages || []).forEach(function (message) {
      if (message && message.from === 'client' && message.text && !message.system && !message.keepalive) count += 1;
    });
    return count;
  }

  async function trackProcedureStep(input) {
    input = input || {};
    var parts = input.parts || [];
    var previous = validPlace(parts, input.previous) ? input.previous : firstPlace();
    if (flattenProcedure(parts).length < 3 || !root.Afrihelp.callOllama) {
      return { part: previous.part, step: previous.step, ok: false, raw: '', pendingBack: input.pendingBack || null };
    }
    var format = STEP_SCHEMA;
    if (root.Afrihelp.structuredFormat) format = await root.Afrihelp.structuredFormat(STEP_SCHEMA);
    try {
      var result = await root.Afrihelp.callOllama({
        model: input.model,
        num_ctx: input.num_ctx,
        temperature: 0,
        num_predict: STEP_PREDICT,
        keep_alive: input.keep_alive,
        num_thread: input.num_thread,
        format: format,
        stream: false,
        allowEmpty: true,
        signal: input.signal
      }, 'You track which setup step a client is on. Reply with JSON only.', stepPrompt(parts, input.messages));
      var parsed = parseStepPayload(result && result.text);
      var proposed = acceptTrackedPlace(parsed, parts, null);
      var valid = validPlace(parts, proposed) && parsed && Number(parsed.part) === proposed.part && Number(parsed.step) === proposed.step;
      if (!valid) {
        return {
          part: previous.part,
          step: previous.step,
          ok: false,
          raw: result && result.text,
          pendingBack: input.pendingBack || null,
          timings: result && result.timings
        };
      }
      var smoothed = input.manual
        ? { place: previous, pendingBack: null, accepted: true }
        : smoothPlace(parts, previous, proposed, input.pendingBack);
      return {
        part: smoothed.place.part,
        step: smoothed.place.step,
        ok: true,
        raw: result && result.text,
        proposed: proposed,
        pendingBack: smoothed.pendingBack,
        timings: result && result.timings
      };
    } catch (error) {
      if (error && error.name === 'AbortError') throw error;
      return { part: previous.part, step: previous.step, ok: false, raw: '', pendingBack: input.pendingBack || null, error: error && error.message };
    }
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
      moved.pendingBack = null;
      return moved;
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
  root.Afrihelp.smoothPlace = smoothPlace;
  root.Afrihelp.shiftPlace = shiftPlace;
  root.Afrihelp.trackProcedureStep = trackProcedureStep;
  root.Afrihelp.pinnedSource = pinnedSource;
  root.Afrihelp.looksLikeNewTopic = looksLikeNewTopic;
  root.Afrihelp.procedureComplete = procedureComplete;
  root.Afrihelp.otherProcedureCandidates = otherCandidates;
  root.Afrihelp.clientMessageCount = clientMessageCount;
  root.Afrihelp.STEP_SCHEMA = STEP_SCHEMA;
})(typeof globalThis !== 'undefined' ? globalThis : this);
