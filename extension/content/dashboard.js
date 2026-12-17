(function () {
  var lastSignature = '';

  function signature(chat) {
    var screening = chat && chat.screening ? chat.screening : null;
    var chip = screening && screening.chip ? screening.chip : '';
    var summary = screening && screening.summary ? screening.summary : '';
    var identity = chat && chat.identity ? chat.identity : null;
    var idPart = identity
      ? [(identity.phoneHash || ''), (identity.idHashes || []).join(','), (identity.emailHashes || []).join(',')].join('|')
      : '';
    return (chat.chatId || '') + '\n' +
      (chat.messages || []).map(function (message) {
        return (message.id || '') + '|' + message.from + '|' + message.text;
      }).join('\n') + '\n' + (chat.title || '') + '\n' + chip + '\n' + summary + '\n' + idPart;
  }

  function read(options) {
    return Afrihelp.readers.afrihostDashboard.read(options || {});
  }

  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || message.type !== 'read-chat') return undefined;
    read({ salt: message.salt || '' }).then(function (chat) {
      sendResponse(chat);
    }).catch(function () {
      sendResponse({ ok: false, reason: 'The dashboard reader failed. Refresh the tab and try again.', reader: 'afrihost-dashboard' });
    });
    return true;
  });

  setInterval(function () {
    read({}).then(function (chat) {
      if (!chat || !chat.ok) return;
      var next = signature(chat);
      if (next === lastSignature) return;
      lastSignature = next;
      chrome.runtime.sendMessage({ type: 'chat-updated', chat: chat }).catch(function () {});
    }).catch(function () {});
  }, 2000);
})();
