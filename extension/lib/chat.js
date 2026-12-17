(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var TAIL_COUNT = 12;
  var CHAR_BUDGET = 3200;

  function normalise(text) {
    return String(text || '').replace(/[\u2018\u2019]/g, "'");
  }

  function bare(text) {
    return normalise(text).replace(/[^\w\s]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function isSystemText(text) {
    var value = normalise(text);
    if (/can'?t wait to help you out/i.test(value)) return true;
    if (/reply with\s+close\b/i.test(value)) return true;
    if (/my name is\b/i.test(value) && /pleasure to help you out today/i.test(value)) return true;
    if (/please wait while we connect/i.test(value)) return true;
    if (/an agent will be with you/i.test(value)) return true;
    if (/you are (?:now )?(?:number|next) in (?:the )?queue/i.test(value)) return true;
    if (/thank you for waiting/i.test(value)) return true;
    if (/messages and calls are end-to-end encrypted/i.test(value)) return true;
    if (/end-to-end encrypted\.?\s*only people in this chat/i.test(value)) return true;
    return false;
  }

  function isGreeting(text) {
    return /^(hi|hello|hey|howzit|good morning|good afternoon|good evening|how are you|morning|afternoon)$/.test(bare(text));
  }

  function isAck(text) {
    return /^(ok|okay|yes|yeah|yep|no|nope|thanks|thank you|cool|sure|alright|noted)$/.test(bare(text));
  }

  function isNudge(text) {
    return /\b(i'?m still here|still here|are you there|anyone there|hello\?)\b/i.test(normalise(text));
  }

  function isThirdParty(text) {
    var value = normalise(text);
    if (/\b(husband|wife|spouse|partner|mother|father|mom|dad|son|daughter|brother|sister)('s|s)? name\b/i.test(value)) return true;
    if (/\bnot in my name\b/i.test(value)) return true;
    if (/\b(someone else|another person)('s|s)? name\b/i.test(value)) return true;
    return false;
  }

  function saysNoId(text) {
    var value = normalise(text);
    if (/\bno id\b/i.test(value)) return true;
    var missing = /\b(do not have|don't have|dont have|haven't got|have not got|can't find|cannot find|don't know|dont know|do not know|lost)\b/i.test(value);
    var aboutId = /\b(id number|identity number|\bid\b)/i.test(value);
    return missing && aboutId;
  }

  function hasId(text) {
    var value = String(text || '');
    if (/\[id\]/i.test(value)) return true;
    return /(?<!\d)\d(?:[\s-]?\d){12}(?!\d)/.test(value);
  }

  function isProblemMessage(message) {
    if (!message || message.from !== 'client' || message.system || message.keepalive) return false;
    var text = message.text || '';
    if (!text || text === '[client sent an image]') return false;
    if (isGreeting(text) || isAck(text) || isNudge(text)) return false;
    return true;
  }

  function annotateMessage(message) {
    if (!message) return null;
    var text = String(message.text || '').replace(/\s+/g, ' ').trim();
    var from = message.from === 'agent' ? 'you' : (message.from || 'client');
    // Bot intake lines stay labelled bot so stage logic never treats them as the agent.
    if (from === 'bot') {
      if (!text && message.image) text = '[client sent an image]';
      if (!text) return null;
      return {
        id: message.id || '',
        from: 'bot',
        text: text,
        time: message.time || '',
        image: !!message.image || text === '[client sent an image]',
        system: false,
        keepalive: false
      };
    }
    var system = from === 'system' || !!message.system || isSystemText(text);
    var keepalive = !system && from === 'you' && /^\.+$/.test(text);
    if (!text && message.image) text = '[client sent an image]';
    if (!text) return null;
    return {
      id: message.id || '',
      from: system ? 'system' : from,
      text: text,
      time: message.time || '',
      image: !!message.image || text === '[client sent an image]',
      system: system,
      keepalive: keepalive
    };
  }

  function dedupeMessages(messages) {
    var seen = {};
    var out = [];
    (messages || []).forEach(function (message) {
      if (!message) return;
      if (message.id) {
        if (seen[message.id]) return;
        seen[message.id] = 1;
      }
      out.push(message);
    });
    return out;
  }

  function textSize(items) {
    var size = 0;
    for (var i = 0; i < items.length; i++) size += String(items[i].text || '').length + 24;
    return size;
  }

  function trimToBudget(messages, pinned) {
    var chosen = messages.slice();
    while (chosen.length > 1 && textSize(chosen) > CHAR_BUDGET) {
      var dropAt = pinned && chosen[0] === pinned ? 1 : 0;
      if (dropAt >= chosen.length) break;
      chosen.splice(dropAt, 1);
    }
    return chosen;
  }

  function selectMessages(messages) {
    var list = messages || [];
    if (list.length <= TAIL_COUNT) return trimToBudget(list, null);
    var tail = list.slice(list.length - TAIL_COUNT);
    var head = list.slice(0, list.length - TAIL_COUNT);
    var problems = [];
    for (var i = 0; i < head.length; i++) {
      if (isProblemMessage(head[i])) problems.push(head[i]);
    }
    var pinned = problems.length ? problems[0] : null;
    return trimToBudget(problems.concat(tail), pinned);
  }

  function clipDigest(value, max) {
    var text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    if (root.Afrihelp.redact) text = root.Afrihelp.redact(text);
    if (max && text.length > max) text = text.slice(0, max);
    return text;
  }

  function whoLabel(message) {
    if (!message) return 'Client';
    if (message.from === 'you') return 'Agent';
    if (message.from === 'bot') return 'Afrihost AI';
    return 'Client';
  }

  function digest(messages, screening) {
    var list = (messages || []).filter(function (message) {
      return message && message.text && !message.system && !message.keepalive;
    });
    var lines = [];
    var problem = '';
    if (screening && screening.summary) problem = clipDigest(screening.summary, 200);
    if (!problem) {
      for (var i = 0; i < list.length; i++) {
        if (isProblemMessage(list[i])) {
          problem = clipDigest(list[i].text, 200);
          break;
        }
      }
    }
    lines.push('Problem: ' + (problem || '(none)'));

    var told = [];
    for (var t = list.length - 1; t >= 0 && told.length < 3; t--) {
      if (list[t].from === 'bot' || list[t].from === 'you') {
        told.unshift(whoLabel(list[t]) + ': ' + clipDigest(list[t].text, 150));
      }
    }
    lines.push('Already told to the client:');
    if (told.length) told.forEach(function (line) { lines.push(line); });
    else lines.push('(none)');

    var latestClient = [];
    for (var c = list.length - 1; c >= 0 && latestClient.length < 3; c--) {
      if (list[c].from === 'client') {
        latestClient.unshift('Client: ' + clipDigest(list[c].text, 150));
      }
    }
    lines.push('Latest from the client:');
    if (latestClient.length) latestClient.forEach(function (line) { lines.push(line); });
    else lines.push('(none)');

    lines.push('Recent messages:');
    list.slice(-6).forEach(function (message) {
      lines.push(whoLabel(message) + ': ' + clipDigest(message.text, 150));
    });

    var text = lines.join('\n');
    if (text.length > 1400) text = text.slice(0, 1400);
    return { text: text, problem: problem, length: text.length };
  }

  root.Afrihelp.TAIL_COUNT = TAIL_COUNT;
  root.Afrihelp.CHAR_BUDGET = CHAR_BUDGET;
  root.Afrihelp.isSystemText = isSystemText;
  root.Afrihelp.isGreeting = isGreeting;
  root.Afrihelp.isAck = isAck;
  root.Afrihelp.isNudge = isNudge;
  root.Afrihelp.isThirdParty = isThirdParty;
  root.Afrihelp.saysNoId = saysNoId;
  root.Afrihelp.hasId = hasId;
  root.Afrihelp.isProblemMessage = isProblemMessage;
  root.Afrihelp.annotateMessage = annotateMessage;
  root.Afrihelp.dedupeMessages = dedupeMessages;
  root.Afrihelp.selectMessages = selectMessages;
  root.Afrihelp.digest = digest;
})(typeof globalThis !== 'undefined' ? globalThis : this);
