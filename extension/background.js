// Service worker only opens the side panel. Drafting runs in the side panel
// page, because Chrome kills long Ollama calls that stay in this worker.
function enableActionClick() {
  if (!chrome.sidePanel || !chrome.sidePanel.setPanelBehavior) return;
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(function () {});
}

enableActionClick();
chrome.runtime.onInstalled.addListener(enableActionClick);

chrome.commands.onCommand.addListener(async function (command) {
  if (command !== 'open-side-panel') return;
  try {
    var tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    var tab = tabs && tabs[0];
    if (!tab || tab.id == null) return;
    await chrome.sidePanel.open({ tabId: tab.id });
  } catch (error) {}
});
