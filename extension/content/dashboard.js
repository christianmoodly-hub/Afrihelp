(function () {
  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || message.type !== 'read-chat') return undefined;
    try {
      sendResponse(Afrihelp.readers.afrihostDashboard.read());
    } catch (error) {
      sendResponse({ ok: false, reason: 'dashboard reader not configured yet' });
    }
    return undefined;
  });
})();
