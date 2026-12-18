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

  function clientMessageCount(messages) {
    var count = 0;
    (messages || []).forEach(function (message) {
      if (message && message.from === 'client' && !message.system) count += 1;
    });
    return count;
  }

  // Closing/signoff only lasts until the client sends another message.
  function closingExpired(closingAtClientCount, messages) {
    if (closingAtClientCount == null || closingAtClientCount === '') {
      // Legacy chats saved closing without a count: expire once the latest
      // conversational message is from the client again.
      var last = lastMessage(messages);
      return !!(last && last.from === 'client');
    }
    var marked = Number(closingAtClientCount);
    if (!isFinite(marked)) return false;
    return clientMessageCount(messages) > marked;
  }

  function effectiveClosingFlags(input) {
    input = input || {};
    var closing = !!(input.closing);
    var signoff = !!(input.signoff);
    var expired = (closing || signoff) && closingExpired(input.closingAtClientCount, input.messages || []);
    if (expired) {
      return { closing: false, signoff: false, expired: true, sticky: false };
    }
    return { closing: closing, signoff: signoff, expired: false, sticky: closing || signoff };
  }

  function shouldClassifyIntent(input) {
    input = input || {};
    var messages = input.messages || [];
    var flags = effectiveClosingFlags({
      closing: input.closing,
      signoff: input.signoff,
      closingAtClientCount: input.closingAtClientCount,
      messages: messages
    });
    // Sticky closing/signoff (no newer client message) skips intent; expired flags do not.
    if (flags.sticky) return false;
    var last = lastMessage(messages);
    if (!last || last.from !== 'client') return false;
    if (!agentHasSpoken(messages)) return false;
    var stage = input.stage || '';
    // After closing expired, analyse is re-run without closing, so stage is solving/verified/takeover.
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

  // Shared word sequences, not bag-of-words: a short follow-up that reuses
  // article vocabulary must not look like a copy of the earlier steps.
  var REPEAT_NGRAM_SIZE = 4;
  var REPEAT_NGRAM_THRESHOLD = 0.5;
  var REPEAT_MIN_WORDS = 8;

  var CLARIFY_VARIANTS = [
    'Please tell me what you see on the screen at the step that failed, and I will take the next smaller step with you.',
    'What happened at the step that did not work, and what do you see now? I will give you a smaller next step.',
    'Please say which step failed and what is on the screen there, and I will try another route with you.'
  ];

  function normalisedWords(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
  }

  function wordNgrams(text, size) {
    size = size || REPEAT_NGRAM_SIZE;
    var words = normalisedWords(text);
    var grams = [];
    for (var i = 0; i + size <= words.length; i++) {
      grams.push(words.slice(i, i + size).join(' '));
    }
    return grams;
  }

  function ngramOverlapRatio(draft, priors) {
    var draftWords = normalisedWords(draft);
    if (draftWords.length < REPEAT_MIN_WORDS) return 0;
    var draftGrams = wordNgrams(draft, REPEAT_NGRAM_SIZE);
    if (!draftGrams.length) return 0;
    var priorSet = {};
    (priors || []).forEach(function (text) {
      wordNgrams(text, REPEAT_NGRAM_SIZE).forEach(function (gram) {
        priorSet[gram] = true;
      });
    });
    var hits = 0;
    draftGrams.forEach(function (gram) {
      if (priorSet[gram]) hits += 1;
    });
    return hits / draftGrams.length;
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
    threshold = threshold == null ? REPEAT_NGRAM_THRESHOLD : threshold;
    var recent = recentAgentTexts(messages, 3);
    if (!recent.length) return false;
    return ngramOverlapRatio(draft, recent) >= threshold;
  }

  function hashSeed(text) {
    var value = 0;
    var raw = String(text || '');
    for (var i = 0; i < raw.length; i++) value = (value + raw.charCodeAt(i) * (i + 1)) % 9973;
    return value;
  }

  function clarifyingQuestion(messages) {
    var seed = '';
    (messages || []).forEach(function (message) {
      if (!message || !message.text) return;
      seed += whoLabel(message) + ':' + message.text + '\n';
    });
    var index = hashSeed(seed) % CLARIFY_VARIANTS.length;
    return CLARIFY_VARIANTS[index];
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

  function intentLabel(intent) {
    return INTENT_LABELS[intent] || intent || '';
  }

  root.Afrihelp.REPLY_INTENTS = INTENTS;
  root.Afrihelp.REPLY_INTENT_LABELS = INTENT_LABELS;
  root.Afrihelp.REPEAT_NGRAM_SIZE = REPEAT_NGRAM_SIZE;
  root.Afrihelp.REPEAT_NGRAM_THRESHOLD = REPEAT_NGRAM_THRESHOLD;
  root.Afrihelp.REPEAT_MIN_WORDS = REPEAT_MIN_WORDS;
  root.Afrihelp.clientMessageCount = clientMessageCount;
  root.Afrihelp.closingExpired = closingExpired;
  root.Afrihelp.effectiveClosingFlags = effectiveClosingFlags;
  root.Afrihelp.shouldClassifyIntent = shouldClassifyIntent;
  root.Afrihelp.formatIntentChat = formatIntentChat;
  root.Afrihelp.parseIntentJson = parseIntentJson;
  root.Afrihelp.classifyReplyIntent = classifyReplyIntent;
  root.Afrihelp.wordNgrams = wordNgrams;
  root.Afrihelp.ngramOverlapRatio = ngramOverlapRatio;
  root.Afrihelp.isRepeatDraft = isRepeatDraft;
  root.Afrihelp.recentAgentTexts = recentAgentTexts;
  root.Afrihelp.fixWrongProductPackage = fixWrongProductPackage;
  root.Afrihelp.clarifyingQuestion = clarifyingQuestion;
  root.Afrihelp.intentLabel = intentLabel;
  root.Afrihelp.lastConversationalMessage = lastMessage;
  root.Afrihelp.ASSESS_TIMEOUT_MS = 120000;
  root.Afrihelp.assessTimedOut = function (lastProgressAt, now, limit) {
    limit = limit == null ? 120000 : limit;
    return (Number(now) - Number(lastProgressAt)) >= limit;
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
