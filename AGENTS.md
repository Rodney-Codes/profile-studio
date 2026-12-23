# Folio Studio

Folio Studio is the React/Vite editor in `profile-studio` for creating a resume and portfolio from a shared profile. Node serves the built editor and publishing APIs. Work in this checkout only. `personal-info` and other sibling repositories have separate workflows. Confirm the Git root before editing.

## Start here

- Read the relevant row in [Development map](docs/development.md) when you need more context. Use [README](README.md) for setup and provider configuration.
- Editor and navigation: `src/App.jsx`, `src/studioPaths.js`.
- Resume content and rendering: `src/ResumeEditor.jsx`, `src/templates.js` (`resumeDocument`), `src/ResumeFrame.jsx`. PDF export: `src/resume-export.js`, `src/createResumePdf.js`.
- Portfolio sources and preview: `src/resumeConnections.js`, `src/templates.js` (`portfolioData`), `src/portfolio-preview.jsx`.
- Drive and drafts: `src/driveStorage.js`, `src/profileDrafts.js`. Publishing: `src/PublishPortfolio.jsx`, `server/publishing/`.

## Safeguards

Keep saved drafts and resume-to-portfolio connections compatible. Preserve sign-in and account isolation, Drive's `drive.file` scope, conflict checks and explicit resolution. Keep draft previews private and generated resume PDFs browser-side. Publishing exposes only user-selected data and assets. Preserve OAuth state and session checks, server-only secrets, destination ownership and management checks, and payload validation. Use `.env.example` for configuration names. Keep secrets and private draft data out of logs, fixtures, docs, and commits.

## Work and verify

- Use `npm run dev` locally, `npm run lint` for lint, and `npm test` for unit tests. A focused browser run is `npm run test:browser -- tests/browser/resume.spec.js --grep "export"`. It still builds and starts the production server on port 5190. For production validation use `npm run build` and `npm start`.
- Start with the smallest relevant check. Keep required CI regression checks and verify production when changes affect routing, bundling, deployments, or integrations. For documentation-only edits, check links and the diff. Do not run production builds or browser suites.
- Search with path-scoped `rg` or `git ls-files` and read relevant line ranges. Skip dependencies, generated output, test artifacts, lockfiles, and large data/assets unless the task needs them. Reuse unchanged findings. Keep logs to the failing assertion, relevant lines, and exit status.
- Prefer narrow changes and existing patterns. Avoid unsolicited refactoring, web searches, and subagents. Answer conceptual questions without editing unless implementation is requested. Retry a failed command only with a revised hypothesis or changed prerequisite. After three unsuccessful attempts at the same issue, report the blocker, evidence, and next step.
- Start a fresh thread for unrelated work. Carry only the [handoff fields](docs/development.md#handoff), relevant paths, and last verification result. Update persistent docs when project knowledge changes.
