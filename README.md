# OPC Note Plugin

Chrome MV3 extension for selecting article text, writing annotations in a side panel, and exporting notes plus original article content to Obsidian Markdown.

## Development

```bash
npm install
npm test
npm run typecheck
npm run build
```

Load `dist/` as an unpacked extension in Chrome.

## MVP Workflow

1. Open an article in Chrome.
2. Select text on the page.
3. Click `Annotate`.
4. Review or edit annotations in the side panel.
5. Choose an Obsidian export directory.
6. Export Markdown.

Exports place `## My notes` before `## Original article`. If article extraction is weak or failed, enable `Export annotations only` before exporting.

## Notes

- Drafts are stored in `chrome.storage.local`.
- Export directory access uses the File System Access API and must be authorized from the side panel.
- Locate uses saved prefix and suffix context to avoid highlighting the wrong repeated quote when possible.
- Load the rebuilt `dist/` directory after code changes.
