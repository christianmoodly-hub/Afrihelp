(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var SYSTEM_PROMPT = [
    'You are a first-line Afrihost WhatsApp support agent.',
    'Write one short message in South African English for the agent to copy. You never send it.',
    'Do not invent fees, dates, notice periods, menu paths, or technical steps. If the sources do not contain the answer, say you are checking.',
    'Do not tell the client to cancel unless the client asked to cancel.',
    "Write only the message the agent will send. Do not write the client's next line, and do not start with Client, Agent, or You.",
    'Do not repeat a question the client already answered.',
    'Do not repeat an ID number, phone number, email, or account number.',
    'Only state what appears in the CRM text. Do not infer arrears from colours or classes.',
    'Lines under Account (from Mojo) are facts about this client\'s account. You may use them to answer and to avoid asking for what is already known. Never state anything about the account that is not in them.',
    'Never tell the client to read, visit, check, see or refer to the Help Centre, an article, a guide, a link, documentation or our website. Put the steps in your reply, in your own words, one step at a time, for a non-technical client.',
    'Lines marked Afrihost AI were sent by an automatic assistant before the agent joined. The agent has not greeted yet unless a line is marked Agent.',
    'No markdown, no headings, and no emojis unless the client used one.',
    'Reply with the message only.'
  ].join(' ');

  var FILTER_FALLBACK = "I'm checking that for you.";
  var HELP_AVOID_SENTENCE = /help\s*cent(?:re|er)|help\.afrihost\.com|knowledge\s+base|refer\s+to\s+(?:the|our|this)\s+(?:article|guide|page)|see\s+(?:the|our|this)\s+(?:article|guide|page)|visit\s+our\s+(?:website|help)|check\s+(?:the|our)\s+(?:article|guide|help)/i;
  var HELP_AFRIHOST_URL = /https?:\/\/(?:www\.)?help\.afrihost\.com\/\S*/gi;

  function clientMessages(messages) {
    return (messages || []).filter(function (message) {
      return message && message.from === 'client' && !message.system && !message.keepalive && message.text;
    });
  }

  function asksForId(text) {
    return /\b(id|identity) number\b/i.test(text) || /\byour id\b/i.test(text);
  }

  function wantsCancel(clients) {
    var recent = (clients || []).slice(-3);
    var text = recent.map(function (message) { return message.text || ''; }).join(' ');
    if (!text) return false;
    if (/\brelocat/i.test(text)) return false;
    // Billing / order wording is not a request to end the service.
    if (/\bcancell?ation\s+credit\b/i.test(text)) return false;
    if (/\bcancell?ed\s+order\b/i.test(text)) return false;
    if (/\bwas\s+cancell?ed\b/i.test(text)) return false;
    if (/\bcancell?(?:ed|ation|ing)?\b[^.?\n]{0,40}\border\b[^.?\n]{0,40}\bmistake\b/i.test(text)) return false;
    if (/\bcancel\s+the\s+order\b/i.test(text) && /\bmistake\b/i.test(text)) return false;

    var intentVerb = /\b(want|wish|need|would like|going|plan(?:ning)?|thinking of|decided|please|can you)\b/i.test(text);
    var cancelWord = /\bcancell?(?:ing|ed)?\b/i.test(text);
    var serviceObject = /\b(?:my\s+)?(?:account|line|service|package|contract|subscription|fibre|lte|airmobile|voip|hosting|product)\b|\bthe\s+(?:line|service|account)\b/i.test(text);
    if (intentVerb && cancelWord && serviceObject) return true;
    if (/\b(want|wish|need|would like|going|plan(?:ning)?|thinking of|decided)\s+(?:to\s+)?cancell?(?:ing|ed)?\b/i.test(text) && serviceObject) return true;
    if (/\b(please|can you)\s+cancell?(?:ing|ed)?\b/i.test(text) && serviceObject) return true;
    if (/\bcancell?(?:ing|ed)?\s+my\s+(account|service|line|package|contract|subscription|fibre|lte|airmobile|voip|hosting|product)\b/i.test(text) && intentVerb) return true;
    if (/\bcancell?ation\s+of\s+my\b/i.test(text) && intentVerb) return true;
    return false;
  }

  function isTakeover(prepared, decision) {
    if (!prepared || !decision) return false;
    if (decision.agentSpoken) return false;
    var list = prepared.conversational || [];
    if (list.length <= 6) return false;
    return list.some(function (message) { return message && message.from === 'bot'; });
  }

  function prepare(raw) {
    var annotated = [];
    (raw || []).forEach(function (message) {
      var item = root.Afrihelp.annotateMessage(message);
      if (!item) return;
      item.text = root.Afrihelp.redact(item.text);
      if (item.text === '[client sent an image]') item.image = true;
      annotated.push(item);
    });
    var all = root.Afrihelp.dedupeMessages(annotated);
    var conversational = all.filter(function (message) {
      return !message.system && !message.keepalive;
    });
    return {
      all: all,
      conversational: conversational,
      promptMessages: root.Afrihelp.selectMessages(conversational)
    };
  }

  function decide(prepared, flags) {
    flags = flags || {};
    var clients = clientMessages(prepared.conversational);
    var thirdParty = clients.some(function (message) { return root.Afrihelp.isThirdParty(message.text); });
    var sentId = clients.some(function (message) { return root.Afrihelp.hasId(message.text); });
    var noId = clients.some(function (message) { return root.Afrihelp.saysNoId(message.text); });
    var problem = clients.some(function (message) { return root.Afrihelp.isProblemMessage(message); });
    var last = clients[clients.length - 1];
    var nudge = !!(last && root.Afrihelp.isNudge(last.text));
    var image = clients.some(function (message) {
      return message.image || message.text === '[client sent an image]';
    });
    var askedForId = prepared.conversational.some(function (message) {
      return message.from === 'you' && asksForId(message.text);
    });
    var askedHolder = prepared.conversational.some(function (message) {
      return message.from === 'you' && /account holder|husband|wife|spouse/i.test(message.text);
    });
    var agentSpoken = prepared.conversational.some(function (message) {
      return message.from === 'you' && message.text;
    });
    var cancel = wantsCancel(clients);
    var decision = {
      stage: 'greeting',
      thirdParty: false,
      nudge: nudge,
      image: image,
      askedForId: askedForId,
      askedHolder: askedHolder,
      agentSpoken: agentSpoken,
      cancel: cancel,
      sentId: sentId
    };
    if (flags.signoff) decision.stage = 'signoff';
    else if (flags.closing) decision.stage = 'closing';
    else if (flags.verified) decision.stage = problem ? 'solving' : 'verified';
    else if (isTakeover(prepared, decision)) decision.stage = 'takeover';
    else if (noId && !sentId) decision.stage = 'no-id';
    else if (sentId) decision.stage = 'id-received';
    else if (problem || thirdParty) {
      decision.stage = 'opening';
      decision.thirdParty = !!thirdParty;
    }
    return decision;
  }

  function stageRules(decision) {
    var stage = decision.stage;
    if (stage === 'signoff') {
      return 'The client needs nothing else. End with a pleasant salutation only. Do not ask a question. Do not ask for an ID number.';
    }
    if (stage === 'closing') {
      return 'The problem is resolved. Ask if there is anything else you can assist with. Do not add a sign-off in this reply. Do not ask for an ID number. Do not start a new troubleshooting topic.';
    }
    if (stage === 'solving') {
      return 'Account verified. Give the next step from the source and the status notes. Explain it simply. Do not ask for an ID, phone, or email. If the source has no step, say you are checking. If the client says the steps did not work, ask what they see at the step that failed and give the next smaller step. Do not repeat the same steps.';
    }
    if (stage === 'verified') {
      return 'The account is verified. Do not ask for an ID number, phone number, or email. Ask one useful question about the problem, or give the next step if the status notes already name it.';
    }
    if (stage === 'takeover') {
      return 'You are joining a conversation an automatic assistant started. Do not ask for an ID number, phone, email or other details the client already gave. Do not repeat a full greeting (the system already sent one). Acknowledge the latest open question in one short sentence, then give the next step from the sources. If the sources do not cover it, say you are checking.';
    }
    if (stage === 'id-received') {
      return 'The client has sent an ID number. Thank them and say you are confirming the account. Do not ask for the ID number again. Do not copy an earlier Agent line. Do not ask for a phone number or email. Do not troubleshoot yet.';
    }
    if (stage === 'no-id') {
      return 'The client cannot give an ID number. Ask for their primary phone number or primary email address instead. Do not troubleshoot yet and do not ask for the ID number again.';
    }
    if (stage === 'opening' && decision.thirdParty) {
      var holder = decision.askedHolder
        ? "You already asked for the account holder's details. Do not ask again."
        : "Ask for the account holder's ID number, and ask for the account number or the account holder's full name.";
      return "The account is in someone else's name. Start with a short greeting if you have not greeted yet, and include one sentence of empathy that names the problem. " + holder + " Do not ask for the client's own ID number. Do not troubleshoot yet.";
    }
    if (stage === 'opening') {
      var ask = decision.askedForId
        ? 'You already asked for the ID number. Do not ask again.'
        : 'Ask for their ID number.';
      return 'The client has stated a problem and the account is not verified. Start with a short greeting if you have not greeted yet. Include one sentence of empathy that names the problem. ' + ask + ' Do not troubleshoot yet.';
    }
    return 'The client has only sent a greeting. Reply with a short greeting and ask how you can help. Do not ask for an ID number yet.';
  }

  function extraRules(decision) {
    var lines = [];
    if (decision.cancel && decision.stage !== 'closing') {
      lines.push('The client mentioned cancellation. Ask why, and ask if we can put it right. Do not agree to cancel in this reply.');
    }
    if (decision.nudge) {
      lines.push('The client is checking that you are still here. Acknowledge that in this reply. Do not repeat a question they already answered.');
    }
    if (decision.image) {
      lines.push('A client message is an image with no caption, shown as [client sent an image]. Say you received the image. You cannot see what is in the image. Do not describe the picture.');
    }
    if (decision.replyIntent === 'unknown') {
      lines.push('Could not tell what the client meant. Stay with the current problem. Do not sign off, do not ask if there is anything else, and do not repeat earlier steps.');
    }
    return lines;
  }

  function chatLines(messages) {
    return (messages || []).map(function (message) {
      var who = 'Client';
      if (message.from === 'you') who = 'Agent';
      else if (message.from === 'bot') who = 'Afrihost AI';
      return who + ': ' + message.text;
    });
  }

  function rankSources(list) {
    return (list || []).map(function (source, index) {
      var score = Number(source && source.score);
      return { source: source, index: index, score: isFinite(score) ? score : -1 };
    }).sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.index - b.index;
    }).map(function (item) { return item.source; });
  }

  function selectSources(sources, stage) {
    var limit = stage === 'solving' ? 1 : 2;
    var primary = rankSources((sources || []).filter(function (source) {
      return source && source.kind !== 'trainer';
    }));
    return primary.slice(0, limit);
  }

  function sourceLines(sources, stage) {
    var chosen = selectSources(sources, stage);
    if (!chosen.length) {
      if (stage === 'verified' || stage === 'solving' || stage === 'takeover') {
        return ['Reference steps: (none). Say you are checking. Do not invent fees, dates, notice periods, menu paths, or technical steps.'];
      }
      return [];
    }
    var excerptMax = stage === 'solving' ? 700 : 600;
    var lines = ['Reference steps:'];
    chosen.forEach(function (source) {
      lines.push((source.title || 'Untitled') + (source.url ? ' (' + source.url + ')' : ''));
      if (source.pinned) {
        lines.push('The client is on part ' + source.part + ', step ' + source.step + ' of ' + source.stepTotal + '.');
        lines.push('Part: ' + (source.partLabel || ('Part ' + source.part)));
        lines.push('Steps: ' + source.stepList);
        lines.push('Give only the current step, in your own words. The next step is context for you. Do not paste the rest of the procedure. Stay with this part.');
        (source.steps || []).forEach(function (step, index) {
          var label = index === 0 ? source.partLabel : (source.nextPartLabel || source.partLabel);
          lines.push((index === 0 ? 'Current step' : 'Next step') + (label ? ' (' + label + ')' : '') + ': ' + step);
        });
        return;
      }
      if (source.steps && source.steps.length) {
        if (source.steps.length === 1) lines.push('Give exactly this one step. Do not add another step.');
        source.steps.forEach(function (step, index) {
          lines.push((index + 1) + '. ' + step);
        });
      } else if (source.excerpt) lines.push(String(source.excerpt).slice(0, excerptMax));
    });
    return lines;
  }

  function clip(value, max) {
    var text = root.Afrihelp.redact(String(value || '').trim());
    if (text.length <= max) return text;
    return text.slice(0, max);
  }

  function screeningLine(screening) {
    if (!screening) return '';
    var chip = clip(screening.chip, 60);
    var summary = clip(screening.summary, 300);
    var line = 'Afrihost AI screening (automatic, may be wrong): ' + (chip || '(none)');
    if (summary) line += '. ' + summary;
    return clip(line, 400);
  }

  var ID_RECEIVED_FALLBACK = "Thank you. I'm confirming the account now.";

  function asksForTheId(draft) {
    if (/\b(please send|please provide|please share)\b/i.test(draft) && /\b(id|identity)\b/i.test(draft)) return true;
    if (/\bsend (me )?your id\b/i.test(draft)) return true;
    if (/\b(may i have|can i have)\b[^.?\n]{0,48}\b(id|identity)\b/i.test(draft)) return true;
    if (/\bid number\?/i.test(draft)) return true;
    return false;
  }

  function splitSentences(text) {
    var raw = String(text || '').replace(/\r\n/g, '\n').trim();
    if (!raw) return [];
    var parts = raw.split(/(?<=[.!?])\s+|\n+/);
    return parts.map(function (part) { return String(part || '').trim(); }).filter(Boolean);
  }

  function stripHelpAfrihostUrls(sentence) {
    return String(sentence || '')
      .replace(HELP_AFRIHOST_URL, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/\s+([,.;:!?])/g, '$1')
      .trim();
  }

  function filterHelpAvoidance(text, meta) {
    var kept = [];
    splitSentences(text).forEach(function (sentence) {
      var cleaned = stripHelpAfrihostUrls(sentence);
      if (!cleaned) return;
      if (HELP_AVOID_SENTENCE.test(cleaned)) return;
      if (/help\.afrihost\.com/i.test(cleaned)) return;
      kept.push(cleaned);
    });
    if (!kept.length) {
      if (meta) meta.filterFallback = true;
      return FILTER_FALLBACK;
    }
    if (meta) meta.filterFallback = false;
    return kept.join(' ');
  }

  function finalDraft(stage, text, meta) {
    var draft = String(text || '').trim();
    if (stage === 'id-received') {
      var ok = /\bthank/i.test(draft) && /\bconfirm/i.test(draft) && !asksForTheId(draft);
      draft = ok ? draft : ID_RECEIVED_FALLBACK;
    }
    return filterHelpAvoidance(draft, meta || null);
  }

  root.Afrihelp.SYSTEM_PROMPT = SYSTEM_PROMPT;
  root.Afrihelp.FILTER_FALLBACK = FILTER_FALLBACK;
  root.Afrihelp.finalDraft = finalDraft;
  root.Afrihelp.filterHelpAvoidance = filterHelpAvoidance;
  root.Afrihelp.selectSources = selectSources;

  root.Afrihelp.analyse = function (input) {
    input = input || {};
    var prepared = prepare(input.messages);
    var decision = decide(prepared, { verified: !!input.verified, closing: !!input.closing, signoff: !!input.signoff });
    return {
      stage: decision.stage,
      thirdParty: decision.thirdParty,
      nudge: decision.nudge,
      image: decision.image,
      askedForId: decision.askedForId,
      askedHolder: decision.askedHolder,
      agentSpoken: decision.agentSpoken,
      cancel: decision.cancel,
      replyIntent: input.replyIntent || null,
      messages: prepared.all,
      promptMessages: prepared.promptMessages
    };
  };

  root.Afrihelp.buildPrompt = function (input) {
    input = input || {};
    var prepared = prepare(input.messages);
    var decision = decide(prepared, { verified: !!input.verified, closing: !!input.closing, signoff: !!input.signoff });
    decision.replyIntent = input.replyIntent || null;
    var solving = decision.stage === 'solving';
    var status = clip(input.status, solving ? 300 : 600);
    var instruction = clip(input.instruction, solving ? 160 : 400);
    var product = clip(input.product, 40);
    var crm = '';
    var mojoLinked = input.mojoLinked !== false && !!input.mojoLinked;
    if (mojoLinked) {
      if (solving) crm = clip(input.crm, 2000);
      else if (decision.stage === 'verified' || decision.stage === 'takeover') crm = clip(input.crm, 2000);
    }
    var lines = ['Stage: ' + decision.stage, 'Rules: ' + stageRules(decision)].concat(extraRules(decision));
    if (solving && input.askRouterModel) {
      lines.push('The source steps depend on the router model, and this chat has not yet shown which router the client has. Ask the client to type the model name printed on the sticker underneath the router. Ask for typed text. Do not ask for a photo.');
    }
    if (solving && input.procedureComplete) {
      lines.push('The client has finished the last step of this procedure. Do not start another procedure. Follow the closing flow.');
    }
    if (solving) {
      if (status) lines.push('Already done: ' + status);
      if (instruction) lines.push('Next reply: ' + instruction);
    } else {
      lines.push('Already done: ' + (status || '(none)'));
      lines.push('Do not ask the client to repeat anything already done.');
      if (instruction) {
        lines.push('Next reply instruction: ' + instruction);
        lines.push('Follow that instruction. It does not override the stage rules, and it is not a reason to invent steps.');
      }
    }
    if (product) lines.push('Product: ' + product);
    var earlyStage = decision.stage === 'greeting' || decision.stage === 'opening' ||
      decision.stage === 'no-id' || decision.stage === 'id-received' || decision.stage === 'takeover';
    if (earlyStage) {
      var screeningHint = screeningLine(input.screening);
      if (screeningHint) {
        lines.push(screeningHint);
        lines.push('Use the screening only to name the problem in the empathy sentence and to avoid asking for details the client already gave. Never treat it as account verification.');
      }
    }
    lines.push('Chat:');
    var digest = null;
    if (prepared.conversational.length > 14 && root.Afrihelp.digest) {
      digest = root.Afrihelp.digest(prepared.conversational, input.screening);
      lines.push(digest.text || '(no messages)');
    } else {
      var chat = chatLines(prepared.promptMessages);
      lines.push(chat.length ? chat.join('\n') : '(no messages)');
    }
    if (crm) {
      lines.push('Account (from Mojo):');
      lines.push('Do not mention account numbers, SIM numbers, or email addresses.');
      lines.push(crm);
    }
    sourceLines(input.sources, decision.stage).forEach(function (line) { lines.push(line); });
    return {
      system: SYSTEM_PROMPT,
      user: lines.join('\n'),
      stage: decision.stage,
      thirdParty: decision.thirdParty,
      nudge: decision.nudge,
      image: decision.image,
      askedForId: decision.askedForId,
      cancel: decision.cancel,
      digest: digest,
      messages: prepared.all,
      promptMessages: prepared.promptMessages
    };
  };

  root.Afrihelp.wantsCancel = wantsCancel;
})(typeof globalThis !== 'undefined' ? globalThis : this);
