# Folio Studio development map

Read the row for the task at hand. Use the [README](../README.md) for setup, provider settings, and release validation.

## Entry points and data flow

`index.html` → `src/main.jsx` → `src/App.jsx` owns sign-in, draft selection, editor navigation, and the shared profile. `src/studioPaths.js` defines editor and preview URLs. `server/index.js` serves the built editor and publishing APIs. `server/studioPages.js` maps the secondary pages. `vite.config.js` wires their development and build equivalents.

Editor changes update the shared profile. `loadProfile` in `src/templates.js` normalizes saved data. `resumeDocument` renders resume HTML and `portfolioData` resolves the template data from the same profile. The embedded portfolio preview uses origin-checked messages. Standalone portfolio and PDF tabs receive the private draft over the session's document channel. Publishing builds a static site from the selected assets and resolved portfolio data.

## Find code and checks by task

Paths below use `src/` for browser code and `tests/browser/` for browser specs unless stated otherwise.

| Task | Start with | Focused checks |
| --- | --- | --- |
| Resume editor, contact details, and rich text | `ResumeEditor.jsx` handles blocks and order. `App.jsx` handles contacts. `resumeModel.js` defines the block model, `InlineTextEditor.jsx` edits rich text, and `resumeText.js` serializes and renders inline marks. | `resume.spec.js` and `tests/unit/resume.test.js` |
| Live resume rendering and template styles | `templates.js` → `resumeDocument`. `ResumeFrame.jsx` → `updatePreview` updates the existing frame while preserving scroll. See `resumeDesigns.js`, `resumeFormatSettings.js`, and `imported/resume/` for template and formatting rules. | `resume.spec.js` |
| PDF preview, export, and version generation | `pages/resume-export.html` → `resume-export.js` → `createResumePdf.js` → `createResumePdf`. `editorDocumentChannel.js` connects to the current draft. `DrivePanel.jsx` and `resumeHistory.js` handle saving versions. | `resume.spec.js` covers selectable text, link placement, formatting, and version history |
| PDF import | `ResumeImport.jsx` → `readResumePdf.js` → `readResumePdf`, then `resumeImport.js` → `parseResumeLines`. `resumeImportReview.js` handles review; `App.jsx` → `applyResumeImport` applies accepted data. | `resume-import.spec.js` |
| Google Drive, sessions, and sync conflicts | `App.jsx` → `signIn`, `resolveDraftChoice`, and `signOut`. `driveStorage.js` → `connectDrive` and `restoreDriveSession`. See `profileDrafts.js` for draft keys and sync anchors, `DraftConflictReview.jsx` and `draftDifferences.js` for conflict review, and `drivePortrait.js` for private photo files. | `workspace.spec.js`; photo and version coverage in `portfolio.spec.js` and `resume.spec.js` |
| Portfolio editor, linked sources, and template | `DataPortfolioEditor.jsx`; `resumeConnections.js` → `makeResumeConnections`; `templates.js` → `portfolioData`. `PortfolioFrame.jsx`, `portfolio-preview.jsx`, and `portfolioNavigation.js` handle preview and navigation. Start in the relevant section editor before opening the full template in `imported/format2/upstream/App.tsx`. | `portfolio.spec.js` and `tests/unit/resume.test.js` |
| ZIP export and publishing | `PublishPortfolio.jsx` → `exportWebsite`; `exportPortfolioWebsite.js` → `buildPortfolioWebsite`. `published-portfolio.jsx` is the static runtime bundled by `build/siteExportRuntime.js`. Start in `server/publishing/*Routes.js` for OAuth or status and `*Publisher.js` for deployment. | `publishing.spec.js` and `tests/unit/publishing.test.js` |

Run one unit file with `node --test tests/unit/resume.test.js` or `node --test tests/unit/publishing.test.js`. For a browser row, substitute its spec in `npm run test:browser -- tests/browser/resume.spec.js` and add `--grep "test name"` if useful. Playwright uses mocked providers and starts a production build on port 5190 even for a single spec. CI runs lint, unit tests, and the whole browser suite.

## Technical decisions and open checks

- Preserve stable source references through section renames and reordering. Draft writes use account-specific keys and Drive revision checks. Keep draft sync, explicit resume-version saves, and public site deployment separate.
- The live resume uses the browser's HTML renderer, while direct PDF export separately converts that HTML to PDF. Precise visual parity remains an open question. Compare real output if changing typography or rendering. PDF import currently uses a text layer, and the image-only regression expects the draft to stay intact.
- Live OAuth and deployment behavior require a separate provider smoke check when those paths change. The mocked suite verifies app behavior and API contracts. The existing build-per-browser-run workflow remains in place.

## Handoff

Use one short note to start or resume the next thread. Omit fields with nothing material to record. Keep it in the thread or task rather than accumulating transcripts in this repository.

```text
Objective:
Relevant files:
Completed changes:
Important constraints:
Decisions made:
Outstanding issues:
Last verification (command and result):
Recommended next action:
```
