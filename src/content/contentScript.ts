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
const CONTEXT_WINDOW = 60;
const VIEWPORT_MARGIN = 8;
const NO_RECEIVER_ERROR = 'Could not establish connection. Receiving end does not exist.';

function removeTrigger(): void {
  document.getElementById(TRIGGER_ID)?.remove();
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function getRangeContainer(range: Range): Element {
  const ancestor = range.commonAncestorContainer;
  const ancestorElement =
    ancestor.nodeType === Node.ELEMENT_NODE ? (ancestor as Element) : ancestor.parentElement;

  return ancestorElement?.closest('article') || ancestorElement || document.body;
}

export function getSelectionContext(selection: Selection): AnnotationSelectionMessage['payload'] | undefined {
  const quote = selection.toString().trim();
  if (!quote) return undefined;

  const range = selection.getRangeAt(0);
  const containerText = normalizeText(getRangeContainer(range).textContent || '');
  const normalizedQuote = normalizeText(quote);
  const quoteIndex = normalizedQuote ? containerText.indexOf(normalizedQuote) : -1;

  let prefix: string | undefined;
  let suffix: string | undefined;

  if (quoteIndex >= 0) {
    const quoteEnd = quoteIndex + normalizedQuote.length;
    const prefixStart = Math.max(0, quoteIndex - CONTEXT_WINDOW);
    const suffixEnd = Math.min(containerText.length, quoteEnd + CONTEXT_WINDOW);

    prefix = containerText.slice(prefixStart, quoteIndex);
    suffix = containerText.slice(quoteEnd, suffixEnd);
  }

  return {
    quote,
    url: location.href,
    title: document.title,
    prefix,
    suffix,
  };
}

export function updateTriggerPosition(button: HTMLElement, rect: DOMRect): void {
  const width = button.offsetWidth || button.getBoundingClientRect().width;
  const height = button.offsetHeight || button.getBoundingClientRect().height;
  const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
  const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN);
  const left = Math.min(Math.max(VIEWPORT_MARGIN, rect.left), maxLeft);
  const top = Math.min(Math.max(VIEWPORT_MARGIN, rect.bottom + VIEWPORT_MARGIN), maxTop);

  button.style.left = `${left}px`;
  button.style.top = `${top}px`;
}

export function shouldSuppressRuntimeError(error: chrome.runtime.LastError): boolean {
  return error.message === NO_RECEIVER_ERROR;
}

export function handleRuntimeLastError(error: chrome.runtime.LastError | undefined): void {
  if (!error || shouldSuppressRuntimeError(error)) return;
  console.warn('[opc-note-clipper] Failed to send annotation selection message:', error.message);
}

function getRangeRect(range: Range): DOMRect | undefined {
  const rangeWithRect = range as Range & { getBoundingClientRect?: () => DOMRect };
  return rangeWithRect.getBoundingClientRect?.();
}

function showTrigger(selection: Selection): void {
  removeTrigger();
  if (selection.rangeCount === 0) return;

  const payload = getSelectionContext(selection);
  if (!payload) return;

  const rect = getRangeRect(selection.getRangeAt(0));
  if (!rect) return;

  const button = document.createElement('button');
  button.id = TRIGGER_ID;
  button.className = 'opc-note-clipper-trigger';
  button.type = 'button';
  button.textContent = 'Annotate';
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', () => {
    const message: AnnotationSelectionMessage = { type: 'annotation-selection', payload };
    chrome.runtime.sendMessage(message, () => {
      handleRuntimeLastError(chrome.runtime.lastError);
    });
    removeTrigger();
  });
  document.body.append(button);
  updateTriggerPosition(button, rect);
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
