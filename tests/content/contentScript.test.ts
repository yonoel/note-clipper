import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getSelectionContext,
  handleLocateAnnotationMessage,
  handleRuntimeLastError,
  highlightQuote,
  shouldSuppressRuntimeError,
  updateTriggerPosition,
} from '../../src/content/contentScript';

const originalScrollIntoView = Element.prototype.scrollIntoView;

describe('content script selection trigger', () => {
  afterEach(() => {
    Element.prototype.scrollIntoView = originalScrollIntoView;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.getSelection()?.removeAllRanges();
  });

  it('extracts context from multi-node selections', () => {
    document.title = 'Selection Fixture';
    document.body.innerHTML = `
      <article>
        <p>
          Introductory context before the first phrase
          <strong>selected across</strong>
          <em>multiple inline nodes</em>
          and closing context after the selected quote.
        </p>
      </article>
    `;

    const strongText = document.querySelector('strong')?.firstChild;
    const emText = document.querySelector('em')?.firstChild;
    if (!strongText || !emText) throw new Error('Missing fixture text nodes');

    const range = document.createRange();
    range.setStart(strongText, 0);
    range.setEnd(emText, 'multiple inline nodes'.length);

    const selection = window.getSelection();
    if (!selection) throw new Error('Missing window selection');
    selection.removeAllRanges();
    selection.addRange(range);

    const payload = getSelectionContext(selection);

    expect(payload?.quote).toBe(selection.toString().trim());
    expect(payload?.quote.replace(/\s+/g, ' ')).toBe('selected across multiple inline nodes');
    expect(payload?.prefix).toContain('Introductory context before the first phrase');
    expect(payload?.suffix).toContain('and closing context after the selected quote');
  });

  it('uses the selected occurrence context when text repeats', () => {
    document.title = 'Repeated Text Fixture';
    document.body.innerHTML = `
      <article>
        <p>Repeated phrase has first-only context before unrelated content.</p>
        <p>Second occurrence lead-in <strong>Repeated phrase</strong> second occurrence tail.</p>
      </article>
    `;

    const selectedText = document.querySelector('strong')?.firstChild;
    if (!selectedText) throw new Error('Missing repeated phrase text node');

    const range = document.createRange();
    range.selectNodeContents(selectedText);

    const selection = window.getSelection();
    if (!selection) throw new Error('Missing window selection');
    selection.removeAllRanges();
    selection.addRange(range);

    const payload = getSelectionContext(selection);

    expect(payload?.quote).toBe('Repeated phrase');
    expect(payload?.prefix).toContain('Second occurrence lead-in');
    expect(payload?.prefix).not.toContain('first-only context');
    expect(payload?.suffix).toContain('second occurrence tail');
  });

  it('suppresses only the missing listener runtime error', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(shouldSuppressRuntimeError({ message: 'Could not establish connection. Receiving end does not exist.' })).toBe(
      true,
    );
    expect(shouldSuppressRuntimeError({ message: 'Extension context invalidated.' })).toBe(false);
    handleRuntimeLastError({ message: 'Could not establish connection. Receiving end does not exist.' });
    handleRuntimeLastError({ message: 'Extension context invalidated.' });

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      '[opc-note-clipper] Failed to send annotation selection message:',
      'Extension context invalidated.',
    );
  });

  it('keeps trigger position within viewport edges', () => {
    const button = document.createElement('button');
    vi.spyOn(button, 'offsetWidth', 'get').mockReturnValue(90);
    vi.spyOn(button, 'offsetHeight', 'get').mockReturnValue(32);
    vi.stubGlobal('innerWidth', 320);
    vi.stubGlobal('innerHeight', 240);

    updateTriggerPosition(button, new DOMRect(300, 220, 20, 20));

    expect(button.style.left).toBe('222px');
    expect(button.style.top).toBe('200px');
  });

  it('highlights a located quote and scrolls it into view', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    document.body.innerHTML = '<article><p>Lead text. The target quote appears here.</p></article>';

    expect(highlightQuote('target quote')).toBe(true);

    const mark = document.querySelector('mark.opc-note-clipper-highlight');
    expect(mark?.textContent).toBe('target quote');
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' });
  });

  it('returns false when the quote is missing', () => {
    document.body.innerHTML = '<article><p>Only unrelated page text.</p></article>';

    expect(highlightQuote('missing quote')).toBe(false);

    expect(document.querySelector('.opc-note-clipper-highlight')).toBeNull();
  });

  it('rejects invalid locate messages without touching the page', () => {
    document.body.innerHTML = '<article><p>Visible quote.</p></article>';

    expect(handleLocateAnnotationMessage({ type: 'locate-annotation' })).toEqual({ found: false });
    expect(handleLocateAnnotationMessage({ type: 'other-message', quote: 'Visible quote.' })).toBeUndefined();

    expect(document.querySelector('.opc-note-clipper-highlight')).toBeNull();
  });

  it('does not nest highlights when locating the same quote repeatedly', () => {
    document.body.innerHTML = '<article><p>Repeatable quote in a paragraph.</p></article>';

    expect(highlightQuote('Repeatable quote')).toBe(true);
    expect(highlightQuote('Repeatable quote')).toBe(true);

    expect(document.querySelectorAll('mark.opc-note-clipper-highlight')).toHaveLength(1);
    expect(document.querySelector('mark mark')).toBeNull();
  });

  it('uses prefix and suffix context to locate a repeated quote occurrence', () => {
    document.body.innerHTML = `
      <article>
        <p>First lead Shared quote first tail.</p>
        <p>Second lead <strong>Shared quote</strong> second tail.</p>
      </article>
    `;

    expect(
      handleLocateAnnotationMessage({
        type: 'locate-annotation',
        quote: 'Shared quote',
        prefix: 'Second lead',
        suffix: 'second tail.',
      }),
    ).toEqual({ found: true });

    const firstParagraph = document.querySelectorAll('p')[0];
    const secondParagraph = document.querySelectorAll('p')[1];
    expect(firstParagraph.querySelector('.opc-note-clipper-highlight')).toBeNull();
    expect(secondParagraph.querySelector('.opc-note-clipper-highlight')?.textContent).toBe(
      'Shared quote',
    );
  });

  it('rejects oversized locate messages without highlighting the page', () => {
    document.body.innerHTML = '<article><p>Visible quote.</p></article>';

    expect(
      handleLocateAnnotationMessage({
        type: 'locate-annotation',
        quote: `${'x'.repeat(20_001)}`,
      }),
    ).toEqual({ found: false });

    expect(document.querySelector('.opc-note-clipper-highlight')).toBeNull();
  });

  it('returns false before mapping characters when the page scan budget is exceeded', () => {
    document.body.innerHTML = `<article>${'<span>tiny text</span>'.repeat(2_501)}</article>`;

    expect(highlightQuote('tiny text')).toBe(false);

    expect(document.querySelector('.opc-note-clipper-highlight')).toBeNull();
  });

  it('highlights a quote that spans inline sibling nodes', () => {
    document.body.innerHTML = `
      <article>
        <p>Lead <strong>spanning</strong><em> inline</em> tail.</p>
      </article>
    `;

    expect(highlightQuote('spanning inline')).toBe(true);

    const marks = Array.from(document.querySelectorAll('mark.opc-note-clipper-highlight'));
    expect(marks.map((mark) => mark.textContent).join('')).toBe('spanning inline');
  });

  it('fast-paths high-frequency short quotes when no context is provided', () => {
    document.body.innerHTML = `<article><p>${'a '.repeat(600)}target</p></article>`;
    const slice = vi.spyOn(String.prototype, 'slice');

    expect(highlightQuote('a')).toBe(true);

    const fullWindowSlices = slice.mock.calls.filter(
      ([start, end]) => typeof start === 'number' && start >= 0 && end === undefined,
    );
    expect(fullWindowSlices.length).toBeLessThanOrEqual(4);
    expect(document.querySelector('.opc-note-clipper-highlight')?.textContent).toBe('a');
  });

  it('does not fall back to the first occurrence when capped context search has no match', () => {
    document.body.innerHTML = `
      <article>
        <p>${'a unrelated '.repeat(1_100)}late context a matching tail.</p>
      </article>
    `;

    expect(
      handleLocateAnnotationMessage({
        type: 'locate-annotation',
        quote: 'a',
        prefix: 'late context',
        suffix: 'matching tail.',
      }),
    ).toEqual({ found: false });

    expect(document.querySelector('.opc-note-clipper-highlight')).toBeNull();
  });

  it('does not fall back to the first occurrence when stale context matches nothing', () => {
    document.body.innerHTML = `
      <article>
        <p>Alpha Shared quote first tail.</p>
        <p>Beta Shared quote second tail.</p>
      </article>
    `;

    expect(
      handleLocateAnnotationMessage({
        type: 'locate-annotation',
        quote: 'Shared quote',
        prefix: 'Missing prefix',
        suffix: 'Missing suffix',
      }),
    ).toEqual({ found: false });

    expect(document.querySelector('.opc-note-clipper-highlight')).toBeNull();
  });

  it('sends article extraction with the annotation selection message', async () => {
    document.title = 'Extractable Article';
    document.body.innerHTML = `
      <article>
        <h1>Extractable Article</h1>
        <p>
          Lead before <strong>selected quote</strong> and trailing context.
          ${'Readable article body content. '.repeat(40)}
        </p>
      </article>
    `;
    const sendMessage = vi.fn((_message, callback?: () => void) => callback?.());
    globalThis.chrome = {
      runtime: {
        sendMessage,
        lastError: undefined,
      },
    } as unknown as typeof chrome;
    vi.stubGlobal('innerWidth', 1024);
    vi.stubGlobal('innerHeight', 768);

    const selectedText = document.querySelector('strong')?.firstChild;
    if (!selectedText) throw new Error('Missing selected text node');
    const range = document.createRange();
    range.selectNodeContents(selectedText);
    range.getBoundingClientRect = () => new DOMRect(20, 20, 120, 20);

    const selection = window.getSelection();
    if (!selection) throw new Error('Missing window selection');
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));

    await new Promise((resolve) => window.setTimeout(resolve, 0));
    document.querySelector<HTMLButtonElement>('#opc-note-clipper-trigger')?.click();

    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'annotation-selection',
        payload: expect.objectContaining({
          quote: 'selected quote',
          extractionResult: expect.objectContaining({
            metadata: expect.objectContaining({
              title: 'Extractable Article',
              url: window.location.href,
            }),
            extraction: expect.objectContaining({
              status: 'ready',
              markdown: expect.stringContaining('Readable article body content'),
            }),
          }),
        }),
      }),
      expect.any(Function),
    );
  });

  it('sends a failed extraction result when extraction throws', async () => {
    document.title = 'Extraction Error Article';
    document.body.innerHTML = `
      <article>
        <p>Lead before <strong>selected quote</strong> and trailing context.</p>
      </article>
    `;
    const sendMessage = vi.fn((_message, callback?: () => void) => callback?.());
    globalThis.chrome = {
      runtime: {
        sendMessage,
        lastError: undefined,
      },
    } as unknown as typeof chrome;
    vi.stubGlobal('innerWidth', 1024);
    vi.stubGlobal('innerHeight', 768);
    vi.spyOn(document, 'cloneNode').mockImplementation(() => {
      throw new Error('clone failed');
    });

    const selectedText = document.querySelector('strong')?.firstChild;
    if (!selectedText) throw new Error('Missing selected text node');
    const range = document.createRange();
    range.selectNodeContents(selectedText);
    range.getBoundingClientRect = () => new DOMRect(20, 20, 120, 20);

    const selection = window.getSelection();
    if (!selection) throw new Error('Missing window selection');
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));

    await new Promise((resolve) => window.setTimeout(resolve, 0));
    document.querySelector<HTMLButtonElement>('#opc-note-clipper-trigger')?.click();

    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'annotation-selection',
        payload: expect.objectContaining({
          quote: 'selected quote',
          url: window.location.href,
          title: 'Extraction Error Article',
          prefix: 'Lead before',
          suffix: 'and trailing context.',
          extractionResult: {
            metadata: {
              title: 'Extraction Error Article',
              url: window.location.href,
              domain: window.location.hostname,
            },
            extraction: {
              status: 'failed',
              markdown: '',
              textLength: 0,
              reason: 'Article extraction failed.',
            },
          },
        }),
      }),
      expect.any(Function),
    );
  });
});
