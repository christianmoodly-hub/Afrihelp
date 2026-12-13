(function () {
  var lastSignature = '';

  function signature(chat) {
    return (chat.messages || []).map(function (message) {
      return (message.id || '') + '|' + message.from + '|' + message.text;
    }).join('\n') + '\n' + (chat.title || '');
  }

  function read() {
    return Afrihelp.readers.whatsappWeb.read();
  }

  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || message.type !== 'read-chat') return undefined;
    try {
      sendResponse(read());
    } catch (error) {
      sendResponse({ ok: false, reason: 'The WhatsApp reader failed. Refresh the tab and try again.' });
    }
    return undefined;
  });

  setInterval(function () {
    var chat;
    try {
      chat = read();
    } catch (error) {
      return;
    }
    if (!chat.ok) return;
    var next = signature(chat);
    if (next === lastSignature) return;
    lastSignature = next;
    chrome.runtime.sendMessage({ type: 'chat-updated', chat: chat }).catch(function () {});
  }, 2000);
})();
