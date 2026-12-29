# Folio Studio competitive research

Completed Stage A research dated 2026-12-26. This archive records the pre-v1 baseline and proposals. See the [product direction](../../product-direction.md) and [engineering plan](../../engineering-plan.md) for released behavior and deferred work. The [catalogue](project-catalogue.md) has 29 Stage A candidates plus DeveloperFolio. Ten references received focused investigation, including Astro and DeveloperFolio for the portfolio workstream.

## Executive summary

Folio's strongest advantages are **a shared preview/download PDF artifact**, **stable resume-to-portfolio links with independent edits**, **Drive revision checks and explicit conflict review**, and **static ZIP export**. Retain those mechanisms. The main gaps are fixed draft slots, one portfolio implementation across multiple render surfaces, remote dependencies in exported sites, and limited recovery and cross-tool interoperability. [Baseline](folio-studio-baseline.md)

- **Start with trust and reliability.** Certify harder PDF cases, make draft/sync/publish state legible, show exactly what will become public, and compile portfolio styles locally. Keep the existing client-side renderer and provider contracts during these improvements. [Opportunity backlog](opportunity-backlog.md)
- **Test focused architecture changes.** Europass provides a selective-profile workflow and JSON Resume provides an interchange reference. Test named role variants with preserved overrides before changing persistence. Use a second portfolio template to validate one registration contract across the editor preview, full preview and export. Reactive Resume, RenderCV and Career Pilot supply different examples of template primitives and registration. [Engineering catalogue](engineering-findings.md)
- **Build on portable publishing.** Astro's asset handling and DeveloperFolio's configurable portfolio sections support a ZIP-first hypothesis and a stronger case-study workflow. Joplin and Decap inform how to keep recovery, published state and editing intent distinct. Defer provider rollback, a hosted document-rendering service, a marketplace or major sync replacement until evidence justifies them. [Portfolio and recovery findings](engineering-findings.md#portfolio-architecture-and-self-contained-export)

**Original research recommendation:** limited existing-workflow improvements, then a ZIP portability spike. Proceed to named variants and template contract prototypes only with the decisions called out in the roadmap. [Decisions and sequence](recommendations.md)

## Research index

| Need | Document |
| --- | --- |
| Current implementation and verification | [Folio baseline](folio-studio-baseline.md) |
| Candidate discovery and uncertain leads | [Project catalogue](project-catalogue.md) |
| Capabilities by tool | [Feature comparison](feature-comparison.md) |
| Solutions by engineering problem | [Engineering findings](engineering-findings.md) |
| User signals and approaches to avoid | [Product and UX findings](product-and-ux-findings.md) |
| Responsible reuse and asset distribution | [Licensing and reuse](licensing-and-reuse.md) |
| Decisions, priorities and scale implications | [Recommendations and roadmap](recommendations.md) · [Opportunity backlog](opportunity-backlog.md) |
| Source excerpts and future problem index | [Sources](sources.md) |

Evidence combines targeted source excerpts, official docs and a small public feedback sample. Hosted workflow coverage and older issue reports are qualified. Stage A's seven focused unit tests passed. No external code execution, browser suite or live provider check was performed. Independent architecture and security source assessments are incorporated. [Scope and limits](sources.md#limits-and-independent-input)
