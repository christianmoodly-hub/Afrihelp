(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var INTENTS = ['new_question', 'thanks', 'finished'];
  var AGENT_STATES = ['still_working', 'asked_client_something', 'gave_answer', 'offered_more_help'];
  var INTENT_CAP = 600;
  var INTENT_PREDICT = 40;
  var AGENT_STATE_PREDICT = 40;
  var RETRY_CLIP = 200;
  var UNKNOWN_NOTE = 'Could not tell what the client meant, use the buttons';
  var DEFAULT_INTENT = 'new_question';
  var CONNECTIVITY = ['fibre', 'fiber', 'dsl', 'lte', 'airmobile', 'voip', 'wireless', 'fixed wireless'];
  var OVERRIDE_LABELS = {
    new_question: 'still solving',
    thanks: 'ask anything else',
    finished: 'sign off'
  };

  var INTENT_LABELS = {
    new_question: 'asking something new',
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

  function lastAgentMessage(messages) {
    var list = messages || [];
    for (var i = list.length - 1; i >= 0; i--) {
      var message = list[i];
      if (!message || !message.text || message.system || message.keepalive) continue;
      if (message.from === 'you' || message.from === 'agent') return message;
    }
    return null;
  }

  function normaliseIntentOverride(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var intent = String(raw.intent || '').toLowerCase().trim();
    if (intent === 'not_fixed') intent = 'new_question';
    if (INTENTS.indexOf(intent) === -1) return null;
    var marked = Number(raw.atClientCount);
    if (!isFinite(marked)) return null;
    return { atClientCount: marked, intent: intent };
  }

  // Override lasts only while the client message count is unchanged.
  function activeIntentOverride(override, messages) {
    var next = normaliseIntentOverride(override);
    if (!next) return null;
    if (clientMessageCount(messages || []) !== next.atClientCount) return null;
    return next;
  }

  function overrideNote(intent) {
    var label = OVERRIDE_LABELS[intent] || intent || '';
    return label ? ('You chose: ' + label) : '';
  }

  function problemHandled(agentState) {
    return agentState === 'offered_more_help';
  }

  function draftStageForIntent(intent) {
    if (intent === 'thanks') return 'anything-else';
    if (intent === 'finished') return 'sign-off';
    return 'solving';
  }

  // Sign-off only after anything-else. A finished reply after an answer becomes thanks.
  function gatedIntent(agentState, stepBIntent) {
    if (agentState === 'still_working' || agentState === 'asked_client_something') {
      return DEFAULT_INTENT;
    }
    var intent = stepBIntent || DEFAULT_INTENT;
    if (intent === 'finished') {
      return agentState === 'offered_more_help' ? 'finished' : 'thanks';
    }
    if (intent === 'thanks') {
      if (agentState === 'offered_more_help') return 'finished';
      if (agentState === 'gave_answer') return 'thanks';
      return DEFAULT_INTENT;
    }
    return DEFAULT_INTENT;
  }

  function nextStageRelock(state, stage, fromReplyAgain) {
    state = state || {};
    if (!fromReplyAgain) {
      return { stage: stage || '', replyAgainCount: 0, hint: false };
    }
    if (stage !== 'closing' && stage !== 'signoff') {
      return { stage: stage || '', replyAgainCount: 0, hint: false };
    }
    var count = state.stage === stage ? (Number(state.replyAgainCount) || 0) + 1 : 1;
    return { stage: stage, replyAgainCount: count, hint: count >= 2 };
  }

  function shouldClassifyIntent(input) {
    input = input || {};
    var messages = input.messages || [];
    if (activeIntentOverride(input.intentOverride, messages)) return false;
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

  function parseAgentStateJson(text) {
    var raw = String(text || '').trim();
    if (!raw) throw new Error('empty');
    var start = raw.indexOf('{');
    var end = raw.lastIndexOf('}');
    if (start === -1 || end === -1 || end < start) throw new Error('no-json');
    var parsed = JSON.parse(raw.slice(start, end + 1));
    var state = String(parsed && parsed.agent_state || '').toLowerCase().trim();
    if (AGENT_STATES.indexOf(state) === -1) throw new Error('bad-agent-state');
    return state;
  }

  function intentPrompt(chatBlock) {
    return [
      'Classify the client\'s latest reply in this WhatsApp support chat.',
      'Reply with JSON only: {"intent":"<one allowed value>"}',
      'Meanings:',
      '- new_question: the client asks something new, adds a problem, or says the earlier steps did not work.',
      '- thanks: the client acknowledges or thanks, and it is not clear whether they are done.',
      '- finished: the client says they need nothing more or says goodbye. Use finished only when the agent already asked if there is anything else.',
      'Chat:',
      chatBlock
    ].join('\n');
  }

  function formatAgentStateTurn(messages) {
    var agent = lastAgentMessage(messages);
    var client = lastMessage(messages);
    function line(who, message) {
      var text = String((message && message.text) || '').replace(/\s+/g, ' ').trim();
      if (root.Afrihelp.redact) text = root.Afrihelp.redact(text);
      return who + ': ' + text;
    }
    if (!agent || !client) return '(none)';
    return line('Agent', agent) + '\n' + line('Client', client);
  }

  function agentStateSchema() {
    return {
      type: 'object',
      properties: {
        agent_state: { type: 'string', enum: AGENT_STATES.slice() }
      },
      required: ['agent_state']
    };
  }

  function intentSchema() {
    return {
      type: 'object',
      properties: {
        intent: { type: 'string', enum: INTENTS.slice() }
      },
      required: ['intent']
    };
  }

  function clipText(text, max) {
    var value = String(text || '').replace(/\s+/g, ' ').trim();
    if (root.Afrihelp.redact) value = root.Afrihelp.redact(value);
    if (value.length > max) return value.slice(0, max);
    return value;
  }

  function formatRetryTurn(messages) {
    var agent = lastAgentMessage(messages);
    var client = lastMessage(messages);
    if (!agent || !client) return '(none)';
    return 'Agent: ' + clipText(agent.text, RETRY_CLIP) + '\nClient: ' + clipText(client.text, RETRY_CLIP);
  }

  function agentStatePrompt(turn) {
    return [
      'Look only at the agent\'s last message and the client\'s reply.',
      'Reply with JSON only: {"agent_state":"<one allowed value>"}',
      'Meanings:',
      '- still_working: the agent said it is checking, verifying, or needs a moment.',
      '- asked_client_something: the agent asked a question or asked for details.',
      '- gave_answer: the agent gave a solution, instructions, or the information asked for.',
      '- offered_more_help: the agent asked whether there is anything else.',
      'Chat:',
      turn
    ].join('\n');
  }

  function agentStateRetryPrompt(messages) {
    return [
      formatRetryTurn(messages),
      'Allowed agent_state values: still_working, asked_client_something, gave_answer, offered_more_help.'
    ].join('\n');
  }

  function intentRetryPrompt(messages) {
    return [
      formatRetryTurn(messages),
      'Allowed intent values: new_question, thanks, finished.'
    ].join('\n');
  }

  async function classifySettings(input, numPredict, schema) {
    var format = schema || 'json';
    if (root.Afrihelp.structuredFormat) format = await root.Afrihelp.structuredFormat(schema || 'json');
    else if (!schema) format = 'json';
    return {
      model: input.model || 'llama3.2',
      num_ctx: input.num_ctx || 4096,
      keep_alive: input.keep_alive || '30m',
      num_thread: input.num_thread,
      temperature: 0,
      num_predict: numPredict,
      format: format,
      stream: false,
      allowEmpty: true,
      signal: input.signal
    };
  }

  async function classifyAgentState(input) {
    input = input || {};
    var settings = await classifySettings(input, AGENT_STATE_PREDICT, agentStateSchema());
    var system = 'You classify what the agent just did. Reply with JSON only.';
    var turn = formatAgentStateTurn(input.messages || []);
    var first = await root.Afrihelp.callOllama(settings, system, agentStatePrompt(turn));
    try {
      return {
        agentState: parseAgentStateJson(first && first.text),
        timings: first.timings || {},
        retries: 0,
        raw: first && first.text,
        parseFailed: false
      };
    } catch (error) {
      var retry = await root.Afrihelp.callOllama(settings, system, agentStateRetryPrompt(input.messages || []));
      try {
        return {
          agentState: parseAgentStateJson(retry && retry.text),
          timings: retry.timings || {},
          retries: 1,
          raw: retry && retry.text,
          parseFailed: false,
          firstRaw: first && first.text,
          firstParseError: error && error.message ? error.message : 'parse-failed'
        };
      } catch (retryError) {
        return {
          agentState: null,
          timings: (retry && retry.timings) || (first && first.timings) || {},
          retries: 1,
          fallback: true,
          parseFailed: true,
          raw: retry && retry.text,
          parseError: retryError && retryError.message ? retryError.message : 'parse-failed',
          firstRaw: first && first.text,
          firstParseError: error && error.message ? error.message : 'parse-failed'
        };
      }
    }
  }

  async function classifyClientReply(input) {
    input = input || {};
    var settings = await classifySettings(input, INTENT_PREDICT, intentSchema());
    var system = 'You classify support-chat replies. Reply with JSON only.';
    var prompt = intentPrompt(formatIntentChat(input.messages || [], INTENT_CAP));
    var first = await root.Afrihelp.callOllama(settings, system, prompt);
    try {
      return {
        intent: parseIntentJson(first && first.text),
        timings: first.timings || {},
        retries: 0,
        raw: first && first.text,
        parseFailed: false
      };
    } catch (error) {
      var retry = await root.Afrihelp.callOllama(settings, system, intentRetryPrompt(input.messages || []));
      try {
        return {
          intent: parseIntentJson(retry && retry.text),
          timings: retry.timings || {},
          retries: 1,
          raw: retry && retry.text,
          parseFailed: false,
          firstRaw: first && first.text,
          firstParseError: error && error.message ? error.message : 'parse-failed'
        };
      } catch (retryError) {
        return {
          intent: null,
          unknown: true,
          timings: (retry && retry.timings) || (first && first.timings) || {},
          retries: 1,
          fallback: true,
          parseFailed: true,
          raw: retry && retry.text,
          parseError: retryError && retryError.message ? retryError.message : 'parse-failed',
          firstRaw: first && first.text,
          firstParseError: error && error.message ? error.message : 'parse-failed'
        };
      }
    }
  }

  async function classifyReplyIntent(input) {
    input = input || {};
    var override = activeIntentOverride(input.intentOverride, input.messages || []);
    if (override) {
      return {
        intent: override.intent,
        skipped: false,
        override: true,
        agentState: null,
        ranStepB: false,
        timings: {},
        retries: 0
      };
    }
    if (!shouldClassifyIntent(input)) {
      return { intent: null, skipped: true, timings: {}, retries: 0 };
    }
    var stepA = await classifyAgentState(input);
    var agentState = stepA.agentState;
    if (!agentState) {
      return {
        intent: null,
        unknown: true,
        skipped: false,
        agentState: null,
        ranStepB: false,
        timings: stepA.timings || {},
        retries: stepA.retries || 0,
        fallback: true,
        parseFailed: true,
        raw: stepA.raw,
        parseError: stepA.parseError,
        firstRaw: stepA.firstRaw,
        firstParseError: stepA.firstParseError
      };
    }
    if (agentState === 'still_working' || agentState === 'asked_client_something') {
      return {
        intent: DEFAULT_INTENT,
        skipped: false,
        agentState: agentState,
        ranStepB: false,
        timings: stepA.timings || {},
        retries: stepA.retries || 0,
        fallback: false
      };
    }
    var stepB = await classifyClientReply(input);
    if (!stepB.intent || stepB.unknown) {
      return {
        intent: null,
        unknown: true,
        skipped: false,
        agentState: agentState,
        ranStepB: true,
        timings: stepB.timings || stepA.timings || {},
        retries: (stepA.retries || 0) + (stepB.retries || 0),
        fallback: true,
        parseFailed: true,
        raw: stepB.raw,
        parseError: stepB.parseError,
        firstRaw: stepB.firstRaw,
        firstParseError: stepB.firstParseError
      };
    }
    var intent = gatedIntent(agentState, stepB.intent);
    return {
      intent: intent,
      stepBIntent: stepB.intent,
      skipped: false,
      agentState: agentState,
      ranStepB: true,
      timings: stepB.timings || stepA.timings || {},
      retries: (stepA.retries || 0) + (stepB.retries || 0),
      fallback: !!stepB.fallback,
      parseFailed: !!stepB.parseFailed,
      raw: stepB.raw,
      parseError: stepB.parseError,
      firstRaw: stepB.firstRaw,
      firstParseError: stepB.firstParseError
    };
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
  root.Afrihelp.AGENT_STATES = AGENT_STATES;
  root.Afrihelp.REPLY_INTENT_LABELS = INTENT_LABELS;
  root.Afrihelp.OVERRIDE_LABELS = OVERRIDE_LABELS;
  root.Afrihelp.lastAgentMessage = lastAgentMessage;
  root.Afrihelp.normaliseIntentOverride = normaliseIntentOverride;
  root.Afrihelp.activeIntentOverride = activeIntentOverride;
  root.Afrihelp.overrideNote = overrideNote;
  root.Afrihelp.problemHandled = problemHandled;
  root.Afrihelp.gatedIntent = gatedIntent;
  root.Afrihelp.draftStageForIntent = draftStageForIntent;
  root.Afrihelp.nextStageRelock = nextStageRelock;
  root.Afrihelp.parseAgentStateJson = parseAgentStateJson;
  root.Afrihelp.formatAgentStateTurn = formatAgentStateTurn;
  root.Afrihelp.classifyAgentState = classifyAgentState;
  root.Afrihelp.INTENT_UNKNOWN_NOTE = UNKNOWN_NOTE;
  root.Afrihelp.agentStateSchema = agentStateSchema;
  root.Afrihelp.intentSchema = intentSchema;
  root.Afrihelp.AGENT_STATE_PREDICT = AGENT_STATE_PREDICT;
  root.Afrihelp.INTENT_PREDICT = INTENT_PREDICT;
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
