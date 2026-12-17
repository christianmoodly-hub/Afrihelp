(function () {
  var lastSignature = '';

  function signature(result) {
    if (!result) return '';
    return [
      result.kind || '',
      result.tabName || '',
      result.clientKey || '',
      result.count || 0,
      (result.lines && result.lines.length) || 0
    ].join('|');
  }

  function read(options) {
    return Afrihelp.mojo.readMojo(document, options || {});
  }

  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || message.type !== 'read-mojo') return undefined;
    var options = {
      includeNotes: !!(message.includeNotes || message.includeMojoNotes),
      salt: message.salt || ''
    };
    read(options).then(function (result) {
      sendResponse(result);
    }).catch(function () {
      sendResponse({
        ok: false,
        kind: '',
        text: '',
        count: 0,
        reason: 'The Mojo reader failed. Refresh the tab and try again.',
        lines: [],
        clientKey: '',
        identity: null
      });
    });
    return true;
  });

  setInterval(function () {
    read({ includeNotes: true }).then(function (result) {
      if (!result) return;
      var next = signature(result);
      if (next === lastSignature) return;
      lastSignature = next;
      chrome.runtime.sendMessage({ type: 'mojo-updated', mojo: result }).catch(function () {});
    }).catch(function () {});
  }, 2000);
})();
