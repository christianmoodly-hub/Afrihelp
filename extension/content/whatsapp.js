(function () {
  var browserApi = globalThis.browser || globalThis.chrome;
  var lastSignature = '';

  function textOf(node) {
    var selectable = node.querySelector('span.selectable-text');
    if (selectable && selectable.innerText) return selectable.innerText;
    var copy = node.querySelector('span[dir="ltr"], span[dir="rtl"]');
    if (copy && copy.innerText) return copy.innerText;
    return node.innerText || '';
  }

  function authorOf(pre) {
    var match = /\]\s*(.+?):\s*$/.exec(String(pre || '').trim());
    return match ? match[1].trim() : '';
  }

  function samePerson(left, right) {
    var a = String(left || '').toLowerCase().replace(/\s+/g, ' ').trim();
    var b = String(right || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!a || !b) return false;
    return a === b || a.indexOf(b) !== -1 || b.indexOf(a) !== -1;
  }

  // The open chat's header is the client. Your own messages use a different
  // name in WhatsApp ("You", or your profile name), and newer WhatsApp Web
  // no longer puts message-out on every outgoing bubble.
  function speaker(node, title) {
    if (node.closest('.message-out')) return 'you';
    var idNode = node.closest('[data-id]');
    var id = idNode ? (idNode.getAttribute('data-id') || '') : '';
    if (id.indexOf('true_') === 0) return 'you';
    if (id.indexOf('false_') === 0) return 'client';
    var preNode = node.closest('[data-pre-plain-text]') || node.querySelector('[data-pre-plain-text]');
    var author = authorOf(preNode && preNode.getAttribute('data-pre-plain-text'));
    if (/^you$/i.test(author)) return 'you';
    if (author && title && samePerson(author, title)) return 'client';
    if (author && title) return 'you';
    return node.closest('.message-in') ? 'client' : 'you';
  }

  function readChat() {
    var main = document.querySelector('#main');
    if (!main) return { ok: false, reason: 'Open a chat in WhatsApp Web first.' };
    var titleEl = main.querySelector('header span[title]') || main.querySelector('header span[dir="auto"]');
    var title = titleEl ? (titleEl.getAttribute('title') || titleEl.textContent || '') : '';
    var messages = [];
    var seen = {};
    var nodes = main.querySelectorAll('[data-pre-plain-text]');
    if (!nodes.length) nodes = main.querySelectorAll('div.message-in, div.message-out');
    nodes.forEach(function (node) {
      if (node.closest('footer')) return;
      var raw = textOf(node);
      var text = Afrihelp.redact(raw).replace(/\s+/g, ' ').trim();
      if (!text) return;
      var from = speaker(node, title);
      var key = from + '|' + text;
      if (seen[key]) return;
      seen[key] = 1;
      messages.push({ from: from, text: text.slice(0, 800) });
    });
    return {
      ok: true,
      title: Afrihelp.redact(title).replace(/\s+/g, ' ').trim().slice(0, 80),
      messages: messages.slice(-20)
    };
  }

  browserApi.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || message.type !== 'read-chat') return undefined;
    sendResponse(readChat());
    return undefined;
  });

  setInterval(function () {
    var chat = readChat();
    if (!chat.ok) return;
    var last = chat.messages[chat.messages.length - 1];
    var signature = chat.messages.length + '|' + (last ? last.from + ':' + last.text : '') + '|' + chat.title;
    if (signature === lastSignature) return;
    lastSignature = signature;
    browserApi.runtime.sendMessage({ type: 'chat-updated', chat: chat }).catch(function () {});
  }, 2000);
})();
