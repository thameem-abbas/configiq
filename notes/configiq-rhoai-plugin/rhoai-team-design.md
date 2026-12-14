# ConfigIQ in the OpenShift AI dashboard

[Review status](README.md) · [Acceptance criteria by draft](jira-backlog.md) · [Session history](rhoai-session-summary.md)

**First milestone:** a restricted user manually selects hardware, reviews a supported single-node result, creates it in an authorized project and opens the exact native serving. Live inventory and installer automation can proceed independently.

## Proposed architecture

```mermaid
flowchart LR
  UI["Shared ConfigIQ UI · iframe"] -->|"size / predict"| Web["ConfigIQ web backend"]
  Web --> Sim["Hosted AISimulators"]
  UI <-->|"typed intents · exact origin and window"| Plugin["RHOAI dashboard plugin"]
  Plugin --> Proxy["Same-origin dashboard backend proxy"]
  Proxy -->|"verified caller credential"| API["ConfigIQ cluster API"]
  API -->|"as caller: profiles, Nodes, review, create, status, delete"| K["Kubernetes / KServe"]
  API -->|"standard caller-authorized facts"| Inv["Baseline inventory"]
  Controller["Inventory controller · separate identity"] -->|"watch Nodes and HardwareProfiles"| K
  Controller --> Inv
  Plugin -->|"open exact serving"| Native["Native RHOAI management"]
```

## Architecture - (User Facing Steps)

**Existing** = reusable ConfigIQ/RHOAI capability. **Prototype** = implemented in
the fork, not release-qualified. **New** = work for this integration; accepted
offline experiments are not production implementations.

| Step | Already there | New or extended work |
|---|---|---|
| Size | **Existing:** ConfigIQ recommend/predict UI, web proxies and hosted AISimulators. **Prototype:** iframe embedding and model facts carried with sizing ([screenshot](#prototype-size)). | Qualify the hosted model/engine/router contract, including L4 availability. Reuse the regular UX; no new sizing engine. |
| Explain | **Existing:** GPU/system catalog and RHOAI HardwareProfiles. | Recipe ↔ caller-visible profile guidance with reasons, assumptions and unknowns. Explain type/spec fit separately from live layout feasibility; no count-driven recommendation changes. |
| Review | **Prototype:** typed iframe bridge, project selection, manifest review and caller dry-run through `/api/k8s` ([screenshot](#prototype-review)). **Existing:** Kubernetes admission and KServe resources. | Move the authoritative mapper into the [cluster API](rhoai-control-api-design.md); verify backend caller forwarding, map aggregate/router settings and explain runtime differences. |
| Confirm | **Prototype:** acknowledgement, expiring browser-local review, permission recheck, create and UID-based status ([capture](#prototype-confirm-and-status)). | Bind manifest/digest and review to caller/project; persist reviews and receipts, atomically claim submissions and recover uncertain outcomes. Keep Created distinct from Ready. |
| Manage | **Existing:** native RHOAI serving management and deletion. **Prototype:** status lookup ([capture limitations](#prototype-confirm-and-status)). | Add [Deployed with ConfigIQ](rhoai-deployed-servings-ux.md), project-scoped listing, receipt-backed attribution and verified native links. No second management page or mandatory YAML export. |

The community plugin uses hosted sizing. On-cluster placement does not determine browser origin. Retain exact-origin checks; justify or revise the dashboard-origin-only requirement separately.

### Janus prototype screenshots

- [ ] **UX issue (U1):** check ConfigIQ light/dark-mode support and synchronize the embedded UI with RHOAI's active theme, including changes while open. An iframe does not inherit host styles; assess a validated theme message through the existing bridge and ConfigIQ theme tokens. Verify sizing, charts, dialogs, warnings and contrast in both modes; retain sensible standalone behavior.

Historical captures from the deployed Janus prototype, recovered from
`csb-woowee:/tmp/opencode/configiq-browser/`. These show the admin-session
prototype UX, not restricted-user or release qualification.

#### Prototype: Size

![ConfigIQ sizing embedded in the Janus OpenShift AI dashboard](screenshots/janus/embedded-sizing.png)

Regular sizing UI inside the community-plugin page, with model and hardware
selection and explicit unavailable-validation messaging.

#### Prototype: Review

- [ ] **UX issue (U1):** group deployment-review warnings logically into **Model**, **Hardware**, and **ConfigIQ / Backend** sections, rather than one undifferentiated stack. Check the grouping against the prototype screen below.

![Janus deployment dialog with project, runtime image, resources and review action](screenshots/janus/rhoai-create-review.png)

Project and deployment settings, runtime image, GPU selector and warnings before
review; creation is disabled at this stage.

#### Prototype: Confirm and status

- [ ] **Action item (B1):** replace JSON with YAML in the deployment review/confirmation screen for an OpenShift-native, more compact manifest review. Display the same exact reviewed manifest; preserve digest binding and submission semantics.

![Janus deployment dialog scrolled to the generated manifest after the create action](screenshots/janus/rhoai-create-created.png)

The saved post-create capture shows the generated manifest, but its result banner
is clipped below the viewport. It does not visibly establish Created/Ready or
show native management; a full status/native-page capture remains needed.

## Inventory and multi-node evidence

| Input | Rule |
|---|---|
| Selected specification | Reuse `/api/catalog` → AISim `GET /systems?simulator=<id>&include=specs`. Keep simulator, exact `systems[].id`, nominal per-device `memory_bytes` and provenance. Rounded GiB is display only. Simulator build is not a verified spec revision. |
| Unknowns | Missing/zero memory, ambiguous variants or unresolved partitions stay unknown. Never assign full-device VRAM to MIG. Separate observed memory from catalog facts; no duplicate GPU database or UI sizing formulas. Hosted L4 support is unverified. |
| Recommendation | Selected type/spec, workload and assumptions drive sizing. TP, GPU counts and replicas are outputs. Changes in fleet counts, labels or readiness update only layout/availability; never rerun, rerank or replace the selection. Inventory loss preserves the result with unknown status. |
| Visibility | Successful caller Node LIST permits cluster-wide baseline facts. Denial omits Node facts/counts; retain authorized profiles and manual sizing. See [authorization](rhoai-control-api-design.md#inventory-authorization). |
| Fabric | Consult [optional multi-node evidence](rhoai-multi-node-fabric.md) only when one replica spans nodes, not for independent single-node replicas. |

## Implementation work breakdown

Proposed leads, not staffing commitments. Use [draft dependencies and gates](jira-backlog.md) for delivery and [README](README.md) for experiment status.

```mermaid
flowchart TD
  A1["A1 · Caller identity"] --> B1["B1 · Review API"]
  A2["A2 · Sizing / router contract"] --> B1
  A3["A3 · Durable submissions"] --> B1
  B1 --> B2["B2 · Create / receipt / native link"]
  A3 --> B2
  B2 --> M(["First restricted-user milestone"])
  B1 --> B3["B3 · Find deployed servings"]
  A2 --> C3["C3 · Hardware explanations"]
  C1["C1 · Standard inventory permissions"] --> C3
  C1 --> C2["C2 · Live inventory"]
  M --> U1["U1 · Team UX checkpoint"]
  B3 --> U1
  C3 --> U1
  D1["D1 · Installer / test slot"] --> U1
  U1 --> D2["D2 · Release qualification"]
  C2 --> D2
  H1["H1 · Hosted compatibility"] --> D2
  B4["B4 · UID-safe delete API"] --> D2
  D1 --> D2
```

Arrows show completion dependencies, not a ban on fixture-based parallel work.
The UX checkpoint can use labeled sizing fixtures while H1 is pending; release
qualification requires the hosted contract. Optional fabric work stays in its
[own document](rhoai-multi-node-fabric.md).

| Package | Lead | Deliverable |
|---|---|---|
| 1 · A1 | Dashboard / identity | Verified caller transport and audit on each target release. |
| 2 · A2, C3 | ConfigIQ / KServe | Versioned sizing, compatibility and runtime contracts with positive and refusal fixtures. |
| 3 · A3, B1–B2, B4 | Backend | Durable review, recovery, receipt, status and UID-guarded deletion. |
| 4 · B1–B3, C3, U1 | Plugin / UX | Typed client, review, explanations, project list and native links. Start with fixtures. |
| 5 · C1–C3 | Inventory / security | Separate controller, authorized projection, freshness and joint per-node feasibility. |
| 6 · D1, H1 | Maintainers | [Runtime configuration](rhoai-plugin-runtime-configuration.md), registration, separate RBAC, upgrade and hosted compatibility. |
| 7 · U1, D2 | Integration + dashboard, KServe and UX | L4 lifecycle, isolation, recovery, viewport matrix, exclusions and upgrade ownership. |

## Packaging and release decisions

- Keep components in ConfigIQ with separate ownership and permissions. Agree dashboard, KServe and simulator versions; estimate API and installer work after identity and storage decisions. Proposed integration-team support is not a product commitment.
- First-release networking direction: **IB, plus RoCE for wide-EP**, using administrator/user-specified NICs, NADs and resource requests. Expose the full required NIC set to each participating pod and let the application select paths; automatic affinity mapping remains stretch work. Qualify supported runtime/topology shapes and generated pod attachments before release; this does not establish that wide-EP always runs in one pod. P/D is also a candidate when all GPUs and participating NICs required by the chosen layout can be allocated and exposed to the appropriate prefill/decode pods, with joint resource feasibility and P/D KV-transfer qualification separate from collective success and distinct per-role allocation; the same GPU/VF cannot serve both roles and cross-node support is not automatic. Release also requires hosted sizing and aggregate router mapping; P/D qualification remains pending. Disconnected distribution needs separate decisions on licensing, refresh, CVEs, weights/images, size and support.
- Defer custom pool visibility, admin summaries and fleet-count-aware recommendations. Revisit ranking after U1 with explicit opt-in/refresh and selection stability.

## What the prototype proves

The [pinned prototype](https://github.com/thameem-abbas/configiq/blob/ef24279286c9727eb1d2c6cdd8627b8ae3ed3da5/docs/rhoai-integration.md) used `/api/k8s`, private AISim sizing with `include=model_info` and external costing. Janus Qwen3-32B TP2 reached Ready and served chat after a startup-probe adjustment. This proves one serving path, not hosted compatibility, new API identity, runtime equivalence or predicted latency.
