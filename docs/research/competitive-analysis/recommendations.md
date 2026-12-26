# Decision brief and proposed roadmap

## Ten actionable discoveries

| Rank | Discovery and proposed decision | Action |
| --- | --- | --- |
| 1 | Folio's actual PDF artifact already provides the parity that alternative preview paths can lose. Preserve it and measure difficult layouts using targeted fixtures. | F01 |
| 2 | A static ZIP is already a credible exit path. Build local styles and test offline output before extending automatic publishing. | F02, F07 |
| 3 | The privacy boundary is the resolved site and its files. Make selected contact fields, photos, PDFs and external links visible before export. | F03 |
| 4 | Draft, Drive sync, saved resume and public deployment each have a different success state. Show that difference where users act. | F04 |
| 5 | Lightweight HTML metadata can improve sharing without changing the rendering stack. Derive it only from reviewed public fields. | F05 |
| 6 | Role-specific CVs need selected inheritance plus deliberate overrides and omission. Test within one profile before redesigning persistence. | F06 |
| 7 | A second portfolio template will expose where registration ends and renderer branching begins. Use it to prove a small developer contract. | F08 |
| 8 | Portable profile data and HTML solve different exit scenarios. Build a loss-aware interchange fixture before offering schema imports. | F09 |
| 9 | A site can use shared facts and still tell a portfolio-specific story. Validate case-study content and responsive delivery. | F10 |
| 10 | A deployment retry can recover after a commit already exists. Track exact provider revisions before considering rollback or automatic retry. | F11 |

The five strongest low-complexity candidates are **F01, F03, F04, F05 and F02's local stylesheet investigation**. F05 starts with title and description drawn from already-public data and excludes automatic social image selection. F02's full offline packaging has higher cost and dependencies. None of the researched issues establishes a critical existing Folio defect.

## Proposed sequence and acceptance gates

1. **Reliability and clarity.** Pair a dense and a difficult PDF fixture with existing A4, selectable-text and exact-artifact tests. Check account-scoped status, sync conflict wording and the public inventory. Review visual editor behavior at a narrow viewport and with keyboard navigation.
2. **Portable portfolio baseline.** Verify output contents and remove CDN styling dependence through the existing build. Then test licence-cleared assets, no passive network, nested paths and mobile output. Add safe public metadata. Keep the current provider file contract during the local investigation.
3. **Validate architecture with two bounded prototypes.** Using synthetic data, compare copied and linked named CVs. Validate a second in-tree site template using the same selected renderer across embedded/full preview and ZIP. The contract should make a third compatible template possible through registration, fixtures and assets alone. Separate approvals apply to changing persistent profile behavior or the template architecture.
4. **Expand after evidence.** If user trials justify them, implement named CVs with compatibility fixtures, richer case studies and private portable backups. Check provider parity once export and security rules are approved. Tie recovery to frozen artifacts and recorded destination revisions.
5. **Defer high-cost alternatives.** An editor engine replacement, third-party template marketplace, CRDT sync, hosted renders, broad storage provider abstraction and a multi-file normalized master dataset all need a demonstrated problem and migration or operations case.

## Owner decisions before implementation

- Decide whether named outputs are the first new workflow and approve inheritance, missing-source behavior, default portfolio links and compatibility strategy before persistence work.
- Approve the bounded build-time template contract and any new dependency after the second-template evidence. Treat externally distributed or executable templates as a separate trust decision.
- Approve any shift in public defaults, external asset ingestion, binary provider allowlists, rollback or unpublish, and any authentication/session architecture change. Review exact public inventory and provider history implications first.
- Approve private interchange data and replacement semantics before supporting user-supplied imports. Validate a separate interchange schema, account isolation, safe references and a recoverable draft path.
- Approve provider tier and infrastructure changes only with observed concurrency, API usage, user demand and exit costs.

## Operational sustainability

These are qualitative checkpoints for a deployment serving roughly the indicated number of users. Registered users alone do not determine concurrent editing, publishing or viewing. Folio's client renders PDFs and Drive stores private records. The origin serves the app and export runtime and handles OAuth and publishing requests. Published static visitors use the chosen host. These properties limit shared compute compared with server-side rendering or storing all private drafts centrally. [Current storage and sessions](../../../README.md) · [Runtime bundle](../../../build/siteExportRuntime.js)

| Scale | Dominant questions and evidence to collect |
| --- | --- |
| ~1 user | Keep ZIP, local rendering and owned Drive. Measure typical PDF, draft and ZIP sizes. Verify that a saved draft and ZIP can be moved or restored after losing the browser cache. |
| ~100 users | Measure sign-in and reauthorization burden, Drive operations per representative edit session, rate-limit errors and asset transfer size. Check status/reconnect ergonomics and avoid collecting profile content in telemetry. |
| ~1,000 users | Measure peak concurrent sessions and publishes, publisher request bytes and response/status polls. The server buffers base64 JSON, so payload sizes and concurrency drive memory more directly than account count. Compare current process-local sessions to measured restart or multi-instance needs before adding persistence. |
| ~10,000 users | Model active user fraction, edit/publish triggers, API units/method, cache hit rates, payload percentiles and viewer traffic. Validate provider policy, tier/region costs, rate-limit handling, tenant separation and incident recovery before expanding. Independent review is warranted for any token persistence or new processing boundary. |

Drive's official docs describe project/user quota units, possible throttling and a phased tier rollout. The published 5,000 daily **MCP** limit is not a Folio REST request allowance. Confirm project-specific REST usage, billing eligibility and rollout before public scaling. GitHub Pages documents hosting/bandwidth limits, while GitHub App APIs have token-dependent primary and secondary limits. Cloudflare Pages has per-file, deployment and retention limits. Folio also imposes application-side route payload limits (10 MiB GitHub and 40 MiB Cloudflare encoded bodies), so provider maximums alone cannot determine what the user can publish. No pricing forecast is justified without activity and provider configuration. [Drive quota guide](https://developers.google.com/workspace/drive/api/guides/quotas) · [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) · [GitHub App limits](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/rate-limits-for-github-apps) · [Cloudflare limits](https://developers.cloudflare.com/pages/platform/limits/) · [Folio request limits](../../../server/publishing/)

Use relative static output, explicit optional external links and a validated portable profile representation as exit paths. Prefer build-time artifacts to new render services. Monitor timeouts, retries, rate errors and deployment latency through aggregate data before deciding on queues, shared sessions or paid limits. The independent security reviewer found that buffered bodies and process-local sessions deserve measurement, with live behavior unverified.
