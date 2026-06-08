import { SidePanelApp } from './sidePanelApp';

function hasChromeStorage(): boolean {
  return (
    typeof chrome !== 'undefined' &&
    typeof chrome.storage?.local?.get === 'function'
  );
}

export function renderSidePanel(root: HTMLElement): SidePanelApp | undefined {
  if (!hasChromeStorage()) {
    root.textContent = 'Note Clipper';
    return undefined;
  }

  const app = new SidePanelApp(root);
  void app.mount();
  return app;
}

const root = document.querySelector<HTMLDivElement>('#app');
if (!root) throw new Error('Missing #app root.');

renderSidePanel(root);
