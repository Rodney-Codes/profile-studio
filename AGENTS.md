# Folio Studio

Folio Studio is the React/Vite editor in `profile-studio` for creating a resume and portfolio from a shared profile. Node serves the built editor and publishing APIs. Work in this checkout only. `personal-info` and other sibling repositories have separate workflows. Confirm the Git root before editing.

## Start here

- Consult [Product direction](docs/product-direction.md) as the authoritative Product Single Source of Truth (SSOT) before proposing product behavior changes. Do not reopen previously approved product decisions without a concrete reason. Record newly approved product decisions in `docs/product-direction.md`, keep technical implementation decisions and engineering progress in [Engineering plan](docs/engineering-plan.md), and explicitly identify any conflicts between approved requirements and technical limitations.
- Read the relevant row in [Development map](docs/development.md) when you need more context. Use [README](README.md) for setup and provider configuration.
- Editor and navigation: `src/App.jsx`, `src/studioPaths.js`.
- Resume content and rendering: `src/ResumeEditor.jsx`, `src/templates.js` (`resumeDocument`), `src/ResumeFrame.jsx`. PDF export: `src/resume-export.js`, `src/createResumePdf.js`.
- Portfolio sources and preview: `src/resumeConnections.js`, `src/templates.js` (`portfolioData`), `src/portfolio-preview.jsx`.
- Drive and drafts: `src/driveStorage.js`, `src/profileDrafts.js`. Publishing: `src/PublishPortfolio.jsx`, `server/publishing/`.

## Safeguards

Keep saved drafts and resume-to-portfolio connections compatible. Preserve sign-in and account isolation, Drive's `drive.file` scope, conflict checks and explicit resolution. Keep draft previews private and generated resume PDFs browser-side. Publishing exposes only user-selected data and assets. Preserve OAuth state and session checks, server-only secrets, destination ownership and management checks, and payload validation. Use `.env.example` for configuration names. Keep secrets and private draft data out of logs, fixtures, docs, and commits.

## Work and verify

- Use `npm run lint` for lint, `npm test` for unit tests, and `npm run test:browser:dev -- tests/browser/resume.spec.js --grep "export"` for routine browser checks. See [local validation](docs/development.md#local-validation) for server reuse and the production workflow.
- Start with the smallest relevant check. Keep required CI regression checks and verify production when changes affect routing, bundling, deployments, or integrations. For documentation-only edits, check links and the diff. Do not run production builds or browser suites.
- Search with path-scoped `rg` or `git ls-files` and read relevant line ranges. Skip dependencies, generated output, test artifacts, lockfiles, and large data/assets unless the task needs them. Reuse unchanged findings. Keep logs to the failing assertion, relevant lines, and exit status.
- Prefer narrow changes and existing patterns. Avoid unsolicited refactoring and web searches. Delegate only when requested or required by applicable instructions. Answer conceptual questions without editing unless implementation is requested. Retry a failed command only with a revised hypothesis or changed prerequisite. After three unsuccessful attempts at the same issue, report the blocker, evidence, and next step.
- Start a fresh thread for unrelated work. Carry only the [handoff fields](docs/development.md#handoff), relevant paths, and last verification result. Update persistent docs when project knowledge changes.

## Codex delegation pilot

The primary agent coordinates and is the sole application-code writer by default. Classify implementation work by risk and combine overlapping requirements.

- **L0 Trivial / L1 Routine** — Handle cosmetic, simple documentation, and small isolated changes directly by default.
- **L2 Significant** — For features, behavioral changes, or cross-module work, ask `reviewer` to assess the stable diff before completion.
- **L3 Architectural** — For major refactors, architectural dependencies, or engine changes, ask `architect` before implementation and `reviewer` after.
- **L4 Sensitive** — For auth, privacy, publishing, sensitive persistence, or external transmission, ask `security_reviewer` and `reviewer` for distinct assessments.
- **L5 Release** — Run proportionate release checks and use specialists according to risk.

Use `ux_reviewer` for material design, interaction, or accessibility decisions. Handle routine discussion, planning, and read-only work directly. Follow the global `architect` and `security_reviewer` requirements for qualifying assessments, including read-only work. Apply the risk tiers above to implementation reviews. Follow explicit limits on delegation and investigation.

Use at most two specialists at once and never delegate recursively. Give each a distinct question, fresh context where supported, relevant paths, acceptance criteria, and a stop condition. Reuse existing findings and re-review only material fixes or unresolved blockers. Consolidate concise findings and report unresolved risks, assumptions, and any required review that could not run.

Get explicit human approval before implementing significant architectural decisions or material changes to authentication, privacy, or publishing behavior, and before destructive operations, commits, pushes, or deployments. See the [pilot guide](docs/development.md#codex-delegation-pilot).
