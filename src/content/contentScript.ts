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
const HIGHLIGHT_CLASS = 'opc-note-clipper-highlight';
const CONTEXT_WINDOW = 60;
const VIEWPORT_MARGIN = 8;
const NO_RECEIVER_ERROR = 'Could not establish connection. Receiving end does not exist.';

interface TextPosition {
  node: Text;
  offset: number;
}

interface LocateAnnotationMessage {
  type: 'locate-annotation';
  quote: unknown;
}

function removeTrigger(): void {
  document.getElementById(TRIGGER_ID)?.remove();
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function isSkippableTextNode(node: Text): boolean {
  const parent = node.parentElement;
  return Boolean(
    parent?.closest(`.${HIGHLIGHT_CLASS}, script, style, noscript, textarea, input`),
  );
}

function getTextNodes(): Text[] {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      isSkippableTextNode(node as Text) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  const nodes: Text[] = [];

  while (walker.nextNode()) {
    nodes.push(walker.currentNode as Text);
  }

  return nodes;
}

function unwrapExistingHighlights(): void {
  for (const mark of Array.from(document.querySelectorAll<HTMLElement>(`.${HIGHLIGHT_CLASS}`))) {
    mark.replaceWith(...Array.from(mark.childNodes));
  }
}

function getSearchableText(): { text: string; positions: TextPosition[] } {
  const positions: TextPosition[] = [];
  let text = '';
  let previousWasWhitespace = true;

  for (const node of getTextNodes()) {
    for (let offset = 0; offset < node.data.length; offset += 1) {
      const character = node.data[offset];
      if (/\s/.test(character)) {
        if (!previousWasWhitespace) {
          text += ' ';
          positions.push({ node, offset });
          previousWasWhitespace = true;
        }
        continue;
      }

      text += character;
      positions.push({ node, offset });
      previousWasWhitespace = false;
    }
  }

  if (text.endsWith(' ')) {
    text = text.slice(0, -1);
    positions.pop();
  }

  return { text, positions };
}

function wrapTextSegment(node: Text, startOffset: number, endOffset: number): HTMLElement | undefined {
  if (endOffset <= startOffset) return undefined;

  try {
    const range = document.createRange();
    range.setStart(node, startOffset);
    range.setEnd(node, endOffset);

    const mark = document.createElement('mark');
    mark.className = HIGHLIGHT_CLASS;
    try {
      range.surroundContents(mark);
    } catch {
      mark.append(range.extractContents());
      range.insertNode(mark);
    }
    return mark;
  } catch (error: unknown) {
    console.warn('[opc-note-clipper] Failed to highlight annotation quote:', error);
    return undefined;
  }
}

export function highlightQuote(quote: string): boolean {
  const normalizedQuote = normalizeText(quote);
  if (!normalizedQuote) return false;

  unwrapExistingHighlights();

  const { text, positions } = getSearchableText();
  const startIndex = text.indexOf(normalizedQuote);
  if (startIndex === -1) return false;

  const endIndex = startIndex + normalizedQuote.length - 1;
  const start = positions[startIndex];
  const end = positions[endIndex];
  if (!start || !end) return false;

  const textNodes = getTextNodes();
  const startNodeIndex = textNodes.indexOf(start.node);
  const endNodeIndex = textNodes.indexOf(end.node);
  if (startNodeIndex === -1 || endNodeIndex === -1 || startNodeIndex > endNodeIndex) {
    return false;
  }

  const marks: HTMLElement[] = [];
  for (let nodeIndex = startNodeIndex; nodeIndex <= endNodeIndex; nodeIndex += 1) {
    const node = textNodes[nodeIndex];
    const startOffset = node === start.node ? start.offset : 0;
    const endOffset = node === end.node ? end.offset + 1 : node.data.length;
    const mark = wrapTextSegment(node, startOffset, endOffset);
    if (mark) marks.push(mark);
  }

  const firstMark = marks[0] as (HTMLElement & { scrollIntoView?: HTMLElement['scrollIntoView'] }) | undefined;
  firstMark?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  return marks.length > 0;
}

export function handleLocateAnnotationMessage(message: unknown): { found: boolean } | undefined {
  if (!message || typeof message !== 'object') return undefined;

  const candidate = message as Partial<LocateAnnotationMessage>;
  if (candidate.type !== 'locate-annotation') return undefined;
  if (typeof candidate.quote !== 'string') return { found: false };

  return { found: highlightQuote(candidate.quote) };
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

if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const response = handleLocateAnnotationMessage(message);
    if (!response) return false;

    sendResponse(response);
    return false;
  });
}
