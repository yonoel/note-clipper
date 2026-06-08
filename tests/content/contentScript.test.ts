import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getSelectionContext,
  handleRuntimeLastError,
  shouldSuppressRuntimeError,
  updateTriggerPosition,
} from '../../src/content/contentScript';

describe('content script selection trigger', () => {
  afterEach(() => {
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
