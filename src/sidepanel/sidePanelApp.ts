import { ChromeDraftRepository } from '../shared/storage';
import type { Annotation, ArticleDraft } from '../shared/types';
import { getDraftKey } from '../shared/url';

interface SelectionPayload {
  quote: string;
  url: string;
  title: string;
  prefix?: string;
  suffix?: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function createAnnotation(selection: SelectionPayload): Annotation {
  const createdAt = nowIso();

  return {
    id: crypto.randomUUID(),
    quote: selection.quote,
    note: '',
    prefix: selection.prefix,
    suffix: selection.suffix,
    createdAt,
    updatedAt: createdAt,
  };
}

export class SidePanelApp {
  private draft?: ArticleDraft;

  constructor(
    private readonly root: HTMLElement,
    private readonly repository = new ChromeDraftRepository(),
  ) {}

  async mount(): Promise<void> {
    await this.consumeLastSelection();
    this.render();
  }

  private async consumeLastSelection(): Promise<void> {
    const result = await chrome.storage.local.get('runtime:lastSelection');
    const selection = result['runtime:lastSelection'] as SelectionPayload | undefined;
    if (!selection) return;

    const key = getDraftKey({ url: selection.url });
    const existing = await this.repository.loadDraft(key);
    const annotation = createAnnotation(selection);

    this.draft =
      existing ??
      {
        key,
        metadata: {
          title: selection.title,
          url: selection.url,
          domain: new URL(selection.url).hostname,
        },
        tags: [],
        annotations: [],
        updatedAt: nowIso(),
      };

    this.draft.annotations.push(annotation);
    this.draft.updatedAt = nowIso();
    await this.repository.saveDraft(this.draft);
    await chrome.storage.local.remove('runtime:lastSelection');
  }

  private render(): void {
    this.root.replaceChildren();

    if (!this.draft) {
      const empty = document.createElement('section');
      empty.className = 'empty';

      const title = document.createElement('h1');
      title.textContent = 'Note Clipper';

      const description = document.createElement('p');
      description.textContent = 'Select text on a page to create an annotation.';

      empty.append(title, description);
      this.root.append(empty);
      return;
    }

    const panel = document.createElement('section');
    panel.className = 'panel';

    const title = document.createElement('h1');
    title.textContent = this.draft.metadata.title;

    const source = document.createElement('p');
    source.className = 'source';
    source.textContent = this.draft.metadata.url;

    const annotationsTitle = document.createElement('h2');
    annotationsTitle.textContent = 'Annotations';

    const list = document.createElement('div');
    list.id = 'annotations';

    panel.append(title, source, annotationsTitle, list);
    this.root.append(panel);

    for (const annotation of this.draft.annotations) {
      list.append(this.createAnnotationItem(annotation));
    }
  }

  private createAnnotationItem(annotation: Annotation): HTMLElement {
    const item = document.createElement('article');
    item.className = 'annotation';

    const quote = document.createElement('blockquote');
    quote.textContent = annotation.quote;

    const textarea = document.createElement('textarea');
    textarea.setAttribute('aria-label', 'Annotation note');
    textarea.value = annotation.note;
    textarea.addEventListener('change', async () => {
      annotation.note = textarea.value;
      annotation.updatedAt = nowIso();
      this.draft!.updatedAt = nowIso();
      await this.repository.saveDraft(this.draft!);
    });

    const actions = document.createElement('div');
    actions.className = 'actions';

    const locateButton = document.createElement('button');
    locateButton.type = 'button';
    locateButton.dataset.action = 'locate';
    locateButton.textContent = 'Locate';

    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.dataset.action = 'delete';
    deleteButton.textContent = 'Delete';
    deleteButton.addEventListener('click', async () => {
      this.draft!.annotations = this.draft!.annotations.filter(
        (candidate) => candidate.id !== annotation.id,
      );
      this.draft!.updatedAt = nowIso();
      await this.repository.saveDraft(this.draft!);
      this.render();
    });

    actions.append(locateButton, deleteButton);
    item.append(quote, textarea, actions);
    return item;
  }
}
