(function () {
  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || message.type !== 'read-mojo') return undefined;
    var options = {
      includeNotes: !!(message.includeNotes || message.includeMojoNotes)
    };
    var result = Afrihelp.mojo.readMojo(document, options);
    sendResponse(result);
    return undefined;
  });
})();
