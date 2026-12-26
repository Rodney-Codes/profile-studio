# Evidence register and problem-solving index

Research date 2026-12-26. GitHub rows below identify inspected content by blob SHA. Links open the branch copy and can change. Blob SHAs identify inspected files and are not repository commit IDs. Official documentation and licences support additional findings in the linked research pages. Local paths refer to Folio checkout `407b11b35f73864882a671559fcbecf4f7e121aa`.

## Verified remote file excerpts

| File | Observed blob SHA |
| --- | --- |
| [anurag3407/career-pilot · portfolioGithub.js](https://github.com/anurag3407/career-pilot/blob/main/backend/src/routes/portfolioGithub.js) | `1d2bd41bc1fd939e961f820d3c4d9922d9df2386` |
| [anurag3407/career-pilot · githubPagesDeployer.js](https://github.com/anurag3407/career-pilot/blob/main/backend/src/services/deploy/githubPagesDeployer.js) | `7d1f5813bcbdeac32799a75f59951bf06800a1b4` |
| [xitanggg/open-resume · page.tsx](https://github.com/xitanggg/open-resume/blob/main/src/app/resume-builder/page.tsx) | `f8dd0cbf29b5a08cf729c52ab71d493d1e3ee9b3` |
| [rendercv/rendercv · README.md](https://github.com/rendercv/rendercv/blob/main/src/rendercv/renderer/rendercv_typst/README.md) | `ca482d96dc4ff168136aac66572e13b335c7e1bb` |
| [laurent22/joplin · handleConflictAction.ts](https://github.com/laurent22/joplin/blob/dev/packages/lib/services/synchronizer/utils/handleConflictAction.ts) | `d1a23999f0643f7ac7c65851689413885462703d` |
| [decaporg/decap-cms · editorialWorkflow.ts](https://github.com/decaporg/decap-cms/blob/main/packages/decap-cms-core/src/reducers/editorialWorkflow.ts) | `5d25440a48a0007eeb9a9acac9fcd888e4eeecfd` |
| [withastro/astro · static-build.ts](https://github.com/withastro/astro/blob/main/packages/astro/src/core/build/static-build.ts) | `d39abfd3cdafb55e6665934723840518e28fea19` |
| [saadpasta/developerFolio · portfolio.js](https://github.com/saadpasta/developerFolio/blob/master/src/portfolio.js) | `f37660fdf09c636eea80f4f8766d61fd9bd4b527` |
| [saadpasta/developerFolio · index.html](https://github.com/saadpasta/developerFolio/blob/master/public/index.html) | `f8044ee34505baca2c48353c9b9ebcb25539d772` |
| [reactive-resume/reactive-resume · browser.tsx](https://github.com/reactive-resume/reactive-resume/blob/main/packages/pdf/src/browser.tsx) | `3a16de9d17e586c19897949938d07e004727eddd` |
| [reactive-resume/reactive-resume · index.ts](https://github.com/reactive-resume/reactive-resume/blob/main/packages/pdf/src/templates/index.ts) | `e7fb87309b9435a4e1ee82a9f4002e6cf44c7a7f` |
| [reactive-resume/reactive-resume · web-page.tsx](https://github.com/reactive-resume/reactive-resume/blob/main/packages/pdf/src/html/web-page.tsx) | `bdefb033c4c9f280e9dad38ea4807826aae66719` |
| [anurag3407/career-pilot · portfolio-architecture.md](https://github.com/anurag3407/career-pilot/blob/main/docs/portfolio-architecture.md) | `c1a69e6a7a46471afeba976eda2a20ce7381d41e` |
| [xitanggg/open-resume · index.tsx](https://github.com/xitanggg/open-resume/blob/main/src/app/components/Resume/index.tsx) | `7a0b8da0f49cf4e3e776df1a0d0c305af0ad0fbb` |
| [anurag3407/career-pilot · portfolioTemplates.jsx](https://github.com/anurag3407/career-pilot/blob/main/frontend/src/data/portfolioTemplates.jsx) | `cb21d008fc80f7652d1ca9838adc830947eea0a1` |
| [anurag3407/career-pilot · main.jsx](https://github.com/anurag3407/career-pilot/blob/main/frontend/src/standalone/main.jsx) | `b24509048536dfce0f9a9ec9da4f4b9c760abf6f` |
| [anurag3407/career-pilot · vite.standalone.config.js](https://github.com/anurag3407/career-pilot/blob/main/frontend/vite.standalone.config.js) | `f2c23fa37847d70f1eca16945433825fcb6646c6` |
| [jsonresume/jsonresume.org · schema.json](https://github.com/jsonresume/jsonresume.org/blob/master/packages/schema/schema.json) | `981670a6ddc473d8609abfcd6159fca0da2e8158` |
| [reactive-resume/reactive-resume · AzurillPage.tsx](https://github.com/reactive-resume/reactive-resume/blob/main/packages/pdf/src/templates/azurill/AzurillPage.tsx) | `5d468b9f33b0f32c27b08e8a4d9fba2a04d8dcd7` |
| [xitanggg/open-resume · index.tsx](https://github.com/xitanggg/open-resume/blob/main/src/app/components/Resume/ResumePDF/index.tsx) | `b1ad01d757f942c6d019ef74226e3d66dea18787` |

## Finding external evidence by problem

| Problem | Reference | Where to start in this research | Pattern |
| --- | --- | --- | --- |
| Selective output from shared facts | [Europass](https://europass.europa.eu/en/what-difference-between-europass-profile-and-cv), [Career Pilot](https://github.com/anurag3407/career-pilot/blob/main/docs/portfolio-architecture.md) | [Shared profile](engineering-findings.md#shared-profile-variants-and-interchange) | Separate content, editable selection and artifact history. |
| Resume data interchange | [JSON Resume schema](https://github.com/jsonresume/jsonresume.org/blob/master/packages/schema/schema.json) | [Shared profile](engineering-findings.md#shared-profile-variants-and-interchange) | Versioned mapping and explicit loss. |
| Template registration and primitives | [Career Pilot registry](https://github.com/anurag3407/career-pilot/blob/main/frontend/src/data/portfolioTemplates.jsx), [Reactive Resume](https://github.com/reactive-resume/reactive-resume/blob/main/packages/pdf/src/templates/azurill/AzurillPage.tsx), [RenderCV](https://github.com/rendercv/rendercv/blob/main/src/rendercv/renderer/rendercv_typst/README.md) | [Template scalability](engineering-findings.md#template-development-at-scale) | Shared registry, tokens and medium-specific components. |
| PDF diagnostics and import | [Reactive Resume browser renderer](https://github.com/reactive-resume/reactive-resume/blob/main/packages/pdf/src/browser.tsx), [OpenResume PDF](https://github.com/xitanggg/open-resume/blob/main/src/app/components/Resume/ResumePDF/index.tsx) | [PDF and import](engineering-findings.md#resume-editing-pdf-and-import) | Validate layout and extracted text with representative cases. |
| Portable responsive site | [Astro build](https://github.com/withastro/astro/blob/main/packages/astro/src/core/build/static-build.ts), [DeveloperFolio content](https://github.com/saadpasta/developerFolio/blob/master/src/portfolio.js), [Career Pilot standalone build](https://github.com/anurag3407/career-pilot/blob/main/frontend/vite.standalone.config.js) | [Portfolio architecture](engineering-findings.md#portfolio-architecture-and-self-contained-export) | Local style/assets, explicit content and path contracts. |
| Conflicts and recoverable history | [Joplin specs](https://joplinapp.org/help/dev/spec/history/), [Joplin conflict handler](https://github.com/laurent22/joplin/blob/dev/packages/lib/services/synchronizer/utils/handleConflictAction.ts) | [Storage and publication](engineering-findings.md#storage-recovery-and-publication) | Explicit conflict path with bounded recoverable restore. |
| Pending versus live publishing | [Decap reducer](https://github.com/decaporg/decap-cms/blob/main/packages/decap-cms-core/src/reducers/editorialWorkflow.ts), [GitHub](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site), [Cloudflare](https://developers.cloudflare.com/pages/configuration/rollbacks/) | [Storage and publication](engineering-findings.md#storage-recovery-and-publication) | Reconcile durable destination revisions and separate editor state. |
| API and hosting economics | [Drive](https://developers.google.com/workspace/drive/api/guides/quotas), [GitHub Apps](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/rate-limits-for-github-apps), [Cloudflare Pages](https://developers.cloudflare.com/pages/platform/limits/) | [Operations](recommendations.md#operational-sustainability) | Measure actual workload against project and provider limits. |

## Limits and independent input

Targeted GitHub connector and web reads, source and representative docs, defect reports and release metadata inform the findings. Some direct pages failed and were retried through the GitHub connector where available. Exact RenderCV renderer fixture paths and raw Typst implementation could not be established in the targeted pass. Its design conclusions therefore rest on the maintainer package documentation and published project structure, and no test behavior is attributed to that project. Current Reactive Resume rendering claims come from the inspected main branch. Older issues on historical versions are user reports. We did not run competitor code, observe authenticated behavior, submit data, test providers or conduct user interviews.

The independent architect assessed profile and template choices and the independent security reviewer assessed public asset and provider boundaries, the portable profile proposal and operational assumptions. Both used read-only source inspection. Their conclusions inform the engineering catalogue and roadmap. Stage A's seven local unit tests verified limited Folio behavior. This stage involved further source checks and documentation verification only.
