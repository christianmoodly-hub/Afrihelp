(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var STEP_PREDICT = 24;
  var STEP_SCHEMA = {
    type: 'object',
    properties: { current_step: { type: 'integer' } },
    required: ['current_step']
  };
  var NEW_TOPIC_MARGIN = 8;

  function clip(value, max) {
    var text = String(value || '').replace(/\s+/g, ' ').trim();
    if (root.Afrihelp.redact) text = root.Afrihelp.redact(text);
    if (text.length > max) text = text.slice(0, max);
    return text;
  }

  function parseNumberedSteps(text) {
    var lines = String(text || '').split(/\n/);
    var steps = [];
    var current = null;
    lines.forEach(function (line) {
      var match = String(line || '').match(/^\s*(\d+)\.\s+(.+)/);
      if (match) {
        if (current) steps.push(current);
        current = { n: Number(match[1]), text: match[2].trim() };
        return;
      }
      if (!current) return;
      var extra = String(line || '').trim();
      if (!extra) return;
      if (/^\d+\.\d+/.test(extra)) return;
      current.text = (current.text + ' ' + extra).replace(/\s+/g, ' ').trim();
    });
    if (current) steps.push(current);
    return steps.filter(function (step) { return step.text; }).map(function (step) { return step.text; });
  }

  function articleText(chunks, url) {
    var parts = [];
    (chunks || []).forEach(function (chunk) {
      if (!chunk || chunk.url !== url) return;
      if (chunk.text) parts.push(chunk.text);
    });
    return parts.join('\n');
  }

  function articleSteps(chunks, url) {
    return parseNumberedSteps(articleText(chunks, url));
  }

  function shouldPin(input) {
    input = input || {};
    if (input.stage !== 'solving') return false;
    if (input.declined) return false;
    var score = Number(input.score);
    if (!root.Afrihelp.isConfident || !root.Afrihelp.isConfident(score)) return false;
    return (input.steps || []).length >= 3;
  }

  function stepWindow(steps, current) {
    var list = steps || [];
    var index = Math.max(1, Math.min(list.length, Number(current) || 1));
    return {
      current: index,
      total: list.length,
      currentText: list[index - 1] || '',
      nextText: index < list.length ? list[index] : '',
      titles: list.map(function (step, i) {
        return (i + 1) + '. ' + clip(step, 80);
      })
    };
  }

  function acceptTrackedStep(raw, previous, stepCount) {
    var fallback = Math.max(1, Number(previous) || 1);
    var count = Math.max(0, Number(stepCount) || 0);
    var value = raw;
    if (raw && typeof raw === 'object') value = raw.current_step;
    if (typeof value === 'string' && /^\s*-?\d+\s*$/.test(value)) value = Number(value);
    if (typeof value !== 'number' || !isFinite(value) || Math.round(value) !== value) return fallback;
    if (value < 1 || value > count) return fallback;
    return value;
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

  function stepPrompt(steps, messages) {
    var windowed = stepWindow(steps, 1);
    return [
      'Which of these steps is the client on now, or about to do?',
      'Use the latest messages. Pick the step those messages are doing, not an earlier packaging step.',
      'Steps:',
      windowed.titles.join('\n'),
      'Last messages:',
      recentStepMessages(messages).join('\n') || '(none)',
      'Reply with JSON only: {"current_step": <integer>}'
    ].join('\n');
  }

  async function trackProcedureStep(input) {
    input = input || {};
    var steps = input.steps || [];
    var previous = Math.max(1, Number(input.previous) || 1);
    if (steps.length < 3 || !root.Afrihelp.callOllama) {
      return { step: previous, ok: false, raw: '' };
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
      }, 'You track which setup step a client is on. Reply with JSON only.', stepPrompt(steps, input.messages));
      var parsed = parseStepPayload(result && result.text);
      var step = acceptTrackedStep(parsed, previous, steps.length);
      var accepted = parsed && acceptTrackedStep(parsed, -1, steps.length) !== -1;
      return { step: accepted ? step : previous, ok: !!accepted, raw: result && result.text, timings: result && result.timings };
    } catch (error) {
      if (error && error.name === 'AbortError') throw error;
      return { step: previous, ok: false, raw: '', error: error && error.message };
    }
  }

  function pinnedSource(pin) {
    if (!pin || !pin.steps || pin.steps.length < 3) return null;
    var windowed = stepWindow(pin.steps, pin.step);
    var steps = [windowed.currentText];
    if (windowed.nextText) steps.push(windowed.nextText);
    return {
      kind: 'help',
      title: pin.title,
      url: pin.url,
      router: pin.router || '',
      score: pin.score,
      pinned: true,
      step: windowed.current,
      stepTotal: windowed.total,
      stepList: windowed.titles.join(' '),
      steps: steps,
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
    if (!pin || !pin.steps || !pin.steps.length) return false;
    if (Number(pin.step) !== pin.steps.length) return false;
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
      return { url: action.url || '', title: action.title || '', step: 1, pinned: true };
    }
    if (action.type === 'keep') {
      var kept = {};
      Object.keys(state || {}).forEach(function (key) { kept[key] = state[key]; });
      kept.newTopic = false;
      return kept;
    }
    return state || null;
  }

  root.Afrihelp.applyProcedureAction = applyProcedureAction;
  root.Afrihelp.parseNumberedSteps = parseNumberedSteps;
  root.Afrihelp.articleSteps = articleSteps;
  root.Afrihelp.articleText = articleText;
  root.Afrihelp.shouldPin = shouldPin;
  root.Afrihelp.stepWindow = stepWindow;
  root.Afrihelp.acceptTrackedStep = acceptTrackedStep;
  root.Afrihelp.trackProcedureStep = trackProcedureStep;
  root.Afrihelp.pinnedSource = pinnedSource;
  root.Afrihelp.looksLikeNewTopic = looksLikeNewTopic;
  root.Afrihelp.procedureComplete = procedureComplete;
  root.Afrihelp.otherProcedureCandidates = otherCandidates;
  root.Afrihelp.STEP_SCHEMA = STEP_SCHEMA;
})(typeof globalThis !== 'undefined' ? globalThis : this);
