interface AnnotationSelectionMessage {
  type: 'annotation-selection';
  payload: {
    quote: string;
    url: string;
    title: string;
    prefix?: string;
    suffix?: string;
  };
}

const TRIGGER_ID = 'opc-note-clipper-trigger';

function removeTrigger(): void {
  document.getElementById(TRIGGER_ID)?.remove();
}

function getSelectionContext(selection: Selection): AnnotationSelectionMessage['payload'] | undefined {
  const quote = selection.toString().trim();
  if (!quote) return undefined;

  const range = selection.getRangeAt(0);
  const containerText = range.startContainer.textContent || '';
  const start = Math.max(0, range.startOffset - 60);
  const end = Math.min(containerText.length, range.endOffset + 60);

  return {
    quote,
    url: location.href,
    title: document.title,
    prefix: containerText.slice(start, range.startOffset),
    suffix: containerText.slice(range.endOffset, end),
  };
}

function showTrigger(selection: Selection): void {
  removeTrigger();
  if (selection.rangeCount === 0) return;

  const payload = getSelectionContext(selection);
  if (!payload) return;

  const rect = selection.getRangeAt(0).getBoundingClientRect();
  const button = document.createElement('button');
  button.id = TRIGGER_ID;
  button.className = 'opc-note-clipper-trigger';
  button.type = 'button';
  button.textContent = 'Annotate';
  button.style.left = `${Math.max(8, rect.left)}px`;
  button.style.top = `${Math.max(8, rect.bottom + 8)}px`;
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', () => {
    const message: AnnotationSelectionMessage = { type: 'annotation-selection', payload };
    chrome.runtime.sendMessage(message, () => {
      void chrome.runtime.lastError;
    });
    removeTrigger();
  });
  document.body.append(button);
}

document.addEventListener('selectionchange', () => {
  window.setTimeout(() => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) {
      removeTrigger();
      return;
    }
    showTrigger(selection);
  }, 0);
});
