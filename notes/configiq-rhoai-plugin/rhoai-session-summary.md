# ConfigIQ session history

Companion to the [team design](rhoai-team-design.md). Dates are UTC start dates. This covers the relevant discussions and delegated investigations found in the local OpenCode history on `csb-woowee` through 14 December 2026. Forks share earlier messages; their entries below describe what each added. IDs are unique session prefixes. Incidental mentions in resource listings, slide edits and other projects' issue tracking are excluded.

## Main discussions and parallel prototype

| Started | Session | Outcome |
|---|---|---|
| Dec 2 | ConfigIQ plugin in RHOAI dashboard · `ses_dc7e09a25` | Traced community-plugin registration, the dashboard backend and `/api/k8s`. Split discovery into embedding the UI and exercising a user-authorized GPU action. Chose a cluster-hosted ConfigIQ origin after the public site's framing policy blocked embedding; wrote implementation briefs. |
| Dec 3 | ConfigIQ hosted plugin instructions · `ses_dc281d7a6` | Built the shared-UI prototype and validated the Janus sizing-to-serving flow. Iterations removed manual project loading, distinguished dense from MoE models, and carried model information with the sizing result. Runtime-version matching and BLIS replica/router translation remained unresolved. |
| Dec 3 | IMPLEMENT GPU test plugin notes · `ses_dc2818e07` | Parallel experiment to isolate dashboard-to-Kubernetes writes from model sizing. Published a GPU smoke-test plugin image with Run disabled pending fixture verification. That image alone did not prove a successful GPU job. |
| Dec 9 | Hosted plugin instructions, publication fork · `ses_da359d28b` | Prepared the prototypes for wider inspection. Opened [ConfigIQ fork PR #1](https://github.com/thameem-abbas/configiq/pull/1) and [plugin fork PR #1](https://github.com/thameem-abbas/hello-world/pull/1). Both were unmerged at session end. |
| Dec 10 | Community plugin destination cluster · `ses_d9eab9ec7` | Established shared cross-worktree notes and `thameem-l4-lab` as the default destination for subsequent plugin work. Janus remains the source of the earlier serving evidence. |
| Dec 10 | Design a team-supported RHOAI community plugin · `ses_d9e83f454` | Established the L4 lab context and restricted-project user. Proposed one caller-authenticated cluster API for interactive operations, a separate long-lived inventory controller, and explicit authorization for every inventory projection. Identified credential forwarding and durable reviewed-create state as gating decisions. |
| Dec 10 | RHOAI community plugin – wild ideas · `ses_d9e60834d` | Narrowed UX exploration to a project-scoped, origin-labeled servings list linking to native RHOAI details. Required desktop interaction tests inside the dashboard, including both 4K scaling cases. Recorded release criteria, not passing test results. |
| Dec 11 | RHAII cluster validation capabilities · `ses_d9a498c10` | Distinguished simulated sizing, structural topology, local port capability and measured pair readiness. Accepted optional Topograph structural data and admin-published RHAII directional evidence for replicas that span nodes. No mandatory probes, rack placement or scheduling commitment. |

## Delegated sessions

| Started | Session | Contribution |
|---|---|---|
| Dec 3 | Research display-only ConfigIQ plugin · `ses_dc2a5f07f` | Found the public site's `SAMEORIGIN` restriction. Documented the minimal dashboard wrapper, installation differences and need for a frame-compatible origin. |
| Dec 3 | Research one-click GPU deployment · `ses_dc2a5b8cd` | Designed a bounded Kubernetes Job through the dashboard proxy, with caller RBAC and distinct dry-run, admission and actual GPU-execution checks. |
| Dec 5 | Audit parallelism compatibility · `ses_db85315b8` | Traced the dense Qwen TP2 rejection to an adapter that enforced expert TP equality on every model. Catalogued unsupported parallelism separately from runtime incompatibility. |
| Dec 7 | Implement shared model applicability · `ses_db19e9faa` | Reused the sizing backend's architecture resolution for dense/MoE applicability, prepared the private backend overlay and project-autoload browser check. The separate metadata request was later superseded. |
| Dec 8 | Draft integration design documents · `ses_da9251688` | Wrote the prototype overview and detailed API contracts. Distinguished hosted-service reconnection from a disconnected package requiring an ownership decision. |
| Dec 8 | Independently audit API contracts · `ses_da924cd77` | Checked documentation and then implementation against provenance, model identity, enrichment lifetime and stored comparisons. Cleared the identified code-review blockers; test inspection was not test execution. |
| Dec 8 | Make design overview visual · `ses_da91535d3` | Turned the overview into a diagram distinguishing data flows, authentication and future distribution options. The final prototype one-pager also distinguishes the pre-RHOAI baseline. |
| Dec 8 | Rename model information endpoint · `ses_da8a85e36` | Renamed the fork's experimental `/deploy/model-facts` lookup to `/deploy/model-info`. Historical step only: the preferred flow now returns metadata with sizing. |
| Dec 8 | Draft upstream metadata guidance · `ses_da896e26d` | Drafted a maintainer question about optional `include=model_info`, backward compatibility and unavailable facts. The draft itself was not a published contract. |
| Dec 8 | Include model info with sizing · `ses_da895cbc6` | Switched the fork to return metadata with the evaluated result and preserve it through selection/review; prepared a browser check that rejects a second lookup. |
| Dec 9 | Implement BLIS model information · `ses_da4618420` | Investigated BLIS metadata and the difference between what BLIS simulates and what the response reports. Aggregate predict evaluated one instance with router behavior that was not fully exposed; filling in the replica count alone would be misleading. |
| Dec 10 | Fix publication audit findings · `ses_da25b24d1` | Corrected experimental-support wording, dated deployment evidence and cleaned reusable plugin examples in isolated worktrees. The parent publication session handled the PRs. |
| Dec 11 | Document optional RHAII preflight · `ses_d9a3246ae` | Added a private directional evidence graph, freshness and threshold rules. A passing GPU-buffer RDMA test supports the measured path; it does not establish ACS/IOMMU settings. |
| Dec 11 | Verify AISim and BLIS sizing support · `ses_d99d067da` | Confirmed both can search candidates for a selected system without requiring users to pick TP. Distinguished recommend from predict and BLIS concurrency-plus-latency sizing from request-rate-only throughput search. |
| Dec 11 | Multi-node replica sizing evidence · `ses_d99d012e7` | Reproduced an offline AISim 405B recommendation: one TP16 replica on an eight-GPU-per-node system. No equivalent BLIS recommendation was established. No placement, fabric or deployment was tested. |
| Dec 11 | Document Topograph integration · `ses_d99806f29` | Specified an optional read-only topology input, endpoint identity/freshness matching, private fields and producer privilege review. Documented a replay acceptance test; did not run it. |

**Related reference, outside the plugin design:** the Inference Playbooks Pareto-curve session (`ses_dd233a1c8`) used ConfigIQ as a visualization reference. It produced Playbooks issue work, not a ConfigIQ feature or decision.
