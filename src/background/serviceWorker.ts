chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error: unknown) => {
      console.error('[opc-note-clipper] failed to set side panel behavior', error);
    });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'annotation-selection') return false;

  chrome.storage.local
    .set({ 'runtime:lastSelection': message.payload })
    .then(async () => {
      const [activeTab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });

      if (typeof activeTab?.windowId === 'number') {
        await chrome.sidePanel.open({ windowId: activeTab.windowId });
      }

      sendResponse({ ok: true });
    })
    .catch((error: unknown) => {
      console.error('[opc-note-clipper] failed to open side panel', error);
      sendResponse({ ok: false });
    });

  return true;
});
