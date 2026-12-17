(function (root) {
  root.Afrihelp = root.Afrihelp || {};
  root.Afrihelp.readers = root.Afrihelp.readers || {};

  // Direction rule (unverified against live data in automated tests):
  // `.chat-message.is-reply` is treated as outgoing (Afrihost AI or human agent);
  // plain `.chat-message` is the client. Confirmed only from structure dumps + ticks.

  function redactText(value) {
    var text = String(value == null ? '' : value);
    if (root.Afrihelp.redact) return root.Afrihelp.redact(text);
    return text;
  }

  function clip(value, max) {
    var text = redactText(String(value == null ? '' : value).replace(/\s+/g, ' ').trim());
    if (max && text.length > max) text = text.slice(0, max);
    return text;
  }

  function contentText(node) {
    if (!node) return '';
    var clone = node.cloneNode(true);
    Array.prototype.forEach.call(clone.querySelectorAll('br'), function (br) {
      br.parentNode.replaceChild(clone.ownerDocument.createTextNode('\n'), br);
    });
    return String(clone.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function hasAttachment(content) {
    // Unverified: attachment/media DOM has never been seen on a live dashboard chat.
    if (!content || !content.querySelector) return false;
    return !!(
      content.querySelector('img, video, audio, a') ||
      content.querySelector('[class*="attachment"], [class*="media"]')
    );
  }

  function chatIdFromLocation(loc) {
    var hash = '';
    if (loc && loc.hash) hash = String(loc.hash);
    else if (typeof location !== 'undefined' && location && location.hash) hash = String(location.hash);
    var match = /#\/agent\/chats\/(\d+)/.exec(hash);
    return match ? match[1] : '';
  }

  function readScreening(rootEl) {
    if (!rootEl || !rootEl.querySelector) return null;
    var card = rootEl.querySelector('section.screening-card');
    if (!card) return null;
    var chip = clip((card.querySelector('.screening-card-chip') || {}).textContent || '', 60);
    var summaryNode = card.querySelector('.screening-card-summary p');
    var summary = summaryNode ? clip(summaryNode.textContent || '', 300) : '';
    var facts = [];
    var identified = null;
    Array.prototype.forEach.call(card.querySelectorAll('.screening-card-fact'), function (row) {
      if (facts.length >= 4) return;
      var label = clip((row.querySelector('.screening-card-label') || {}).textContent || '', 60);
      var statusEl = row.querySelector('.screening-card-status');
      var status = clip((statusEl || {}).textContent || '', 60);
      if (statusEl && /\bis-notIdentified\b/i.test(String(statusEl.className || ''))) {
        identified = false;
      }
      if (label || status) facts.push({ label: label, status: status });
    });
    return { chip: chip, summary: summary, identified: identified, facts: facts };
  }

  function readMessages(rootEl) {
    var list = rootEl.querySelector('.chat-messages');
    if (!list) return { messages: [], clientRaw: [] };
    var messages = [];
    var clientRaw = [];
    Array.prototype.forEach.call(list.children, function (node) {
      if (!node || !node.classList) return;
      if (!node.classList.contains('chat-message')) return;
      var outgoing = node.classList.contains('is-reply');
      var content = node.querySelector('.message-content');
      var meta = node.querySelector('dl.message-meta > dt');
      var raw = contentText(content);
      var image = false;
      if (!raw && !outgoing && hasAttachment(content)) {
        image = true;
        raw = '[client sent an image]';
      }
      if (!raw) return;
      if (!outgoing) clientRaw.push(raw);
      var item = {
        id: '',
        from: outgoing ? 'you' : 'client',
        text: redactText(raw).slice(0, 800),
        time: clip((meta || {}).textContent || '', 40),
        image: image
      };
      if (root.Afrihelp.annotateMessage) {
        var annotated = root.Afrihelp.annotateMessage(item);
        if (!annotated) return;
        annotated.text = redactText(annotated.text).slice(0, 800);
        messages.push(annotated);
      } else {
        messages.push(item);
      }
    });
    return { messages: messages, clientRaw: clientRaw };
  }

  function headerPhoneRaw(doc) {
    if (!doc || !doc.querySelector) return '';
    var node = doc.querySelector('div.chat-header div.client-details span.formatted-number') ||
      doc.querySelector('div.client-details span.formatted-number');
    return node ? String(node.textContent || '').trim() : '';
  }

  async function readIdentity(doc, salt, clientRawTexts) {
    var phone = '';
    var phoneDigits = root.Afrihelp.phoneLast9 ? root.Afrihelp.phoneLast9(headerPhoneRaw(doc)) : '';
    if (phoneDigits && root.Afrihelp.sha256Hex) phone = await root.Afrihelp.sha256Hex(salt, phoneDigits);
    var rawBlob = (clientRawTexts || []).join('\n');
    var ids = root.Afrihelp.extractSaIds ? root.Afrihelp.extractSaIds(rawBlob) : [];
    var emails = root.Afrihelp.extractEmails ? root.Afrihelp.extractEmails(rawBlob) : [];
    var idHashes = root.Afrihelp.hashList ? await root.Afrihelp.hashList(salt, ids) : [];
    var emailHashes = root.Afrihelp.hashList ? await root.Afrihelp.hashList(salt, emails) : [];
    return {
      phoneHash: phone || '',
      idHashes: idHashes,
      emailHashes: emailHashes
    };
  }

  function fail(reason) {
    return {
      ok: false,
      reader: 'afrihost-dashboard',
      reason: reason || 'Open a chat in the dashboard, then press Reply.',
      title: '',
      chatId: '',
      messages: [],
      screening: null
    };
  }

  async function read(doc, loc, options) {
    doc = doc || (typeof document !== 'undefined' ? document : null);
    options = options || {};
    if (!doc || !doc.querySelector) return fail('Open a chat in the dashboard, then press Reply.');

    var conversation = doc.querySelector('div.chat-conversation');
    if (!conversation) return fail('Open a chat in the dashboard, then press Reply.');

    var chatId = chatIdFromLocation(loc);
    var screening = readScreening(conversation);
    var parsed = readMessages(conversation);
    var messages = parsed.messages || [];
    if (!messages.length) {
      return {
        ok: false,
        reader: 'afrihost-dashboard',
        reason: 'No messages loaded in this chat yet.',
        title: 'Dashboard chat',
        chatId: chatId,
        messages: [],
        screening: screening,
        identity: null
      };
    }

    var identity = null;
    if (options.salt) {
      identity = await readIdentity(doc, options.salt, parsed.clientRaw || []);
    }

    return {
      ok: true,
      reader: 'afrihost-dashboard',
      title: 'Dashboard chat',
      chatId: chatId,
      messages: messages,
      screening: screening,
      identity: identity
    };
  }

  function countOutgoing(messages) {
    var count = 0;
    (messages || []).forEach(function (message) {
      if (!message) return;
      if (message.from === 'you' || message.from === 'bot' || message.from === 'agent') count += 1;
    });
    return count;
  }

  function applyBotBaseline(chat, baseline) {
    if (!chat || !chat.messages) return chat;
    baseline = Math.max(0, Number(baseline) || 0);
    var outgoingIndex = 0;
    chat.messages = chat.messages.map(function (message) {
      if (!message) return message;
      if (message.from !== 'you' && message.from !== 'bot' && message.from !== 'agent') return message;
      var copy = {};
      var key;
      for (key in message) {
        if (Object.prototype.hasOwnProperty.call(message, key)) copy[key] = message[key];
      }
      if (outgoingIndex < baseline) copy.from = 'bot';
      else copy.from = 'you';
      outgoingIndex += 1;
      return copy;
    });
    chat.botBaseline = baseline;
    return chat;
  }

  root.Afrihelp.readers.afrihostDashboard = {
    id: 'afrihost-dashboard',
    read: function (options) {
      return read(typeof document !== 'undefined' ? document : null, undefined, options || {});
    },
    readDocument: read,
    readIdentity: readIdentity,
    chatIdFromLocation: chatIdFromLocation,
    countOutgoing: countOutgoing,
    applyBotBaseline: applyBotBaseline
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
