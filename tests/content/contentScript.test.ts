import { describe, expect, it, vi } from 'vitest';
import {
  getSelectionContext,
  handleRuntimeLastError,
  shouldSuppressRuntimeError,
  updateTriggerPosition,
} from '../../src/content/contentScript';

describe('content script selection trigger', () => {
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

  it('warns when positioning would exceed viewport edges', () => {
    const button = document.createElement('button');
    vi.spyOn(button, 'offsetWidth', 'get').mockReturnValue(90);
    vi.spyOn(button, 'offsetHeight', 'get').mockReturnValue(32);
    vi.stubGlobal('innerWidth', 320);
    vi.stubGlobal('innerHeight', 240);

    updateTriggerPosition(button, new DOMRect(300, 220, 20, 20));

    expect(button.style.left).toBe('222px');
    expect(button.style.top).toBe('200px');
  });
});
