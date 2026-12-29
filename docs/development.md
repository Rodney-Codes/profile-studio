# Folio Studio development map

Read the row for the task at hand. Use the [README](../README.md) for setup, provider settings, and release validation.

Use the [product direction](product-direction.md) for confirmed behavior and the [engineering plan](engineering-plan.md) for implementation gaps, sequencing, and approval gates.

## Entry points and data flow

`index.html` → `src/main.jsx` → `src/App.jsx` owns sign-in, draft selection, editor navigation, and the shared profile. `src/studioPaths.js` defines editor and preview URLs. `server/index.js` serves the built editor and publishing APIs. `server/studioPages.js` maps the secondary pages. `vite.config.js` wires their development and build equivalents.

Editor changes update the shared profile. `loadProfile` in `src/templates.js` normalizes saved data. `resumeDocument` renders resume HTML and `portfolioData` resolves the template data from the same profile. The embedded portfolio preview uses origin-checked messages. The standalone portfolio preview receives the private draft over the session's document channel. Publishing builds a static site from the selected assets and resolved portfolio data.

## Find code and checks by task

Paths below use `src/` for browser code and `tests/browser/` for browser specs unless stated otherwise.

| Task | Start with | Focused checks |
| --- | --- | --- |
| Resume editor, contact details, and rich text | `ResumeEditor.jsx` handles blocks and order. `App.jsx` handles contacts. `resumeModel.js` defines the block model, `InlineTextEditor.jsx` edits rich text, and `resumeText.js` serializes and renders inline marks. | `resume.spec.js` and `tests/unit/resume.test.js` |
| Live resume rendering and template styles | `ResumeFrame.jsx` → `renderResumePreview.js` displays the pages produced by `createResumePdf.js`. The exporter measures `resumeDocument` in `templates.js`. See `resumeDesigns.js`, `resumeFormatSettings.js`, and `imported/resume/` for template and formatting rules. | `resume.spec.js` |
| PDF download and version generation | `DownloadResume.jsx` → `createResumePdf.js` → `createResumePdf`. `DrivePanel.jsx` and `resumeHistory.js` handle saving versions. | `resume.spec.js` covers selectable text, link placement, formatting, and version history |
| PDF import | `ResumeImport.jsx` → `readResumePdf.js` → `readResumePdf`, then `resumeImport.js` → `parseResumeLines`. `resumeImportReview.js` handles review; `App.jsx` → `applyResumeImport` applies accepted data. | `resume-import.spec.js` |
| Google Drive, sessions, and sync conflicts | `App.jsx` → `signIn`, `resolveDraftChoice`, and `signOut`. `driveStorage.js` → `connectDrive` and `restoreDriveSession`. See `profileDrafts.js` for draft keys and sync anchors, `DraftConflictReview.jsx` and `draftDifferences.js` for conflict review, and `drivePortrait.js` for private photo files. | `workspace.spec.js`; photo and version coverage in `portfolio.spec.js` and `resume.spec.js` |
| Portfolio editor, linked sources, and template | `DataPortfolioEditor.jsx`; `resumeConnections.js` → `makeResumeConnections`; `templates.js` → `portfolioData`. `PortfolioFrame.jsx`, `portfolio-preview.jsx`, and `portfolioNavigation.js` handle preview and navigation. Start in the relevant section editor before opening the full template in `imported/format2/upstream/App.tsx`. | `portfolio.spec.js` and `tests/unit/resume.test.js` |
| ZIP export and publishing | `PublishPortfolio.jsx` → `exportWebsite`; `exportPortfolioWebsite.js` → `buildPortfolioWebsite`. `published-portfolio.jsx` is the static runtime bundled by `build/siteExportRuntime.js`. Start in `server/publishing/*Routes.js` for OAuth or status and `*Publisher.js` for deployment. | `publishing.spec.js` and `tests/unit/publishing.test.js` |

## Local validation

- Keep local prototypes and ad hoc test scripts in the Git-ignored `experiments/` directory. Keep shared regression tests in `tests/`.
- Run one unit file with `node --test tests/unit/resume.test.js` or `node --test tests/unit/publishing.test.js`. For a focused browser check, run `npm run test:browser:dev -- tests/browser/resume.spec.js --grep "resume downloads|Drive version history"`. Substitute the spec and filter for the current change.
- For repeated browser checks, keep `npm run dev:browser` running in a separate terminal. The test runner verifies the checkout and fixture configuration on loopback ports 5191–5193 before reusing a dedicated test server. Otherwise each run starts and closes its own Vite instance on a free candidate port. By default, development test artifacts are written to a separate directory under `test-results-dev/` for each run.
- Run `npm run test:browser` for releases and changes to routing, bundling, deployments, publishing, or integrations. It builds and starts the Node server on port 5190 and includes the production routing check. CI continues to run lint, unit tests, and the full production browser suite. Group related checks into one run so they share a build.
- `npm run studio` starts the local editor and opens the default browser. It reuses compatible instances started by the launcher. Use Ctrl+C in the terminal that started the instance to stop it. The launcher uses a local HTTP `FOLIO_PUBLIC_ORIGIN` when configured, otherwise `http://127.0.0.1:5173`. Restart after changing environment settings. `npm run dev` remains available for manual Vite use.

## Technical decisions and open checks

- Preserve stable source references through section renames and reordering. Draft writes use account-specific keys and Drive revision checks. Keep draft sync, explicit resume-version saves, and public site deployment separate.
- The resume preview renders the A4 PDF with PDF.js and the download uses the same PDF blob. Download becomes available once the current revision is visible. Drive version saving uses the same client-side jsPDF renderer. It measures the Studio HTML at A4 width and embeds the bundled resume fonts. English-language resumes are supported in v1. Other writing systems and emoji are outside the export scope. Small-cap sizing and list-marker placement are approximated. PDF import uses a text layer, and the image-only regression expects the draft to stay intact.
- Live OAuth and deployment behavior require a separate provider smoke check when those paths change. The mocked suite verifies app behavior and API contracts.
- PDF browser coverage checks that the preview and download use identical bytes, every page is A4, overflow reaches later pages, and rapid edits update the file before download. It also checks selectable text, links, formatting, scroll position, and mock Drive version saving. On Windows, Playwright-managed production server teardown can hang after all tests report their results. During the v1 cleanup, all 44 tests reported passing before the stalled invocation was stopped. For a clean runner exit, use a separately managed local production server with the same fixture environment.

## Codex delegation pilot

Folio Studio's [task classifications](../AGENTS.md#codex-delegation-pilot) govern automatic delegation for implementation. The primary agent owns implementation, testing, documentation, and follow-up. The personal definitions in `~/.codex/agents/` are reusable and available by request.

| Specialist | Example manual request |
| --- | --- |
| `architect` | Use architect to clarify requirements, acceptance criteria, and design trade-offs for this proposal. |
| `reviewer` | Use reviewer to assess this stable diff for defects, regressions, and test gaps. |
| `security_reviewer` | Use security_reviewer to assess the privacy and authorization implications of this change. |
| `ux_reviewer` | Use ux_reviewer to assess keyboard access, responsive behavior, and workflow states for this interaction. |

In a new local Codex session in this trusted checkout, `.codex/config.toml` sets the concurrency limit. Specialists inherit the session's sandbox. Their non-editing and no-recursion instructions are behavioral. For enforced filesystem read-only review, open a separate CLI session from the checkout with `codex --sandbox read-only --ask-for-approval never`. Provide the stable diff or revision and acceptance criteria, and keep any tools with independent write access out of the review.

For a single task, explicitly request no subagents. To roll back the pilot, remove its section from `AGENTS.md`, the agent limit from `.codex/config.toml`, and this guide section. Start a new session after changing the files. Keep the global definitions for manual use, or remove the four TOML files to remove those roles. To opt in another trusted repository, add its own delegation criteria and concurrency setting, using its existing verification and approval rules.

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
