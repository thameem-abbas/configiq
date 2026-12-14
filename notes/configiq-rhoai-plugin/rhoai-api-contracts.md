# RHOAI API contracts

**Status:** describes the current code at `22cefc3`. These are internal
contracts, not a public compatibility promise. Field names are exact; a client
omits an optional field instead of sending a default.

Two deployment surfaces are deliberately separate:

- **Standalone artifact export** — browser → ConfigIQ Next.js `/api/deploy*`
  → AISimulators. It renders a bundle; it does not create cluster resources.
- **RHOAI deployment** — ConfigIQ iframe ↔ dashboard plugin over
  `postMessage` → dashboard `/api/k8s` → KServe. No dashboard credential ever
  enters ConfigIQ.

## Component map

```mermaid
flowchart LR
  subgraph Browser
    UI[ConfigIQ UI<br/>iframe]
    DP[RHOAI dashboard page<br/>plugin]
  end
  subgraph ConfigIQ host
    NX[Next.js app/api proxies]
  end
  subgraph Dashboard host
    K8P["/api/k8s<br/>current-user proxy"]
  end
  A[AISimulators REST]
  C[aicostings REST]
  K[Kubernetes API]
  R[KServe controller<br/>LLMInferenceService]

  UI -->|same-origin fetch| NX
  NX -->|AISIMULATORS_GATEWAY_URL| A
  NX -->|AICOSTINGS_GATEWAY_URL| C
  UI <-->|configiq.rhoai/v1<br/>postMessage| DP
  DP -->|same-origin, dashboard session| K8P
  K8P --> K
  K -->|reconcile| R
```

Trust boundaries: the bridge is a UI capability channel, not an authorization
boundary; the dashboard proxy authenticates the current user; Kubernetes
performs final authorization and admission. AISimulators and aicostings are
configured server-side network dependencies, not user-authenticated services.

## Review and create sequence

```mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant C as ConfigIQ iframe
  participant P as Dashboard plugin
  participant D as Dashboard /api/k8s
  participant K as Kubernetes/KServe

  U->>C: Open deploy dialog
  C->>P: deployment:request {action: projects}
  P->>D: raw discovery, projects and SSAR calls
  D->>K: reads and authorization reviews
  K-->>D: results
  D-->>P: raw API bodies
  P->>P: derive permitted projects
  P-->>C: {projects, modes: [agg]}
  U->>C: Open/Review deployment
  C->>C: validate intent
  C->>C: read model facts from the evaluated answer
  Note over C: The sizing call carried include=model_info;<br/>no second model lookup
  C->>P: deployment:request {action: review, intent}
  P->>P: build generated manifest
  P->>D: SSAR create, then POST LLMInferenceService (dryRun=All, fieldValidation=Strict)
  D->>K: admission dry-run
  K-->>D: accepted
  D-->>P: 2xx with JSON object
  P->>P: store generated manifest + 5-min reviewId
  P-->>C: {reviewId, manifest, warnings}
  U->>C: acknowledge and Create deployment
  C->>P: deployment:request {action: submit, reviewId}
  P->>P: consume reviewId before any I/O
  P->>D: SSAR create, then POST the generated manifest
  D->>K: create
  K-->>D: object with UID
  D-->>P: metadata
  P-->>C: {namespace, name, uid, state: Created}
  U->>C: Refresh deployment status
  C->>P: deployment:request {action: status, namespace, name, uid}
  P->>D: SSAR get, then GET the resource
  D->>K: read
  K-->>D: object
  D-->>P: raw resource
  P->>P: compare request uid, extract conditions/url
  P-->>C: status
```

## 1. Browser to ConfigIQ Next.js routes

Same-origin only. Browser code never calls AISimulators or aicostings directly.
Successful responses are `no-store` unless noted. Most errors use
`{status: "failed", error: {code, message}}`; an upstream answer may be passed
through unchanged. `/api/integration` is the exception: invalid configuration
returns `{error: "Invalid ConfigIQ integration configuration"}` with 503.

| Route | Request | Success | Failure and notes |
|---|---|---|---|
| `GET /api/integration` | none | `{mode: "standalone"}` or `{mode: "rhoai", dashboardOrigin}` | `503 {error: "Invalid ConfigIQ integration configuration"}`; dynamic, no-store |
| `GET /api/catalog` | none | `{simulators, timeoutSeconds, ...legacy}` | `503` missing gateway, `502` invalid/unavailable; `s-maxage=600, stale-while-revalidate=3600`; CORS `*` |
| `POST /api/recommend` | request schema in `lib/api/schemas` | result JSON, or SSE progress when `Accept: text/event-stream` | `400`, `422`, `429`, `502`, `503`, `504`; preserves upstream error code when present |
| `POST /api/predict`, `/api/estimate`, `/api/memory` | domain request | result JSON | same gateway error family |
| `GET /api/gpus` | none | GPU catalog | gateway error family |
| `GET /api/deploy/targets` | none | `{targets: DeployTargetInfo[]}` | `503` not configured, `502`, `504`; no-store |
| `POST /api/deploy?format=zip` | `DeployRequest` | `DeployArtifact` JSON or zip bytes | `400` bad JSON; upstream `404`/`422` preserved; non-zip body on zip request is `502 AISIM_INVALID_RESPONSE`; `502`, `504` |

`DeployRequest` carries `target`, the evaluated `engine` section, `system`,
`isl`, `osl`, and optional `concurrency`, `namespace`, `name_prefix`, `image`,
`allow_engine_version_mismatch`, `served_model_name`, `model_config_data`. It
never carries a sizing request; the service either reproduces the evaluated
limits or refuses.

## 2. Next.js to AISimulators

Server-to-server against `AISIMULATORS_GATEWAY_URL`. ConfigIQ adds no user
identity or bearer token; trust is the deployment's URL/network configuration.
The gateway may be public HTTPS or a private ClusterIP. The browser cannot infer
which one is in use.

- Default request timeout is 90 s (`AISIMULATORS_TIMEOUT_SECONDS`); catalog uses
  a 30 s baseline. `/deploy/targets` and `/deploy` preserve upstream
  `404`/`422`.
- Catalog discovery reads `/simulators`, then each simulator's `/models`,
  `/systems`, `/backends`, and `/networks`.
- Sizing calls are `/recommend`, `/predict`, `/memory`; deployment export uses
  `/deploy/targets` and `/deploy`.
- Every sizing result reports the producing `simulator`; optional sections are
  absent when unavailable, never zero. The frontend does not replace a
  requested simulator or recompute a default.

`/recommend` and `/predict` accept `include=model_info`, which reports the
model's architecture section beside the evaluated answer:
`{model, available, is_moe, architecture, source, reason}`. It is classified
once, before evaluation, from the same evaluated model source.
`is_moe: false` means expert tensor/expert parallelism are inapplicable and must
not be mapped; it is never inferred from a missing expert count or a model name.
A supplied `model_config_data` is authoritative and is reported as `source:
"supplied-config"`; otherwise a config that ships inside the service image (a
bundled model id) is reported as `source: "resolved"`. An id whose config would
be fetched from the model hub at evaluation time reports `available: false`
with a `reason` asking for `model_config_data`, because that lookup cannot be
pinned to the evaluated run. A local checkpoint directory is likewise reported
unavailable: its files can change between the metadata read and the evaluation.
BLIS prices its own embedded catalog graph, so the request's supplied config is
not its input. Its section reports the architecture and expert routing of the
resolved catalog entry it evaluates, with `source: "catalog"`; a supplied config
does not supply those facts. An unresolvable model, unsupported architecture or
source with no architecture likewise leaves the facts null and reports
`available: false`; it never becomes a dense answer. That classification
failure does not fail the sizing answer, unlike an evaluation the simulator
itself rejects.

The dashboard integration asks for this section server-side on both sizing
routes, so the browser sends no simulator-specific include. A web build paired
with an API that predates the include sees no section, and a review that needs
the facts reports the capability gap instead of assuming dense. The dashboard
plugin's intent schema accepts `catalog` alongside the other two provenance
values, so rebuild it with the web and API rather than pairing it with an older
`modelFacts` enum. Roll out all three together; the standalone
`/deploy/model-info` route no longer exists.

## 3. ConfigIQ iframe ↔ dashboard plugin bridge

Channel: `configiq.rhoai/v1`. Every message is a strict object; extra fields are
rejected. `requestId` is a UUID correlation nonce, not an authorization token.
`standalone` never loads the bridge. `rhoai` loads it only inside an iframe and
only for the exact configured dashboard origin.

| Type | Payload | Reply |
|---|---|---|
| `capabilities:request` | `{channel, type, requestId}` | `capabilities:response` |
| `capabilities:response` | `{channel, type, requestId, capabilities: {deploy: boolean}}` | — |
| `deployment:request` | `{channel, type, requestId, operation}` | `deployment:response` |
| `deployment:response` | `{channel, type, requestId, result?}` or `{..., error: string}` | — |

Common rules: accept only the exact configured peer origin and window source
(`event.origin`, `event.source`); never trust a referrer, query parameter or
hostname heuristic. Every message must pass its strict schema. The two
directions do not enforce identical correlation rules:

- **Child:** capability discovery keeps one pending probe `requestId`. Each
  operation request installs its own listener and UUID, accepts only that ID,
  and clears it on first use. Late, duplicate or replayed responses are ignored.
- **Parent:** checks origin/source, schema and that `requestId` is a UUID. It
  keeps no request-ID dedup state and does not require a prior capability
  handshake before executing an operation. The capability gate lives in the
  child UI context, not in parent operation acceptance.
- Capability probes run every 15 s with a 5 s timeout. A resolver failure
  returns `{deploy: false}`; a missing, malformed, late or mismatched response
  is ignored, and the timeout sets capabilities to `null`. The child then hides
  deployment controls.
- The child times out operation requests after 60 s. A submit timeout is
  ambiguous: check the named project before starting another review.
- Messages carry intent, manifests and results only. No password, token,
  kubeconfig, service credential or dashboard Authorization header crosses the
  bridge.
- `capabilities.deploy` is a presentation gate, not an authorization decision.
  The parent rechecks permissions at review, submit and status.
- The response schema makes `result` and `error` independently optional, so a
  message with both or neither parses; the implementation emits exactly one.

`operation` is a strict discriminated union:

| Action | Input | Result |
|---|---|---|
| `projects` | none | `{projects: string[], modes: ["agg"]}` |
| `review` | `{intent: DeploymentIntent}` | `{reviewId, manifest, warnings: string[]}` |
| `submit` | `{reviewId}` | `{namespace, name, uid, state: "Created"}` |
| `status` | `{namespace, name, uid}` | `{conditions, url}` |

`DeploymentIntent` fields:

| Field | Shape |
|---|---|
| `namespace`, `name` | DNS label, max 63, lowercase alphanumeric/hyphen |
| `modelUri` | exactly `hf://${engine.model}` |
| `image` | trimmed, then a registry/repository with a tag or `sha256` digest; forwarded unchanged |
| `gpuResource` | `vendor/resource`, for example `nvidia.com/gpu` |
| `nodeSelector` | string-to-string map |
| `cpu`, `memoryGi` | positive integers, per replica; `cpu` max 1024, `memoryGi` max 16384 |
| `modelFacts?` | `{model, isMoe, architecture, source: "resolved"｜"supplied-config"｜"catalog"}` |
| `engine` | evaluated `EngineSection`; see below |

`EngineSection` is `{model, backend, backend_version, mode, agg, prefill,
decode, router}`. Each role carries limits as `{value, source}` where `source`
is `evaluated`, `requested`, `backend-default` or `not-modeled`, plus
`extra_args` and `env`. Provenance is data: a `not-modeled` limit is not a zero.
`replicas` and `tensor_parallel_size` must resolve positively; other null or
`not-modeled` limits are omitted; a stated evaluated limit the adapter cannot
map is refused.

An aggregated BLIS prediction reports `replicas` as an evaluated `1` because the
evaluated scenario held one colocated pool and BLIS's default instance count is
one. That positive value is what allows the aggregated mapping. A BLIS
recommendation additionally reports the pinned router configuration the run
actually routed with (ConfigIQ supplies a non-default EndpointPicker
configuration, so the router is evaluated even for one instance); the adapter
refuses that field rather than deploying an artifact that omits the router the
prediction priced.

## 4. Plugin to dashboard authenticated Kubernetes

`createDeploymentOperations` calls the dashboard's same-origin `/api/k8s` proxy
with `credentials: "same-origin"`. The dashboard session authenticates the
request; ConfigIQ never receives the session token.

| Step | Call |
|---|---|
| Discovery | `GET /apis/serving.kserve.io/v1alpha2`; require `llminferenceservices` |
| Projects | `GET /apis/project.openshift.io/v1/projects`, then a `SelfSubjectAccessReview` for `create` and `get` per project |
| Review | Build the manifest, check `create`, then `POST /apis/serving.kserve.io/v1alpha2/namespaces/<ns>/llminferenceservices?dryRun=All&fieldValidation=Strict` |
| Submit | Check `create` again, then `POST` the exact generated manifest to the collection |
| Status | Check `get`, then `GET /apis/serving.kserve.io/v1alpha2/namespaces/<ns>/llminferenceservices/<name>` |

Each call has a 30 s timeout. A non-OK response reads a `message` string when
present and otherwise reports the status. The dashboard returns raw discovery,
project and SelfSubjectAccessReview bodies; the plugin derives the permitted
project list. Project checks are batched four at a time; capability discovery
stops at the first eligible project.

Opening the dialog issues one `projects` operation automatically; there is no
manual load button. The UI dedupes the effect, shows loading/error/empty states,
and clears a selected namespace that is no longer in the permitted list.

Review lifecycle: the generated manifest is stored in browser-side dashboard
adapter memory, not in the ConfigIQ server process, behind a UUID `reviewId` for
300 s; at most 20 reviews are pending. Submit deletes the entry **before** the
authorization check and create, so a lost response cannot cause an automatic
second create. The stored manifest is the adapter-generated one; a dry-run
success is a `2xx` with a parseable JSON object, and that admitted response body
is discarded rather than stored or submitted. An empty `204` is not a success. A
review ID is a workflow identifier for the adapter instance, not a user
credential. Reloading the ConfigIQ iframe does not
necessarily dispose the parent adapter; a dashboard page reload/remount does.

For status, the plugin reads the live object, compares its UID with the
request-supplied `uid`, and then extracts `conditions` and `url`. It keeps no
stored creation receipt, so this detects replacement relative to the requested
UID; it does not prove which adapter created the resource.

The submitted resource is aggregated-only:

```text
apiVersion: serving.kserve.io/v1alpha2
kind: LLMInferenceService
metadata: namespace, name, dashboard/managed-by labels, model-type annotation
spec.model: {uri: hf://..., name}
spec.replicas: evaluated replicas
spec.parallelism.tensor: evaluated tensor_parallel_size
spec.template.nodeSelector: user map
spec.template.containers[0]:
  name: main
  image: user tag/digest
  resources.requests/limits: cpu, memory, <gpuResource>: tensor_parallel_size
  env: VLLM_ADDITIONAL_ARGS: rendered evaluated flags
```

Mapping limits are explicit:

- **Supported:** aggregated vLLM with one role. `spec.replicas` and
  `spec.parallelism.tensor` must resolve to positive integers and are copied
  from the evaluated result; the GPU resource request equals tensor
  parallelism. Other limits that are null or `not-modeled` are omitted.
- **Refused:** `mode: disagg` returns an explicit unimplemented error; a backend
  other than `vllm`; a second role; a router configuration; custom `extra_args`
  or `env`; pipeline/data/context/decode-context parallelism above 1; and a
  non-neutral expert layout the adapter does not implement.
- **Expert fields:** constraints apply only when the evaluated layout states a
  non-null expert value. A dense model (`is_moe: false`) may drop only neutral
  values (`EP` absent/1; `ETP` absent/1/equal to TP). A MoE model requires
  `ETP == TP` and `EP == 1`; any other stated value is refused as unproven, not
  silently normalized.
- **Inputs:** public Hugging Face models only (`hf://...`); no credential,
  Secret or external route is created. CPU, host memory and node selector are
  deployment assumptions, not simulator estimates.

## 5. KServe runtime boundary

ConfigIQ does not create a Deployment or Service directly. The KServe controller
reconciles the `LLMInferenceService`; the resulting pod pulls the model and
starts the serving runtime. A successful create returns a UID, not Ready.
Admission proves schema/defaulting only. It does not prove:

- the image runs the evaluated vLLM version or that a tag still points at the
  reviewed image;
- the requested GPU/CPU/memory will schedule;
- the model download, startup probe or inference will succeed;
- that measured performance matches the new runtime.

The observed UI/template default startup window is 60 × 10 s (10 min). A test
resource was manually patched to `failureThreshold: 240` (40 min) with explicit
user authorization; the adapter has no startup-probe setting and the UI does not
default to 40 minutes.

## Validation and provenance boundaries

| Stage | Validates | Authoritative for | Does not validate |
|---|---|---|---|
| ConfigIQ UI | Input shape, required fields, cross-field intent | User's explicit choices | Sizing, cluster permission, manifest validity |
| Next.js proxies | JSON shape where defined, gateway configuration, timeout/status | Transport and error mapping | Simulator domain rules, authorization |
| AISimulators REST | Sizing inputs, simulator/model resolution, deploy render and gate | Simulator result, SDK model facts, rendered artifact | Cluster permission, image/runtime compatibility |
| Bridge | Origin/source, strict schema; child request-ID correlation; child capability presence | Child UI capability availability | User identity, Kubernetes authorization, parent request-ID dedupe or handshake prerequisite |
| Dashboard plugin | Intent-to-manifest mapping, resource-name/schema constraints, SSAR pre-check | Manifest content for the reviewed request | Final RBAC/admission, scheduling, readiness |
| Kubernetes/KServe | RBAC, admission, defaulting, reconciliation | Resource acceptance and runtime state | Performance accuracy, model behaviour |

## Known contract gaps

These are current behaviours to review, not claims of an RBAC bypass and not
fixes implemented by this document.

1. **Dry-run body is discarded.** Review stores and returns the generated
   manifest; the admitted dry-run response body is not used. Create posts the
   generated manifest again. Admission defaulting or mutation is therefore not
   reflected in the reviewed object (`lib/rhoai/operations.ts:77-95`).
2. **Model facts are supplied by the iframe child.** The adapter checks that
   `facts.model` equals `engine.model`, but the facts are not server-attested,
   signed or revision-bound; `source` is a reported label, not proof. A trusted
   child is assumed (`components/deploy/RhoaiDeployButton.tsx:163-165`,
   `lib/rhoai/deployment.ts`).
3. **Review IDs are browser adapter memory and unbound.** `reviewId` lives in
   the dashboard adapter instance, not the ConfigIQ server process, for 300 s;
   it is single-use, consumed before authorization/create, and capped at 20.
   It is not bound to a user or session. A dashboard page reload/remount loses
   it; reloading the ConfigIQ iframe does not necessarily dispose the parent
   adapter (`lib/rhoai/operations.ts:80-103`).
4. **UID check uses the request-supplied UID.** Status compares the live
   object's UID with the `uid` sent in the request. There is no stored creation
   receipt, so this detects replacement relative to that request; it does not
   prove this adapter created the resource originally
   (`lib/rhoai/operations.ts:108-110`).
5. **Capability timing is shorter than permission work.** A capability resolver
   failure returns `{deploy: false}`; a missing, malformed, late or mismatched
   answer is ignored and the 5 s timeout sets capabilities to `null`. Refresh
   is 15 s, while backend permission calls allow 30 s and scan projects in
   batches. A slow API can look like “no capability”; losing capability
   unmounts the child dialog and its receipt/status state
   (`lib/rhoai/bridge.ts:29-30`, `lib/rhoai/operations.ts:26-62`,
   `components/deploy/RhoaiDeployButton.tsx:29-40`).
6. **FastAPI validation details can become generic errors.** Upstream `422`
   bodies with a `detail` array pass through the deploy proxy, but the deploy
   client only reads a string `detail`, so the user sees the fallback message
   (`lib/api/deploy-proxy.ts:55-60,128-129`, `lib/api/deploy.ts:137-139`).
7. **Hosted service must pair with this client.** The facts arrive as
   `include=model_info` on the evaluated answer. An API that predates the
   include returns no section; the deployed Janus API and web images also still
   call or serve the removed `/deploy/model-facts` route, so a paired rollout is
   required. Until then, a review that needs the facts reports the capability
   gap rather than assuming a dense model.

## Review record

Source-only review: an independent reviewer derived behaviour from the code at
`22cefc3` first, then compared those findings with these drafts. No live
cluster, browser session, network call, test suite or Mermaid parser was run or
is claimed here. Operational statements rely on the dated evidence in
[`rhoai-integration.md`](https://github.com/thameem-abbas/configiq/blob/ef24279286c9727eb1d2c6cdd8627b8ae3ed3da5/docs/rhoai-integration.md) (2026-12-06 to 2026-12-08) and the
Janus README.

Documentation corrections from that comparison include: conditional model-facts
lookup, asymmetric child/parent correlation, raw dashboard API bodies, browser
adapter review IDs, request-supplied status UID, model-facts `404`→`503`
mapping, and intent bounds. The code observations under Known contract gaps are
separate from those documentation corrections; they are not claimed as proven
exploits or fixes. No code, commit, deployment or matrix change was made.

## Future distribution implications

- **Hosted AISimulators update:** the same contracts become usable after the
  hosted build advertises the additive endpoints and its pinned data revision.
  Clients read capabilities on demand; no push, subscription or live stream is
  defined.
- **Disconnected package:** these contracts are necessary but not sufficient.
  A supported package also needs every OS/Python dependency, pinned simulator
  data, model configs, model-server and router images, pricing strategy, and
  install/upgrade/rollback assets. Those are product decisions, not present
  endpoints. Disconnected availability requires agreement from Nathan Scott and
  the PMs; see [`rhoai-design-overview.md`](rhoai-design-overview.md).
