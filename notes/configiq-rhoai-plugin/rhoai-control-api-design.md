# Cluster API and privilege boundaries

**Proposed.** Replace the prototype's direct `/api/k8s` calls with one internal `configiq-cluster-api` Deployment. [Review status](README.md) · [Workflow](rhoai-team-design.md)

## Proposed request path

1. The iframe sends typed intents. Check exact origin, window, version and request correlation. The adapter uses the same-origin dashboard backend. Reject arbitrary URLs, verbs, manifests and privileged fields, including through run references.
2. Authenticate the dashboard peer and validate the forwarded OpenShift credential, scope and audience on each target release. Static `authorize:false` proves neither transport nor header stripping. If unsupported, resolve with dashboard maintainers before writes.
3. Use a per-request Kubernetes client **as the caller**. Kubernetes authorizes and admits each operation. Never trust supplied usernames, impersonate broadly or substitute a service account. No credentials in iframe, sizing, reviews or logs. Log correlation IDs, not raw bodies.

### Inventory authorization

| Condition | API behavior |
|---|---|
| Missing, empty or unrelated project grants | Reject before projection (403). Select eligible HardwareProfiles as caller under dashboard rules. Project access, pools, selectors, taints and tolerations never grant Node access. |
| Authorized, fresh, successful, complete caller Node LIST | Return cluster-wide baseline across pools, directly where possible. Only complete success establishes zero. Node access does not grant privileged host or validator data. |
| Denied or revoked LIST | Omit all Node facts/counts. Retain authorized profiles and manual sizing. No named-node enumeration, privileged fallback or browser filtering. Reauthorize before cache hits, 304s and reconnects. |
| Failed, missing, stale or partial LIST | Distinguish each status; omit live rows/counts. Do not use residual rows as compatibility evidence. Preserve selection and mark unverified constraints unknown. |
| Hardware matching | Check joint constraints on the same node in both selection directions. Separate resource/product identity from shape counts; exclude CPU-only rows from accelerator types. Apply [catalog and selection rules](rhoai-team-design.md#inventory-and-multi-node-evidence). |

Defer custom pool visibility and admin summaries pending separate authorization review. No per-pool cache machinery.

## Contract for review

Relative to `/v1`; `P` means `/projects/{project}`. Stable errors: forbidden, unsupported, stale review, UID conflict, unavailable dependency and unknown submit outcome.

| Operation | Contract |
|---|---|
| `GET /projects` | Eligible projects; action-specific hints never authorize subsequent calls. |
| `GET P/hardware-profiles` | Eligible profiles, permitted facts, source, time, freshness, units and unknowns. No scan side effect. Bidirectional recipe guidance schema still open. |
| `POST P/deployment-reviews` | Validate sizing intent, run reference, profile/overrides and name. Map and dry-run `LLMInferenceService` as caller. Return exact manifest, digest, warnings and expiring review ID. |
| `POST P/deployments` | Accept only acknowledged review ID. Reauthorize, claim atomically and create as caller. Return name, UID and run receipt, not readiness. |
| `GET P/deployments/{name}?uid=…` | Observed conditions, identity and provenance; reject replacement attribution. |
| `DELETE P/deployments/{name}?uid=…` | Require confirmation, caller authorization and UID precondition. Distinguish requested from completed. |

**Recovery:** share durable state across replicas. Before create, persist an operation UUID bound to cluster, caller, project UID, deterministic name and reviewed manifest; annotate the resource. After response loss, require matching operation metadata and admission-aware manifest checks. Persist the Kubernetes UID and require it thereafter. Denied reads or mismatches remain unresolved/conflict; never auto-retry or adopt by name/time. This guards accidental collisions, not copied annotations by another writer.

## Source layout and ownership

| ConfigIQ location | Responsibility and permissions |
|---|---|
| `integrations/rhoai-contract/openapi.yaml` | Versioned schemas, examples, errors and compatibility policy for server, generated TypeScript client and tests. No Kubernetes dependency. |
| `integrations/rhoai-plugin/` | Navigation, bridge, typed client, progress/errors and public runtime config. No scanner or workload grants. |
| Web app and `services/aisimulators/` | Hosted/embedded sizing and capabilities. No cluster credentials or scanner access. Web OAuth guards ingress only. |
| `services/rhoai-cluster-api/` | Dashboard-only ingress. Sole interactive API and authoritative mapper. Separate service identity/client for designated inventory reads and chosen store only. No host mounts, privileged SCC, RBAC administration or workload grants. |
| `services/rhoai-inventory/` | Admin-managed separate Deployment and identity. List/watch approved Nodes and profiles; publish only designated private inventory object. No host mounts, privileged SCC, probes, inference rights or user-facing Service. |
| `integrations/rhoai-deploy/` | Registration, install/upgrade, accounts, RBAC, ConfigMaps and Secret references. Show optional permissions separately. |

### General inventory and optional multi-node validation

- One active writer lists both sources at startup. Watch selectors, allowlisted topology/accelerator labels, allocatable CPU/memory/accelerators, Ready and cordon. Group matches without hiding differences. Cordoned nodes remain installed but not eligible; missing labels are unknown. No utilization or free-capacity claim.
- Coalesce bounded atomic snapshots including removals. Periodically relist; reconnect with backoff and relist expired resource versions. Track last change separately from last successful confirmation per source. Heartbeat alone cannot renew freshness.
- Serve snapshot ID and per-source freshness without synchronous controller calls. Keep stale records private. Agree maximum delay and stale window before choosing intervals. Namespace readers cannot access raw snapshots.
- Only a replica spanning nodes warrants [optional fabric validation](rhoai-multi-node-fabric.md). Never wait for it to publish baseline inventory.

## Review and acceptance gates

| Reviewer | Required evidence |
|---|---|
| Dashboard / identity | Resolve transport and standalone web access. Reject direct/unauthenticated calls; audit the real user and deny submit after revocation. |
| Backend / KServe | Before framework choice, settle transport and store, permissions and separate short review vs longer project-authorized receipt retention. Review schemas, allowed fields, provenance and deletion. Test concurrency, crash, timeout and replacement. |
| Lab | In browser as `configiq-deployer`, review → create → status → delete in `configiq-deployer-test`; deny another project. Inspect rendered frontend/API roles for zero serving creation grants. |
| Inventory / security | Approve fields, publication, RBAC and freshness. Test real profile and single-node sizing without extras, Ready/cordon delay, quiet revalidation, broken watch plus removal/relist, and denied scan. Verify serialized authorization cases above including warm cache and both compatibility directions. |
