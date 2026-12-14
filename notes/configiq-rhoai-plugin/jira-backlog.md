# Jira drafts: ConfigIQ on RHOAI

**Goal:** size, explain and deploy aggregate serving from the regular ConfigIQ iframe. See [design packages](rhoai-team-design.md#implementation-work-breakdown) and [research status](README.md). IDs below are local drafts; link tickets when filed.

## Follow-up: review STRAT and create child epics

**Gate:** do not reconcile Jira, update RFE/STRAT scope or create child epics until
Thameem confirms that the full documentation review is complete. Until then,
planning changes remain local drafts.

1. Thameem owns [RHAISTRAT-4357](https://redhat.atlassian.net/browse/RHAISTRAT-4357) and [RHAIRFE-3993](https://redhat.atlassian.net/browse/RHAIRFE-3993). Reconcile widget/export wording with hosted sizing, hardware guidance, integrated caller-authorized deployment and native management. RHAISTRAT-3037 covers the broader journey.
2. Review scope, acceptance and dependencies together. Then create child epics under 4357 and map drafts to them. Separate completed research from implementation and live qualification. No child epics created yet.

## Draft acceptance criteria

**First-release network scope:** IB plus wide-EP over RoCE with admin/user-specified NICs, NADs and resource requests. P/D is also a candidate where all GPUs and participating NICs required by the chosen layout can be allocated and exposed to the appropriate prefill/decode pods. A2/B1/D2 must verify supported shapes, joint resource feasibility, full required NIC exposure on every participating pod, and runtime transport behavior—including P/D KV transfer separately from collectives. No dependency on automated RHAII affinity mapping; candidate scope is not release qualification.

**Future/stretch only:** [RHAII NIC–GPU mapping and admin approval](rhoai-multi-node-fabric.md#futurestretch-administrator-reviewed-nicgpu-mappings). Tool-generated per-node mappings in the plugin namespace, sysadmin approval of exact revisions and ConfigIQ consumption; not committed to RHOAI 3.7 or a dependency for C1/current single-node aggregate delivery.

- [ ] **U1 · Review warning grouping:** organize warnings on the deployment-review screen into clearly labeled Model, Hardware, and ConfigIQ / Backend groups. Validate against [`rhoai-create-review.png`](screenshots/janus/rhoai-create-review.png).

- [ ] **U1 · Theme consistency:** establish ConfigIQ's light/dark capabilities and make the embedded UI follow RHOAI's active theme and live switches. Investigate host-theme propagation through the validated iframe bridge; check charts, dialogs and contrast in both modes, with standalone fallback.

| Draft | Depends on | Completion check |
|---|---|---|
| A1 · identity spike | — | Record viable transport or blocker. Verify restricted caller in audit, denied project and revocation through dashboard. |
| A2 · sizing spike | — | Publish versioned aggregate/router, evaluated replica and runtime-image mappings. Fixture supported results, unsupported shapes and missing metadata. Verify catalog fields and revision gaps. |
| A3 · recovery spike | — | Choose durable storage and retention. Concurrent submits, restart or lost create response must neither duplicate nor adopt another serving. |
| B1 · review | A1, A2 | Load permitted projects, dry-run as caller, return exact manifest, warnings, digest and expiring review ID. Display the deployment review/confirmation manifest as YAML rather than JSON for compact, OpenShift-native review; preserve manifest semantics and digest binding. Explain refusals. |
| B2 · create | B1, A3 | Enforce acknowledgment and revocation. Return receipt and native link; distinguish Created from Ready. Completes the manual-selection milestone. |
| B3 · find | Project list permission | Filter origin server-side, open exact native details, test mixed origins, project switches and denied vs empty. |
| B4 · delete | Recorded UID | Confirm and authorize deletion; refuse same-name replacement. Keep management in RHOAI. |
| C1 · inventory spike | — | Test [standard permissions](rhoai-control-api-design.md#inventory-authorization), warm-cache revocation, complete-empty vs unavailable and stable type identity. No ranker. |
| C2 · live inventory | C1 | Verify cordon/Ready updates, stale watch, relist removals and reauthorization. Preserve profile/manual fallback and [selection stability](rhoai-team-design.md#inventory-and-multi-node-evidence). |
| C3 · hardware fit | A2, C1; fixtures before C2 | Cover RHAIRFE-3745 separately: explain recipe ↔ profile constraints, sources, assumptions, exclusions, unknowns and no match. Compatibility is not free capacity. |
| H1 · hosted qualification | Release client | Verify proxy/CA, failures, API compatibility, evaluated model/engine/router data and unsupported outcomes. Private Janus TP2 evidence is insufficient. |
| D1 · installation | Approved test slot for live checks | [One digest, two origins](rhoai-plugin-runtime-configuration.md), invalid config rejection and upgrade. Rendered installer/API roles grant no workload creation. |
| U1 · [team checkpoint](rhoai-deployed-servings-ux.md#team-hands-on-checkpoint-u1) | B1/B2, minimal B3, approved D1 slot, C3 slice | Three independent participants, one live restricted-user journey and fixture failures. Fix and retest blockers. C2 may follow. |
| D2 · release | Integrated checks incl. H1, router, C3, U1 | Record lifecycle, isolation, recovery, inventory, install/upgrade and desktop/4K results by version, exclusions and upgrade owner before closure. |

Run spikes and fixture work in parallel. The first milestone does not qualify the release. See [separate decisions](rhoai-team-design.md#packaging-and-release-decisions) for deferred scope.
