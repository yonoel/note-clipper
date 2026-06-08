# Chrome Note Clipper MVP Design

Date: 2026-06-08

## Goal

Build a Chrome extension for article reading notes. The user reads an article in Chrome, selects text from the page, adds personal annotations, reviews those annotations later in the extension side panel, and exports a Markdown file into an authorized Obsidian directory.

The exported note should contain the user's notes first and the original article content after them.

## User Workflow

1. The user opens an article in Chrome.
2. The extension extracts article metadata and tries to extract the core article body.
3. The user selects text in the article.
4. A small `Annotate` button appears near the selection.
5. Clicking the button opens the extension side panel.
6. The side panel creates a new annotation with the selected quote and lets the user write a note.
7. Existing annotations for the current article are visible in the side panel.
8. The user can locate, edit, and delete annotations.
9. The draft is automatically saved by canonical URL or current URL.
10. The user exports the Markdown file to the previously authorized Obsidian directory.

## MVP Scope

The MVP includes:

- Chrome Manifest V3 extension.
- Content script that observes text selection and renders a small annotation trigger.
- Chrome side panel as the main annotation editor and review surface.
- Annotation list for the current article, including quote preview, note content, locate, edit, and delete actions.
- Page-level highlight replay when the saved quote can be matched back to the current DOM.
- Draft autosave keyed by canonical URL when available, otherwise current URL.
- First-run directory authorization for the Obsidian export folder.
- Simple editable export settings: filename template, default tags, and frontmatter fields.
- Core article extraction first, with a fallback choice when extraction fails or returns too little content.
- Markdown export with user notes before original article content.

The MVP excludes:

- Full Obsidian Web Clipper template language.
- Per-site template rules.
- A local companion service.
- Inline insertion of annotations into the original article body.
- Cross-browser support.

## Interaction Design

### Selection Trigger

When the user selects text, the content script shows a small `Annotate` button near the selection. This keeps reading interruption low. The button is only a trigger; longer editing happens in the side panel.

If the selection disappears before the user clicks the button, the trigger is dismissed.

### Side Panel

The side panel is the primary place to view and manage annotations. It contains:

- Article title, source URL, domain, draft status, and tags.
- A list of annotations for the current article.
- Each annotation shows the selected quote, note text, and actions.
- Actions: `Locate`, `Edit`, `Delete`.
- Export preview and export button.

The page highlight is only an auxiliary display. If the extension cannot re-match a saved quote to the page DOM, the side panel still remains authoritative.

## Article Extraction

The extension should prefer a Readability-style extraction path for clean article content. This keeps navigation, comments, recommendations, and sidebars out of the exported note when possible.

If extraction fails or produces content below a minimum length threshold, the side panel should clearly show that the article extraction is weak and offer fallback modes:

- Use selected text and annotations only.
- Use a broader page-to-Markdown conversion.

The extension should not silently export a bad or nearly empty original article section.

## Draft Storage

Drafts are autosaved by URL. The storage key should prefer:

1. Canonical URL from the page, if present.
2. Normalized current URL.

Draft data should include:

- Article metadata.
- User-edited title and tags.
- Annotation records.
- Extraction status and extracted article content summary.
- Export state, including last exported path or filename when available.

Small settings and draft metadata can use `chrome.storage.local`. Directory handles and larger cached data should use IndexedDB when needed.

## Annotation Data

Each annotation should store:

- Stable annotation ID.
- Selected quote text.
- User note text.
- Page URL key.
- Created timestamp.
- Updated timestamp.
- Optional selection context, such as nearby prefix/suffix text, to support best-effort re-location.

The MVP should not rely on DOM offsets alone because many sites mutate or re-render article content.

## Export Settings

Settings include:

- Authorized Obsidian export directory.
- Filename template.
- Default tags.
- Frontmatter field configuration.

Supported filename/template variables for MVP:

- `{{title}}`
- `{{date}}`
- `{{domain}}`
- `{{url}}`

The MVP does not include conditionals, per-site matching, or a full template language.

## Markdown Shape

The default export structure is:

```markdown
---
title: "{{title}}"
source: "{{url}}"
site: "{{domain}}"
created: "{{date}}"
tags: [{{tags}}]
---

## My notes

> selected quote

User annotation note.

## Original article

Extracted article body.
```

Multiple annotations are listed in the order they were created unless the user later requests manual ordering.

## Error Handling

- If the export directory permission is missing or expired, ask the user to re-authorize the directory.
- If article extraction fails, show a weak-extraction state and require a fallback choice before export.
- If the export filename already exists, use a deterministic conflict strategy such as appending a numeric suffix.
- If a saved annotation cannot be located in the current page, keep it in the side panel and mark location as unavailable.

## Testing Strategy

Manual MVP checks:

- Selection trigger appears after selecting text on a normal article page.
- Trigger opens the side panel with the selected quote.
- Annotation can be edited, deleted, and shown in the current article list.
- Draft persists after closing and reopening the page.
- Export directory authorization works.
- Markdown export includes frontmatter, annotations, and original article content.
- Weak extraction path shows a fallback instead of exporting empty content.

Automated checks should focus on:

- Template rendering.
- Filename sanitization.
- Draft serialization.
- Annotation ordering and updates.
- Markdown generation.

## Reference APIs

- Chrome side panel API: https://developer.chrome.com/docs/extensions/reference/sidePanel/
- Chrome storage API: https://developer.chrome.com/docs/extensions/reference/api/storage/
- File System Access API: https://developer.chrome.com/docs/capabilities/web-apis/file-system-access
- Mozilla Readability: https://github.com/mozilla/readability
