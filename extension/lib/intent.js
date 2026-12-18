(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var INTENTS = ['new_question', 'not_fixed', 'thanks', 'finished'];
  var INTENT_CAP = 600;
  var INTENT_PREDICT = 20;
  var DEFAULT_INTENT = 'new_question';
  var CONNECTIVITY = ['fibre', 'fiber', 'dsl', 'lte', 'airmobile', 'voip', 'wireless', 'fixed wireless'];

  var INTENT_LABELS = {
    new_question: 'asking something new',
    not_fixed: 'saying it is not fixed',
    thanks: 'thanking you',
    finished: 'finished'
  };

  function whoLabel(message) {
    if (!message) return 'Client';
    if (message.from === 'you' || message.from === 'agent') return 'Agent';
    if (message.from === 'bot') return 'Afrihost AI';
    return 'Client';
  }

  function lastMessage(messages) {
    var list = messages || [];
    for (var i = list.length - 1; i >= 0; i--) {
      if (list[i] && list[i].text && !list[i].system && !list[i].keepalive) return list[i];
    }
    return null;
  }

  function agentHasSpoken(messages) {
    return (messages || []).some(function (message) {
      return message && message.from === 'you' && message.text && !message.system && !message.keepalive;
    });
  }

  function shouldClassifyIntent(input) {
    input = input || {};
    if (input.closing || input.signoff) return false;
    var messages = input.messages || [];
    var last = lastMessage(messages);
    if (!last || last.from !== 'client') return false;
    if (!agentHasSpoken(messages)) return false;
    var stage = input.stage || '';
    return stage === 'solving' || stage === 'verified' || stage === 'takeover';
  }

  function formatIntentChat(messages, maxChars) {
    maxChars = maxChars || INTENT_CAP;
    var list = (messages || []).filter(function (message) {
      return message && message.text && !message.system && !message.keepalive;
    });
    var tail = list.slice(-4);
    var lines = [];
    var size = 0;
    for (var i = 0; i < tail.length; i++) {
      var text = String(tail[i].text || '').replace(/\s+/g, ' ').trim();
      if (root.Afrihelp.redact) text = root.Afrihelp.redact(text);
      var line = whoLabel(tail[i]) + ': ' + text;
      if (size + line.length + 1 > maxChars) {
        var room = maxChars - size - 1;
        if (room > 20) lines.push(line.slice(0, room));
        break;
      }
      lines.push(line);
      size += line.length + 1;
    }
    return lines.join('\n') || '(none)';
  }

  function parseIntentJson(text) {
    var raw = String(text || '').trim();
    if (!raw) throw new Error('empty');
    var start = raw.indexOf('{');
    var end = raw.lastIndexOf('}');
    if (start === -1 || end === -1 || end < start) throw new Error('no-json');
    var parsed = JSON.parse(raw.slice(start, end + 1));
    var intent = String(parsed && parsed.intent || '').toLowerCase().trim();
    if (INTENTS.indexOf(intent) === -1) throw new Error('bad-intent');
    return intent;
  }

  function intentPrompt(chatBlock) {
    return [
      'Classify the client\'s latest reply in this WhatsApp support chat.',
      'Reply with JSON only: {"intent":"new_question|not_fixed|thanks|finished"}',
      'Meanings:',
      '- new_question: the client asks something new or adds a new problem.',
      '- not_fixed: the client says the steps did not work or they are confused.',
      '- thanks: the client acknowledges or thanks, and it is not clear whether they are done.',
      '- finished: the client says they need nothing more or says goodbye. Also use finished when the agent already asked if there is anything else and the client answers that they are done.',
      'Chat:',
      chatBlock
    ].join('\n');
  }

  async function classifyReplyIntent(input) {
    input = input || {};
    if (!shouldClassifyIntent(input)) {
      return { intent: null, skipped: true, timings: {}, retries: 0 };
    }
    var settings = {
      model: input.model || 'llama3.2',
      num_ctx: input.num_ctx || 4096,
      keep_alive: input.keep_alive || '30m',
      num_thread: input.num_thread,
      temperature: 0,
      num_predict: INTENT_PREDICT,
      format: 'json',
      stream: false,
      allowEmpty: true,
      signal: input.signal
    };
    var system = 'You classify support-chat replies. Reply with JSON only.';
    var prompt = intentPrompt(formatIntentChat(input.messages || [], INTENT_CAP));
    var first = await root.Afrihelp.callOllama(settings, system, prompt);
    try {
      return { intent: parseIntentJson(first && first.text), skipped: false, timings: first.timings || {}, retries: 0 };
    } catch (error) {
      var retry = await root.Afrihelp.callOllama(settings, system, intentPrompt(formatIntentChat(input.messages || [], 400)));
      try {
        return { intent: parseIntentJson(retry && retry.text), skipped: false, timings: retry.timings || {}, retries: 1 };
      } catch (retryError) {
        return {
          intent: DEFAULT_INTENT,
          skipped: false,
          timings: (retry && retry.timings) || (first && first.timings) || {},
          retries: 1,
          fallback: true
        };
      }
    }
  }

  function normalisedWords(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter(function (word) { return word.length > 2; });
  }

  function wordOverlapRatio(draft, prior) {
    var left = normalisedWords(draft);
    var right = normalisedWords(prior);
    if (!left.length || !right.length) return 0;
    var set = {};
    right.forEach(function (word) { set[word] = true; });
    var hits = 0;
    var seen = {};
    left.forEach(function (word) {
      if (seen[word]) return;
      seen[word] = true;
      if (set[word]) hits += 1;
    });
    var unique = Object.keys(seen).length;
    return unique ? hits / unique : 0;
  }

  function recentAgentTexts(messages, limit) {
    limit = limit || 3;
    var out = [];
    var list = messages || [];
    for (var i = list.length - 1; i >= 0 && out.length < limit; i--) {
      var message = list[i];
      if (!message || message.from !== 'you' || message.system || message.keepalive) continue;
      out.unshift(String(message.text || ''));
    }
    return out;
  }

  function isRepeatDraft(draft, messages, threshold) {
    threshold = threshold == null ? 0.7 : threshold;
    var recent = recentAgentTexts(messages, 3);
    if (!recent.length) return false;
    var combined = recent.join(' ');
    var againstCombined = wordOverlapRatio(draft, combined);
    if (againstCombined >= threshold) return true;
    for (var i = 0; i < recent.length; i++) {
      if (wordOverlapRatio(draft, recent[i]) >= threshold) return true;
    }
    return false;
  }

  function productKey(product) {
    var value = String(product || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!value) return '';
    if (/fibre|fiber/.test(value)) return 'fibre';
    if (/\bdsl\b/.test(value)) return 'dsl';
    if (/\blte\b|fixed wireless|wireless/.test(value)) return 'lte';
    if (/airmobile|mobile/.test(value)) return 'airmobile';
    if (/voip|voice/.test(value)) return 'voip';
    return value;
  }

  function fixWrongProductPackage(draft, product) {
    var known = productKey(product);
    if (!known) return { text: String(draft || ''), changed: false };
    var text = String(draft || '');
    var changed = false;
    var next = text.replace(/\bselect your\s+([a-z0-9][a-z0-9\s/-]{0,40}?)\s+package\b/gi, function (match, named) {
      var namedKey = productKey(named);
      if (!namedKey || namedKey === known) return match;
      var lower = String(named || '').toLowerCase();
      var hit = CONNECTIVITY.some(function (word) { return namedKey === word || lower.indexOf(word) !== -1; });
      if (!hit) return match;
      changed = true;
      return 'select your package';
    });
    return { text: next, changed: changed };
  }

  function clarifyingQuestion() {
    return 'Please tell me what you see on the screen at the step that failed, and I will take the next smaller step with you.';
  }

  function intentLabel(intent) {
    return INTENT_LABELS[intent] || intent || '';
  }

  root.Afrihelp.REPLY_INTENTS = INTENTS;
  root.Afrihelp.REPLY_INTENT_LABELS = INTENT_LABELS;
  root.Afrihelp.shouldClassifyIntent = shouldClassifyIntent;
  root.Afrihelp.formatIntentChat = formatIntentChat;
  root.Afrihelp.parseIntentJson = parseIntentJson;
  root.Afrihelp.classifyReplyIntent = classifyReplyIntent;
  root.Afrihelp.wordOverlapRatio = wordOverlapRatio;
  root.Afrihelp.isRepeatDraft = isRepeatDraft;
  root.Afrihelp.recentAgentTexts = recentAgentTexts;
  root.Afrihelp.fixWrongProductPackage = fixWrongProductPackage;
  root.Afrihelp.clarifyingQuestion = clarifyingQuestion;
  root.Afrihelp.intentLabel = intentLabel;
  root.Afrihelp.lastConversationalMessage = lastMessage;
})(typeof globalThis !== 'undefined' ? globalThis : this);
