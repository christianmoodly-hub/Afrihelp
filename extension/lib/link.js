(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  function listOf(value) {
    if (!value) return [];
    if (Array.isArray(value)) return value.filter(Boolean).map(String);
    return [String(value)];
  }

  function hasOverlap(a, b) {
    var left = listOf(a);
    var right = listOf(b);
    if (!left.length || !right.length) return false;
    var seen = {};
    right.forEach(function (item) { seen[item] = 1; });
    return left.some(function (item) { return !!seen[item]; });
  }

  function matchIdentities(chatIdentity, mojoIdentity) {
    var chat = chatIdentity || {};
    var mojo = mojoIdentity || {};
    var chatIds = listOf(chat.idHashes);
    var mojoIds = listOf(mojo.idHash);
    if (hasOverlap(chatIds, mojoIds)) {
      return { status: 'matched', via: 'id' };
    }
    var chatEmails = listOf(chat.emailHashes);
    var mojoEmails = listOf(mojo.emailHash);
    if (hasOverlap(chatEmails, mojoEmails)) {
      return { status: 'matched', via: 'email' };
    }
    var chatPhones = listOf(chat.phoneHash);
    var mojoPhones = listOf(mojo.phoneHashes).concat(listOf(mojo.phoneHash));
    if (hasOverlap(chatPhones, mojoPhones)) {
      return { status: 'matched', via: 'phone' };
    }
    if (chatPhones.length && mojoPhones.length) {
      return { status: 'mismatch', via: '' };
    }
    return { status: 'unknown', via: '' };
  }

  function containsForbidden(value, needles) {
    var hay = '';
    function walk(node) {
      if (node == null) return;
      if (typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean') {
        hay += ' ' + String(node);
        return;
      }
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (typeof node === 'object') {
        Object.keys(node).forEach(function (key) { walk(node[key]); });
      }
    }
    walk(value);
    hay = hay.toLowerCase();
    return (needles || []).some(function (needle) {
      return hay.indexOf(String(needle || '').toLowerCase()) !== -1;
    });
  }

  // In-memory Mojo↔chat link. chatId must be non-empty or nothing is stored.
  function bindChatMojoLink(store, chatId, clientKey, via) {
    store = store || {};
    var id = String(chatId || '').trim();
    var key = String(clientKey || '').trim();
    if (!id) {
      return {
        ok: false,
        reason: 'no-chat-id',
        message: 'Could not link: no chat id for this page. Open the chat in the Afrihost dashboard.'
      };
    }
    if (!key) {
      return {
        ok: false,
        reason: 'no-client-key',
        message: 'Open a Mojo client page first'
      };
    }
    store[id] = { clientKey: key, via: via || 'agent', at: Date.now() };
    return { ok: true, link: store[id], chatId: id };
  }

  // Fallback when a reader does not supply chatId (e.g. WhatsApp Web).
  // Memory only: tab id + first client message time.
  function fallbackChatLinkId(tabId, messages) {
    var firstTime = '';
    var firstId = '';
    (messages || []).some(function (message) {
      if (!message || message.from !== 'client' || message.system) return false;
      firstTime = String(message.time || '');
      firstId = String(message.id || '');
      return true;
    });
    var tab = String(tabId || '').trim();
    if (!tab && !firstTime && !firstId) return '';
    return 'fb:' + (tab || '0') + ':' + (firstTime || 'na') + ':' + (firstId || 'na');
  }

  function resolveChatLinkId(transcript, contextChatId, tabId) {
    var fromChat = transcript && transcript.chatId ? String(transcript.chatId) : '';
    if (fromChat) return fromChat;
    var fromContext = contextChatId ? String(contextChatId) : '';
    if (fromContext) return fromContext;
    return fallbackChatLinkId(tabId, (transcript && transcript.messages) || []);
  }

  root.Afrihelp.matchIdentities = matchIdentities;
  root.Afrihelp.containsForbidden = containsForbidden;
  root.Afrihelp.bindChatMojoLink = bindChatMojoLink;
  root.Afrihelp.fallbackChatLinkId = fallbackChatLinkId;
  root.Afrihelp.resolveChatLinkId = resolveChatLinkId;
})(typeof globalThis !== 'undefined' ? globalThis : this);
