# Folio Studio product direction

This document is the **authoritative Product Single Source of Truth (SSOT)** for Folio Studio's product scope, user-facing behavior, and approved product decisions. Consult it before proposing behavioral changes or revisiting settled decisions. The [engineering plan](engineering-plan.md) records technical implementation details, engineering milestones, and technical blockers. The [competitive research](research/competitive-analysis/README.md) remains historical evidence.

Folio Studio is released for personal use at its [custom domain](https://folio-studio.dynv6.net/), with the [Render URL](https://profile-studio-nwz9.onrender.com/) available as a fallback. Obsolete portfolio-only Experience entries and overrides are discontinued without a dedicated migration.

## Product and document model

Folio Studio is a resume-first builder. Create and format a resume, optionally choose a compatible portfolio design, reuse its information, customize eligible portfolio fields, preview, and explicitly publish. A person should be able to maintain the website without knowing Git, HTML or deployment tooling. Resume creation and PDF download work independently of the portfolio.

Each named resume is an independently editable document with its own content, template, optional active portfolio, portfolio customization and assets, storage identity and relevant publication configuration. Multiple names may describe different roles for the same person. A user can call a document “Master Resume” as an ordinary name. Cross-document inheritance, shared profile propagation, a standalone portfolio workflow and career-management features are outside scope.

| Operation | Confirmed behavior |
| --- | --- |
| New Resume | Create an independent document. |
| Save / Sync | Persist edits continuously to local browser storage. For named documents, cloud synchronization is **manual initially** (**Sync now**); periodic automatic cloud synchronization is **deferred** until core functionality is validated. Clearly distinguish local and cloud state. |
| Save Copy / Save As / Duplicate | Make a new editable document containing the resume, selected templates, portfolio settings, linked/custom/hidden modes and assets or safely managed references. Resolve links inside the new document. Subsequent edits are independent. Start without a publication destination, status or authority inherited from the source. |
| Rename | Change display name while retaining document identity and publication destination. |
| Delete | Recoverable document removal (preserving history without automatic revision pruning in initial implementation). Leave independently hosted sites and repositories intact and explain that consequence. |
| Save historical version | Preserve explicit manual resume version history (up to five versions with PDF and editable snapshot) separately from working-draft sync and publishing. |
| Publish | Confirm first publication, replacement or republication to the chosen destination (ZIP export or GitHub Pages; Cloudflare Pages is implemented and available as optional pending long-term confirmation). |

Named resumes use independent revisioned files in the app-managed Google Drive folder, discovered by pagination under the existing file scope. The Drive display name is editable and can be shared by multiple documents. Stable document identity, template identity, and publication destination are separate. Document changes do not require an account-wide registry.

## Templates and switching

Every portfolio template has exactly one developer-designated parent resume template. A resume template can have zero, one or many portfolio templates. The developer supplies explicit field mappings and supported modes. Users see compatible portfolios only. Reuse layouts and components where appropriate. Keep paginated PDF and responsive web rendering distinct. Universal compatibility, inferred field mappings and user-managed mapping configuration are outside scope.

On switching, retain supported information, resolve links through the destination mapping, and clear incompatible portfolio selection or unsupported customization after informed consent where information could be lost. A person may continue with a resume alone. Keep the document's destination and live site intact. Present **Cancel**, **Save Copy** and **Continue** when loss is material. Save Copy creates the independent backup and returns to the same editor and template. Continue is a separate explicit action. A narrowly scoped acknowledgement can suppress a warning for the same switch after a confirmed copy of the unchanged work. Subsequent edits invalidate it.

## Portfolio information and visibility

The resume owns linked information. Edits, additions, deletions, renames and reorder propagate where applicable into draft and preview. An expired link stops referencing the deleted entry. Removing a reference is distinct from deleting underlying media. Portfolio actions never write to the resume or the live site.

| Mode or transition | Confirmed behavior |
| --- | --- |
| Linked | Read-only in the portfolio. Resolve the template's designated current resume value. |
| Custom | Edit only the portfolio. Later resume edits leave the value intact. |
| Linked → Custom | Seed from the displayed linked value without warning. |
| Custom → Linked | Replace with the current resume value and clear previous custom data. Confirm only when the custom value is meaningful, nonempty and differs from the linked value, including a newly empty linked source. Compare supported formatted and structured values appropriately. |
| Hidden | Preserve private custom data and prior source state where applicable, and keep supported mode options available. Returning to Custom restores retained custom information. Selecting Linked resolves the current source. The destructive warning applies specifically to Custom → Linked. |
| Experience | Linked or Hidden at the section level. Reuse existing employment structure and company rendering. Company-level and individual field customization are outside scope. |

Use one mode control where appropriate. Capabilities can differ by field. Exclude hidden information from the public payload, embedded JSON, HTML, metadata and automatically selected assets. Conditional rendering alone offers no payload protection.

Users choose visibility for supported information, including email and mobile number. Preserve established defaults where practical. A previously unpublished field such as the dedicated mobile number remains hidden until selected.

## Publishing, recovery and feedback

Publishing is always an explicit action. Review what will become public, the destination, and whether the operation creates, updates or republishes a site. A person may republish unchanged content after destination and authorization checks. Resume or portfolio edits, saves, duplication, template changes and PDF download never trigger publication. Updates should reuse a valid authorized destination with minimal interaction. Show uncertain outcomes and enable recovery without assuming a failed response means no remote changes. Continuous monitoring is outside scope.

Generate the confirmation checklist from the resolved site and selected files. Include the destination, public sections and contacts, labels for hidden fields or sections, included images and files, and the resume-download choice. Offer preview, back or cancel, and explicit confirmation without individual acknowledgements. The reviewed files are the files submitted.

Resume download is an explicit choice. Users may include an unchanged local PDF or link to a public Drive PDF. Disabling the choice excludes the file and link from the next output. When enabled, show “The downloadable resume may contain information that is hidden on your portfolio website.” Site visibility does not redact an explicitly selected PDF.

Prefer an editor that preserves local work during connectivity or authorization interruptions. Reauthenticate, validate the same account and remote document, then resume revision and conflict handling. Keep edits private if identity changes. Communicate a local or cloud failure accurately, offer retry, and claim recovery only when local persistence succeeded. A failed copy leaves the source and any pending template switch intact. The user may explicitly proceed without a backup after seeing the failure.

## Editing sessions and recovery

Allow one active editing session per account. In the same browser, coordinate sessions using Web Locks and `BroadcastChannel` where supported. Across devices, session coordination is advisory only: without a central server coordinator, strict cross-device revocation and atomic cross-provider publish blocking cannot be enforced, so concurrent cross-device edits are preserved as non-destructive revision forks for explicit conflict review rather than silently overwriting existing content. If another session is recorded, show reliable session details where available and let the user return to that session or explicitly terminate it. Warn that termination may lose unsynchronized changes and retains synchronized data. The previous device may be unreachable, so do not attempt or claim a remote save. A terminated session must stop editing, syncing and publishing when it detects invalidation, retain recoverable local work and require deliberate reacquisition. Release the session on normal sign-out where possible. Unexpected closure may leave a session that can be explicitly terminated.

Preserve the editing context when authorization expires. Resume only with the verified same account and document after checking the remote revision and session. Use account, document and editing-session identity, the base revision, confirmed sync evidence and content comparison to establish recovery eligibility. Identical data needs no recovery. Offer verified newer edits based on the current remote revision. Keep independently changed copies for explicit conflict review. Preserve stale, uncertain or mismatched data privately and do not restore it over the current document.

Use passive status for normal progress, actionable notifications for recoverable failures, and confirmations for material loss, deletion and publication. Ordinary edits, linked propagation and hiding information should be low-friction. Preserve the existing shared browser-generated PDF, selectable text, links, stable content references, user-owned storage, static export and existing provider integrations.

## Lightweight & storage-efficient personal use

Folio Studio must remain lightweight, storage-efficient, responsive, and maintainable for personal use. Avoid unbounded storage growth, unnecessary duplicate data, excessive Google Drive API calls, and unnecessary background processing, while keeping data integrity and recoverability protected.

## Product status and open reconciliations

| Category | Current status |
| --- | --- |
| **Approved & implemented** | Resume-first editor, browser-generated A4 PDF parity, PDF import, Linked/Custom/Hidden portfolio modes, structured Experience, public-allowlist review, ZIP export, GitHub Pages publishing, Cloudflare Pages publishing (optional/candidate for separate retirement), account-scoped local draft retention and recovery, fixed-slot (`existing`/`blank`) Drive sync with 1000 ms autosync, 5-version manual resume history, and `sessionStorage`-backed tab session with workspace lock on sign-out/expiry. |
| **Named documents implemented** | Immutable `schema: 2` storage with manual **Sync now**, conflict resolution, rename/copy/recoverable delete and restore, document-scoped portraits and saved versions, publishing, and same-browser Web Locks + `BroadcastChannel` coordination. Legacy slots remain active alongside named documents and can be copied using the existing import action. |
| **Explicitly deferred** | Periodic automatic cloud synchronization for named documents, multi-device live locking, and cross-document inheritance. Sync revision compaction is implemented and inactive in normal synchronization. |
| **Deferred maintenance** | Keep sync revision compaction inactive and legacy fixed slots available. Keep Cloudflare Pages available as an optional publishing provider. Custom-domain restoration is deferred. |
