// Service worker only opens the side panel. Drafting runs in the side panel
// page, because Chrome kills long Ollama calls that stay in this worker.
function enableActionClick() {
  if (!chrome.sidePanel || !chrome.sidePanel.setPanelBehavior) return;
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(function () {});
}

enableActionClick();
chrome.runtime.onInstalled.addListener(enableActionClick);

// sidePanel.open() must run in this turn. Awaiting a tab query spends the
// keypress, and Chrome then rejects the open. The command event already
// passes the tab.
chrome.commands.onCommand.addListener(function (command, tab) {
  if (command !== 'open-side-panel') return;
  if (!tab || tab.id == null) return;
  var opening = chrome.sidePanel.open({ tabId: tab.id });
  if (opening && typeof opening.catch === 'function') opening.catch(function () {});
});
