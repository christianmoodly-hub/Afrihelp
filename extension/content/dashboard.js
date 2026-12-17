(function () {
  var lastSignature = '';

  function signature(chat) {
    var screening = chat && chat.screening ? chat.screening : null;
    var chip = screening && screening.chip ? screening.chip : '';
    var summary = screening && screening.summary ? screening.summary : '';
    return (chat.chatId || '') + '\n' +
      (chat.messages || []).map(function (message) {
        return (message.id || '') + '|' + message.from + '|' + message.text;
      }).join('\n') + '\n' + (chat.title || '') + '\n' + chip + '\n' + summary;
  }

  function read() {
    return Afrihelp.readers.afrihostDashboard.read();
  }

  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || message.type !== 'read-chat') return undefined;
    try {
      sendResponse(read());
    } catch (error) {
      sendResponse({ ok: false, reason: 'The dashboard reader failed. Refresh the tab and try again.', reader: 'afrihost-dashboard' });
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
