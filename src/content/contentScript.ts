import { extractArticleFromDocument, type ExtractionResult } from '../shared/extraction';

interface AnnotationSelectionMessage {
  type: 'annotation-selection';
  payload: {
    quote: string;
    url: string;
    title: string;
    prefix?: string;
    suffix?: string;
    extractionResult?: ExtractionResult;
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

function getTextBeforeRange(container: Element, range: Range): string | undefined {
  try {
    const beforeRange = document.createRange();
    beforeRange.selectNodeContents(container);
    beforeRange.setEnd(range.startContainer, range.startOffset);
    return normalizeText(beforeRange.toString()).slice(-CONTEXT_WINDOW) || undefined;
  } catch {
    return undefined;
  }
}

function getTextAfterRange(container: Element, range: Range): string | undefined {
  try {
    const afterRange = document.createRange();
    afterRange.selectNodeContents(container);
    afterRange.setStart(range.endContainer, range.endOffset);
    return normalizeText(afterRange.toString()).slice(0, CONTEXT_WINDOW) || undefined;
  } catch {
    return undefined;
  }
}

export function getSelectionContext(selection: Selection): AnnotationSelectionMessage['payload'] | undefined {
  const quote = selection.toString().trim();
  if (!quote) return undefined;

  const range = selection.getRangeAt(0);
  const container = getRangeContainer(range);

  return {
    quote,
    url: location.href,
    title: document.title,
    prefix: getTextBeforeRange(container, range),
    suffix: getTextAfterRange(container, range),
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

function extractCurrentArticle(): ExtractionResult {
  try {
    return extractArticleFromDocument(document, location.href);
  } catch (error: unknown) {
    console.warn('[opc-note-clipper] Article extraction failed:', error);
    const url = location.href;
    const domain = location.hostname;
    return {
      metadata: {
        title: document.title || domain || url,
        url,
        domain,
      },
      extraction: {
        status: 'failed',
        markdown: '',
        textLength: 0,
        reason: 'Article extraction failed.',
      },
    };
  }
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
    const extractionResult = extractCurrentArticle();
    const message: AnnotationSelectionMessage = {
      type: 'annotation-selection',
      payload: { ...payload, extractionResult },
    };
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
