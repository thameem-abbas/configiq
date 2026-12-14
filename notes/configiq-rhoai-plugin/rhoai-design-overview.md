# RHOAI design overview

**Baseline** means ConfigIQ before our RHOAI integration. **Added** means our
implemented integration at `22cefc3`. **Future** means proposals, not availability
or support commitments. Exact contracts live separately in
[`rhoai-api-contracts.md`](rhoai-api-contracts.md).

## Design at a glance

```mermaid
flowchart LR
  subgraph B["Baseline: before RHOAI integration"]
    UI["Standalone ConfigIQ UI"]
    PROX["Next.js /api proxies"]
    HOST["Hosted AISimulators<br/>aisimulators.configiq.dev"]
    COST["Hosted aicostings<br/>pricing"]
  end
  subgraph A["Added: our RHOAI integration"]
    EMBED["Same UI in RHOAI mode<br/>iframe + deploy dialog"]
    PLUG["Dashboard plugin<br/>validated postMessage adapter"]
    SIM["Private Janus AISimulators<br/>core API + include=model_info"]
  end
  subgraph D["Existing platform: used by the integration"]
    K8P["Dashboard /api/k8s<br/>authenticated proxy"]
    KS["Kubernetes + KServe<br/>LLMInferenceService"]
  end
  subgraph F["Future: proposed paths"]
    LIVE["Future: reconnect RHOAI<br/>to updated hosted API"]
    PKG["Future: packaged server<br/>for disconnected setups"]
  end

  UI -->|"same-origin fetch"| PROX
  PROX -->|"baseline hosted sizing"| HOST
  PROX -->|"pricing"| COST
  UI -->|"reuse, not a separate UI"| EMBED
  EMBED -->|"same-origin API calls"| PROX
  PROX -->|"Janus backend today"| SIM
  EMBED <-->|"validated bridge"| PLUG
  PLUG -->|"dashboard session"| K8P
  K8P -->|"review / create / status"| KS
  PROX -.->|"future backend option"| LIVE
  LIVE -.->|"after API update"| HOST
  PROX -.->|"future local backend option"| PKG

  classDef baseline fill:#e7f1fa,stroke:#0066cc,stroke-width:1.5px,color:#151515
  classDef added fill:#e9f7df,stroke:#3d7317,stroke-width:2px,color:#151515
  classDef platform fill:#f2f2f2,stroke:#54585c,color:#151515
  classDef planned fill:#fdf7e7,stroke:#795600,stroke-width:1.5px,stroke-dasharray:5 3,color:#3c3f42
  class UI,PROX,HOST,COST baseline
  class EMBED,PLUG,SIM added
  class K8P,KS platform
  class LIVE,PKG planned
  linkStyle 0,1,2 stroke:#0066cc
  linkStyle 3,4,5,6,7,8 stroke:#3d7317
  linkStyle 9,10,11 stroke:#795600
```

**Legend:** blue = pre-integration baseline; green = our additions;
amber/dashed = future proposals. Gray = existing platform infrastructure.
The two solid sizing routes show baseline versus Janus configuration—not simultaneous calls.

## What we added

- One codebase serves standalone and RHOAI, where the dashboard plugin embeds
  ConfigIQ in an iframe. Sizing and pricing use same-origin Next.js `/api`
  proxies.
- Deployment calls use the dashboard's authenticated `/api/k8s` proxy. Cluster
  credentials never enter ConfigIQ; Kubernetes enforces authorization and
  admission, and KServe reconciles the workload.
- The private Janus AISimulators overlay keeps the core sizing API, which
  returns the model's architecture facts with an evaluated answer
  (`include=model_info`). The web gateway points at its ClusterIP. Costing stays
  external. Both are service dependencies; neither receives dashboard or
  cluster credentials.
- Prototype: only aggregated, single-node vLLM deployments are supported; first-release direction adds IB plus RoCE for wide-EP with manual NIC/NAD/resource mapping (full required NIC set per pod, application path selection) and conditional P/D candidacy when all required GPUs/NICs are allocatable per role, with joint feasibility and KV-transfer qualification separate and distinct per-role allocation pending; automated RHAII affinity remains future/stretch.

The facts travel with the sizing result, so there is no second model lookup.
The 2026-12-06 Janus images still expose the removed `/deploy/model-facts`
route until the API and web roll out together.

## Planned, not committed

- **Connect to updated hosted AISimulators.** The hosted service already exists
  at [https://aisimulators.configiq.dev](https://aisimulators.configiq.dev).
  Publish the additive capability there, verify it, then repoint the gateway.
  Hosted updates become available through requests and cache refreshes, not a
  push feed.
- **Packaged disconnected server.** Scope needs agreement with Nathan Scott and
  the PMs because distribution may create support expectations. No support,
  availability or delivery promise is made. Offline operation also needs bundled
  data/dependencies; inference needs locally available weights and serving images.
