# Proposed detailed investigation

Approval covers targeted public source and issue inspection and the remaining research documentation. Implementation, code reuse and changes to provider behavior require their own authorization.

## Shortlist and future problem-solving index

| Engineering question | Reference and selection rationale | Inspection target after approval | Pattern to test against Folio |
| --- | --- | --- | --- |
| How can a user tailor CVs from maintained data? | [Europass](https://europass.europa.eu/en/create-europass-cv) documents explicit profile-field selection. [Career Pilot](https://github.com/anurag3407/career-pilot) is an integrated source-available comparison. | Compare the documented selection workflow with one Career Pilot profile-to-resume and portfolio data path. | Field selection, explicit overrides, reproducible output snapshots. |
| What professional data travels across applications? | [JSON Resume](https://github.com/jsonresume/resume-schema) supplies a public interchange contract. | Schema, canonical fixtures, versions and validation behavior. | Boundary adapter with a round-trip loss report, preserve internal block and connection IDs. |
| How do editors scale templates without losing user work? | [Reactive Resume](https://github.com/reactive-resume/reactive-resume) combines editor, templates, export and sharing in one repo. | Registry, layout schema, one template, renderer entry point, tests and one pagination issue. | Layout primitives with presentation tokens, protected content model and compatibility fixtures. |
| How could PDF layout tests become more informative? | [RenderCV](https://github.com/rendercv/rendercv) is a typed, configurable document pipeline. [OpenResume](https://github.com/xitanggg/open-resume) provides a browser-based generation and parsing comparison. | One design path, pagination fixtures, CSS/renderer boundary, PDF tests and applicable licence/asset files. Compare browser print, headless printing, direct PDF and specialized layout at the level relevant to those findings. | Representative page/content fixtures and template certification while preserving identical preview/download bytes. |
| What makes draft recovery understandable? | [Joplin](https://github.com/laurent22/joplin) documents synchronization and history as distinct mechanisms. | History and conflict docs, one implementation path and a regression test. | Recoverable saved copies and explicit restore behavior, sized to Folio's two-slot baseline. |
| How can exported sites remain usable and releases recoverable? | [Decap CMS](https://github.com/decaporg/decap-cms) documents a Git-backed editing and publishing workflow. Existing Pages providers supply release constraints. | Editorial workflow state, one publishing adapter, Folio ZIP asset inventory and provider docs on recovery. | Validate public assets and links, then compare deployment identity, retry and rollback evidence. |

## Execution and effort

1. **Medium effort.** Establish data/interchange and template patterns. Pin a source revision for each source-based claim where practical. Track a few concrete code and test locations per project and stop once the design and limitations are evidenced.
2. **Medium effort.** Compare PDF approaches with existing Folio constraints, then inspect recovery and deployment. Prioritize realistic fixtures and explicit failure states. Use the provider docs already found for GitHub Pages and Cloudflare Pages.
3. **Low to medium effort.** Verify hosted workflow statements against official material, then sample independent user reports for recurring friction. A report of [incorrect Reactive Resume pagination](https://github.com/reactive-resume/reactive-resume/issues/1867) and a [community paywall complaint](https://www.reddit.com/r/Resume/comments/1yng0um/i_made_a_free_resume_builder_with_no_signup_or/) are isolated leads. Account friction, mobile editing, autosave and portability remain open questions.
4. **Medium effort.** Complete the evidence-backed feature matrix, engineering catalogue, UX findings, licensing assessment, prioritized backlog and phased roadmap. Include evidence type, dependency and maintenance costs, regression risk, confidence, and approval dependencies for recommendations.

Default specialist plan after approval uses an architect for material unresolved profile/template architecture choices and a security reviewer for any material storage, privacy or publishing assessment, with at most two active. Give each scoped evidence and one decision to assess. Use a UX reviewer only if a material workflow recommendation remains unresolved after documentary comparison. No specialist assessment was needed for the inventory and shortlist.

To reduce cost, sample one representative layout per rendering architecture and one history or publishing path per subsystem. Keep hosted products at documentation depth, reuse current Folio tests as acceptance references, and leave weak leads in the catalogue unless they uniquely answer a research question. If the integrated Career Pilot path cannot be established through targeted inspection, use Europass for the shared-data workflow and record the gap.

## Decision at this checkpoint

Approve the eight-reference plan above to proceed. The core research can continue with public docs and targeted remote reads. CV Hub and the Paged.js GitLab access gaps affect optional leads. No credentials or live accounts are required. If public source is unavailable for a shortlisted claim, label it and continue with independent evidence.
