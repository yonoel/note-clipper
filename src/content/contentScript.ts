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
const MAX_LOCATE_QUOTE_LENGTH = 5_000;
const MAX_LOCATE_CONTEXT_LENGTH = 2_000;
const MAX_LOCATE_TEXT_NODES = 2_500;
const MAX_LOCATE_SEARCHABLE_CHARS = 250_000;
const MAX_LOCATE_OCCURRENCES = 1_000;
const LOCATE_CONTEXT_MARGIN = 32;

interface TextPosition {
  node: Text;
  offset: number;
}

interface LocateAnnotationMessage {
  type: 'locate-annotation';
  quote: unknown;
  prefix?: unknown;
  suffix?: unknown;
}

interface LocateContext {
  prefix?: string;
  suffix?: string;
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

function getTextNodesWithinBudget(): { nodes: Text[]; budgetExceeded: boolean } {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      isSkippableTextNode(node as Text) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  const nodes: Text[] = [];
  let searchableCharacters = 0;

  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    nodes.push(node);
    searchableCharacters += node.data.length;

    if (
      nodes.length > MAX_LOCATE_TEXT_NODES ||
      searchableCharacters > MAX_LOCATE_SEARCHABLE_CHARS
    ) {
      return { nodes: [], budgetExceeded: true };
    }
  }

  return { nodes, budgetExceeded: false };
}

function unwrapExistingHighlights(): void {
  for (const mark of Array.from(document.querySelectorAll<HTMLElement>(`.${HIGHLIGHT_CLASS}`))) {
    mark.replaceWith(...Array.from(mark.childNodes));
  }
}

function getSearchableText(textNodes: Text[]): { text: string; positions: TextPosition[] } {
  const positions: TextPosition[] = [];
  let text = '';
  let previousWasWhitespace = true;

  for (const node of textNodes) {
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

function findQuoteStartIndex(text: string, quote: string, context: LocateContext): number {
  if (!context.prefix && !context.suffix) return text.indexOf(quote);

  let bestIndex = -1;
  let bestScore = -1;
  let firstIndex = -1;
  let fromIndex = 0;
  let occurrences = 0;
  const bestPossibleScore = Number(Boolean(context.prefix)) + Number(Boolean(context.suffix));

  while (fromIndex <= text.length) {
    const startIndex = text.indexOf(quote, fromIndex);
    if (startIndex === -1) break;
    if (firstIndex === -1) firstIndex = startIndex;

    const afterStartIndex = startIndex + quote.length;
    let score = 0;

    if (context.prefix) {
      const prefixStartIndex = Math.max(0, startIndex - context.prefix.length - LOCATE_CONTEXT_MARGIN);
      const before = text.slice(prefixStartIndex, startIndex);
      if (before.trimEnd().endsWith(context.prefix)) score += 1;
    }

    if (context.suffix) {
      const suffixEndIndex = Math.min(
        text.length,
        afterStartIndex + context.suffix.length + LOCATE_CONTEXT_MARGIN,
      );
      const after = text.slice(afterStartIndex, suffixEndIndex);
      if (after.trimStart().startsWith(context.suffix)) score += 1;
    }

    if (score > bestScore) {
      bestIndex = startIndex;
      bestScore = score;
    }

    occurrences += 1;
    if (score === bestPossibleScore || occurrences >= MAX_LOCATE_OCCURRENCES) {
      return bestScore > 0 ? bestIndex : -1;
    }

    fromIndex = startIndex + Math.max(quote.length, 1);
  }

  return bestScore > 0 ? bestIndex : -1;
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

export function highlightQuote(quote: string, context: LocateContext = {}): boolean {
  const normalizedQuote = normalizeText(quote);
  const normalizedContext: LocateContext = {
    ...(context.prefix ? { prefix: normalizeText(context.prefix) } : {}),
    ...(context.suffix ? { suffix: normalizeText(context.suffix) } : {}),
  };
  if (!normalizedQuote || normalizedQuote.length > MAX_LOCATE_QUOTE_LENGTH) return false;

  unwrapExistingHighlights();

  const { nodes: textNodes, budgetExceeded } = getTextNodesWithinBudget();
  if (budgetExceeded) return false;

  const { text, positions } = getSearchableText(textNodes);
  const startIndex = findQuoteStartIndex(text, normalizedQuote, normalizedContext);
  if (startIndex === -1) return false;

  const endIndex = startIndex + normalizedQuote.length - 1;
  const start = positions[startIndex];
  const end = positions[endIndex];
  if (!start || !end) return false;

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
  if (
    typeof candidate.quote !== 'string' ||
    candidate.quote.length > MAX_LOCATE_QUOTE_LENGTH ||
    (candidate.prefix !== undefined &&
      (typeof candidate.prefix !== 'string' ||
        candidate.prefix.length > MAX_LOCATE_CONTEXT_LENGTH)) ||
    (candidate.suffix !== undefined &&
      (typeof candidate.suffix !== 'string' ||
        candidate.suffix.length > MAX_LOCATE_CONTEXT_LENGTH))
  ) {
    return { found: false };
  }

  return {
    found: highlightQuote(candidate.quote, {
      ...(candidate.prefix ? { prefix: candidate.prefix } : {}),
      ...(candidate.suffix ? { suffix: candidate.suffix } : {}),
    }),
  };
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
