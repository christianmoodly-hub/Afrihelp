(function () {
  var browserApi = globalThis.browser || globalThis.chrome;
  var lastSignature = '';

  function textOf(node) {
    var selectable = node.querySelector('span.selectable-text');
    if (selectable && selectable.innerText) return selectable.innerText;
    var copy = node.querySelector('.copyable-text, span.copyable-text');
    if (copy && copy.innerText) return copy.innerText;
    return '';
  }

  function readChat() {
    var main = document.querySelector('#main');
    if (!main) return { ok: false, reason: 'Open a chat in WhatsApp Web first.' };
    var titleEl = main.querySelector('header span[title]') || main.querySelector('header span[dir="auto"]');
    var title = titleEl ? (titleEl.getAttribute('title') || titleEl.textContent || '') : '';
    var messages = [];
    var nodes = main.querySelectorAll('div.message-in, div.message-out');
    nodes.forEach(function (node) {
      var raw = textOf(node);
      var text = Afrihelp.redact(raw).replace(/\s+/g, ' ').trim();
      if (!text) return;
      messages.push({
        from: node.classList.contains('message-out') ? 'you' : 'client',
        text: text.slice(0, 800)
      });
    });
    if (!messages.length) {
      main.querySelectorAll('[data-pre-plain-text]').forEach(function (node) {
        var pre = node.getAttribute('data-pre-plain-text') || '';
        var text = Afrihelp.redact(node.innerText || '').replace(/\s+/g, ' ').trim();
        if (!text) return;
        messages.push({
          from: /\bYou:/.test(pre) ? 'you' : 'client',
          text: text.slice(0, 800)
        });
      });
    }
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
