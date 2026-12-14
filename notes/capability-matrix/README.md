# ConfigIQ parallelism, topology, and backend matrix

Snapshot: **2026-12-14**, upstream ConfigIQ [`bbc6ebd24dd76b6c6730e19922b0e5e4f7449893`](https://github.com/redhat-performance/configiq/tree/bbc6ebd24dd76b6c6730e19922b0e5e4f7449893).

This report distinguishes **native simulator capability**, **ConfigIQ prediction API exposure**, **ConfigIQ automatic search**, and **UI exposure**. A schema field alone is not evidence that a simulator can execute it. “Supported” below means structurally supported, subject to model, hardware, version, memory, and kernel coverage; representative successful probes do not certify every combination.

## Executive findings

1. **ConfigIQ restricts BLIS recommendation to one node per P/D pool. BLIS itself can run larger pools.** Local ConfigIQ predictions successfully simulated TP=16 in each P/D pool on 8-GPU H100 nodes: four nodes total. Nine independent workers in each pool also succeeded.
2. **Single-node replicas and multi-node replicas are different from attention DP.** The public aggregate prediction contract has no independent replica-count field. P/D has separate worker counts; recommendation can return replicas.
3. **AISim has broader automatic parallelism search:** dense TP, MoE TP/TEP/DEP/DTP, independent replicas, and P/D pairs. Its default worker-size ladder is 1/2/4/8/16 GPUs, with PP=1. ConfigIQ always selects that default preset.
4. **BLIS search is narrower than BLIS prediction:** TP-only aggregate candidates; TP × worker-count P/D candidates; PP=DP=1; expert parallel disabled. The capacity objective is a distinct exception: it adds aggregate replicas across nodes from per-replica KV capacity.
5. **Pipeline support is backend/role-specific.** AISim replay supports PP>1 only for SGLang disaggregated prefill. BLIS vLLM ran aggregate and prefill PP=2; its NIXL decode path rejected PP=2. BLIS SGLang rejected PP>1.
6. **Some unavailable features are silently ignored rather than rejected.** Unknown CP/replica request keys returned HTTP 200 while the evaluated configuration remained CP=1/replicas=1. AISim's declared `decode_system` field was accepted but omitted from the compiled configuration.

## 1. Terms and accounting

| Dimension | Meaning | ConfigIQ controls |
|---|---|---|
| TP | Tensor-sharded attention/model execution within a worker | `tp_size`; `prefill_tp_size`, `decode_tp_size` |
| PP | Pipeline stages within a worker | `pp_size`; per-pool `*_pp_size` |
| Attention DP | Data-parallel attention ranks, particularly paired with shared MoE experts | `attention_dp_size`; one top-level value applies to both P/D pools |
| MoE TP / ETP | Tensor parallelism of the expert/FFN block | `moe_tp_size`; per-pool `*_moe_tp_size` |
| EP | Expert parallelism of the MoE block | `moe_ep_size`; per-pool `*_moe_ep_size` |
| CP / PCP | Prefill/context parallelism | No public request field |
| DCP | Decode context parallelism | No public request field |
| Independent replicas | Separate serving workers with their own model/KV state | P/D: `prefill_num_workers`, `decode_num_workers`; no dedicated aggregate input |
| P/D | Separate prefill and decode pools | `mode="disagg"` |
| Node topology | Packing workers/ranks onto physical nodes | No explicit `nodes`, placement, or `gpus_per_node` request field; hardware catalog/adapter determine it |

For the exposed CP=1 layouts, logical GPUs per worker are `TP × PP × attention_DP`; EP is a partition of the same ranks, **not another multiplier**. Aggregate cluster GPUs multiply worker GPUs by independent replicas. P/D totals sum the independently replicated pools. Physical allocated node slots can exceed logical GPUs, especially when BLIS rounds each pool to whole nodes.

Sources: [request contract][request], [AISim mapping][ais-map], [BLIS prediction mapping][blis-predict].

## 2. Backend and version choices

These are the **actual local catalog responses** from the image built for the pinned ConfigIQ commit, not assumed upstream engine support.

| Simulator | Serving backend | Modeled / available engine versions | Aggregate | P/D |
|---|---|---|---|---|
| AISim v0.15.0 (`4116ef39`) | vLLM (`vllm`) | 0.14.0, 0.26.0, 0.28.0, 0.30.0, 0.32.0; system-specific | Yes | Yes |
| AISim v0.15.0 | SGLang (`sglang`) | 0.5.10, 0.5.21, 0.5.23; system-specific | Yes | Yes |
| AISim v0.15.0 | TensorRT-LLM (`tensorrt-llm`, SDK `trtllm`) | 1.0.0, 1.3.0rc29, 1.4.0rc2; system-specific | Yes | Yes |
| BLIS v0.22.0 (`3e95d7f8…`) | vLLM | **0.31.0** | Yes | Yes |
| BLIS v0.22.0 | SGLang | **1.0.0+c4af57ff93f3** | Yes, with narrower kernel/architecture coverage | Yes, same caveat |
| BLIS v0.22.0 | TensorRT-LLM | Not modeled | No | No |

AISim systems/version mapping:

| Systems | vLLM versions (default) | SGLang versions (default) | TensorRT-LLM versions (default) |
|---|---|---|---|
| `a100_sxm` | 0.14.0 | 0.5.10 | 1.0.0 |
| `b60` | 0.26.0, **0.28.0** | Not listed | Not listed |
| `b200_sxm`, `b300_sxm`, `gb200`, `gb300`, `h100_sxm`, `h200_sxm`, `l40s`, `rtx_pro_6000_server` | 0.30.0, **0.32.0** | 0.5.21, **0.5.23** | 1.3.0rc29, **1.4.0rc2** |

BLIS lists those same GPU systems except `b60`. Engine versions are properties of the BLIS build, not per-system selections. Its public system IDs translate to native chip identifiers; “GB200 node” must not automatically be interpreted as an eight-GPU server.

AISim omission/`current` resolves the system default and may retry newer declared versions, at most three attempts. Explicit versions, `previous`, and `next` are pins. BLIS accepts its modeled release or omission; `current` is not a BLIS version selector. BLIS's engine *source snapshot* can be newer than its **modeled behavior release**: the vLLM run warnings state this explicitly. Do not substitute the snapshot for the catalog's 0.31.0.

Evidence: [AISim catalog](evidence/backends-aisim.json), [BLIS catalog](evidence/backends-blis.json), [simulator identities](evidence/simulators.json), [BLIS version report](evidence/blis-version.json), [catalog implementation][backends].

## 3. Explicit prediction: backend-specific execution matrix

Legend: **Yes** = representative local execution succeeded; **No** = rejection observed; **Conditional** = see constraint; **Unexposed** = no public input, regardless of native support.

“Reachable” means the configuration can actually execute through ConfigIQ's **prediction API**, not merely that the API accepts its fields. It does not imply UI exposure or automatic recommendation coverage; see §5 and §8. All “Yes” entries retain the model/hardware constraints of the probes.

| Configuration | Reachable through ConfigIQ prediction? | AISim vLLM | AISim SGLang | AISim TensorRT-LLM | BLIS vLLM | BLIS SGLang |
|---|---|---|---|---|---|---|
| Aggregate TP=1 / TP=2 | **Yes — all five combinations** | Yes | Yes | Yes | Yes | Yes |
| Aggregate TP=16 on 8-GPU H100 nodes | **Yes — AISim, all three backends** | Yes | Yes | Yes | **No: ConfigIQ single-node guard** | **No: ConfigIQ single-node guard** |
| Aggregate PP=2 | **Yes — BLIS vLLM only** | No: AISim replay | No: AISim replay | No: AISim replay | Yes | No: BLIS lowering |
| P/D prefill PP=2, decode PP=1 | **Yes — AISim SGLang or BLIS vLLM** | No: AISim replay | **Yes** | No: AISim replay | **Yes** | No: BLIS lowering |
| P/D decode PP=2 | **No — none of the five combinations** | No: AISim replay | No: AISim replay | No: AISim replay | No: native NIXL consumer restriction | No: BLIS lowering |
| Aggregate attention DP=2, dense model | **Yes — AISim, all three backends; API-only** | Yes | Yes | Yes | No: BLIS allows DP placement only for MoE | No: BLIS SGLang DP attention not modeled |
| P/D attention DP=2 | **Yes — AISim, all three backends; API-only** | Yes | Yes | Yes | No: **ConfigIQ requires DP=1** | No: ConfigIQ guard; native DP also unavailable |
| P/D TP=16 per pool | **Yes — all five combinations** | Yes | Yes | Yes | **Yes, two nodes per pool** | **Yes, two nodes per pool** |
| P/D 2 prefill + 3 decode replicas | **Yes — all five combinations** | Yes | Yes | Yes | Yes | Yes |
| P/D 9 prefill + 9 decode replicas | **Yes — verified with both BLIS backends; AISim exposed but unverified at this count** | Structurally exposed; not separately probed | Same | Same | Yes: two nodes per pool at TP=1 | Yes: two nodes per pool at TP=1 |
| Dedicated aggregate replica-count input | **No dedicated control — AISim vLLM replicas=3 reachable through undocumented `decode_num_workers` leak (§6)** | Unexposed; undocumented `decode_num_workers` leak, §6 | Same mapping | Same mapping | Unexposed | Unexposed |
| User-selectable CP / DCP | **No — native support is not exposed** | Unexposed | Unexposed | Unexposed | Unexposed | Unexposed |
| Different prefill/decode GPU types | **No — ignored by AISim adapter or rejected by BLIS adapter** | **Not effective: `decode_system` ignored** | Same mapping | Same mapping | Rejected: one cluster hardware type | Same |
| Separate P/D TP, PP, EP, ETP, batch and worker counts | **Conditional — per-pool fields are exposed, but only backend-valid combinations execute; per-pool EP/ETP are API-only** | Exposed, subject to replay limits | Same | Same | Exposed, subject to derived EP/ETP and DP=1 | Exposed, subject to native limits |
| Different attention DP per P/D pool | **No — independent per-pool DP is not exposed** | Unexposed: one shared field | Same | Same | DP fixed to 1 | DP fixed to 1 |

Dense probes: Qwen3-8B for initial AISim runs; Qwen3-14B for BLIS and follow-up runs; H100 SXM; ISL=128, OSL=8, concurrency=1. Qwen3-8B is **not in this BLIS catalog**, so its initial BLIS failures are catalog rejections, not parallelism evidence.

Sources: [scenario guards][scenario], [prediction mapping][ais-map], [API probe script](probe.py), [boundary probe script](probe_edges.py). Full requests, responses, replay documents, and errors are in `evidence/`.

## 4. MoE configurations

Let `G` denote a worker's attention width (`TP × attention_DP`, since CP is not exposed).

Reachability uses the same definition as Table 3: execution through ConfigIQ's **prediction API**. The “Yes” entries below are verified at width 2 with Qwen3-30B-A3B, not a guarantee for every width/model. Recommendation coverage remains a separate column.

| Strategy | Reachable through ConfigIQ prediction? | Attention layout | Expert/FFN layout | AISim explicit prediction | AISim default recommendation | BLIS through ConfigIQ |
|---|---|---|---|---|---|---|
| Pure MoE TP | **Yes — AISim, all three backends, and BLIS vLLM; BLIS SGLang is model-dependent** | TP=G, DP=1 | ETP=G, EP=1 | Yes; all three backends probed | Searched | vLLM succeeds; native SGLang model coverage is conditional |
| TEP | **Yes — AISim, all three backends; BLIS vLLM native EP is reachable by omitting ETP and setting EP=TP, not by sending the explicit AISim factorization** | TP=G, DP=1 | ETP=1, EP=G | Yes; all three backends probed | Searched | Explicit ETP=1 is rejected for TP>1; **omit ETP and set EP=TP** to request native expert parallel |
| DEP | **Yes — AISim, all three backends, and BLIS vLLM aggregate; attention DP requires the API. BLIS P/D is blocked** | TP=1, DP=G | ETP=1, EP=G | Yes; all three backends probed | Searched | vLLM aggregate succeeds; P/D blocked by ConfigIQ DP=1; SGLang rejected |
| DTP | **Yes — AISim, all three backends; API-only attention DP. No through BLIS's adapter** | TP=1, DP=G | ETP=G, EP=1 | Yes; all three backends probed | Searched | Rejected by adapter: ETP must equal TP |
| Hybrid TP+DP / ETP+EP | **Conditional / unverified — AISim exposes the dimensions, but backend constraints apply; BLIS cannot express arbitrary independent ETP/EP factorization** | Both dimensions >1 | Factorization-dependent | Subject to SDK/backend constraints; not certified by these probes | Default pure-pattern menu excludes hybrids | Not arbitrary: EP/ETP derived by BLIS; no independent factorization |
| Wide EP | **Conditional / unverified — AISim exposes the widths; BLIS exposes a possible P/D path, but blocks aggregate multi-node shapes. No wide-EP execution was verified** | Worker width exceeds one physical node | Model/backend-specific EP partition | Exposed through widths, not a wide-EP switch | Default ladder reaches 16 GPUs/worker; auto-wideEP heuristic applies | Aggregate API node cap blocks it; explicit P/D can span nodes with DP=1 and native EP rules; recommendation never enables EP |

AISim requires `TP × attention_DP × CP = ETP × EP` for affected MoE-capable model families. ConfigIQ resolves omitted ETP/EP to `(TP × attention_DP, 1)`, including dense variants of MoE-capable families. With one value supplied, it infers the other when divisible. Each P/D pool resolves separately.

BLIS does **not** take AISim's independent ETP/EP factorization. ConfigIQ emits `enable_expert_parallel`:

- Aggregate: ETP input must be omitted or equal TP; enabled EP width is `TP × DP`.
- P/D: ETP must be omitted or equal pool TP; enabled EP width is pool TP because DP must be 1.
- Omitted ETP is not proof that native experts are tensor-sharded by TP when EP is enabled. Do not interpret the echoed API input as a universal native factorization.
- BLIS's recommendation scenarios set `enable_expert_parallel=False` and do not search these explicit EP shapes.

MoE probes used Qwen3-30B-A3B at width 2. All four AISim strategies succeeded for all three backends. BLIS vLLM succeeded for pure TP, DEP, and omitted-ETP/native EP. BLIS SGLang rejected this model's architecture; that is a **model/backend intersection failure**, despite the model and backend both appearing individually in catalogs. It does not prove SGLang cannot model any MoE model.

Sources: [width resolver][width], [BLIS guards][scenario], [installed enumeration source](evidence/installed-sdk-sources.json), [8-GPU AISim MoE shapes](evidence/aisim-moe-shapes-8gpu.json).

## 5. Automatic recommendation and replica topology

| Search dimension | AISim through ConfigIQ | BLIS through ConfigIQ | Limiter owner |
|---|---|---|---|
| Aggregate worker shapes | Dense TP; MoE TP/TEP/DEP/DTP | TP only | AISim SDK default preset; BLIS ConfigIQ candidate builder |
| Default GPUs per worker | 1, 2, 4, 8, 16 | Powers of two ≤ catalog GPUs/node | AISim SDK ladder; BLIS ConfigIQ grid |
| PP search | Fixed at 1 | Fixed at 1 | Search-space restrictions; not proof of runtime PP absence |
| Attention DP search | MoE shapes only; dense DP=1 | Fixed at 1 | Search-space restrictions |
| EP / ETP search | Pure MoE patterns with width/backend/KV filters | EP disabled; no independent ETP search | SDK default preset versus ConfigIQ BLIS builder |
| Aggregate replicas: latency/demand/Pareto | Enumerated in SDK candidate space, sampled/evaluated under budget | One aggregate instance per TP candidate | ConfigIQ BLIS search |
| Aggregate replicas: capacity | Adds whole-worker replicas to meet resident-sequence target | Same capacity arithmetic from BLIS's own per-replica KV report | ConfigIQ capacity implementation |
| Aggregate replicas across nodes | GPU-budget enumeration; physical placement not selectable | Capacity objective only; not a multi-replica performance simulation | ConfigIQ BLIS search restriction |
| Single worker spanning nodes | Default 16-GPU shapes can exceed eight-GPU node | Not searched | SDK default ladder / ConfigIQ BLIS node cap |
| P/D worker widths/counts | Independent shapes and independent replica counts per pool | Powers-of-two TP and workers, `TP × workers ≤ GPUs/node` for each pool | ConfigIQ BLIS grid |
| P/D node count | No user-selected node budget; SDK hardware model and total GPU window | Exactly one node per pool | ConfigIQ |
| Heterogeneous P/D hardware | Not forwarded/exposed by search | Not exposed; native scenario uses one cluster hardware type | Adapter and native contract |
| User-pinned recommendation TP/PP/DP/EP/replicas | Not exposed; always `preset="default"` | Not exposed | ConfigIQ API |
| User-pinned search GPU/node range | Not exposed | Not exposed | ConfigIQ service owns windows/ceiling |
| Service candidate-GPU ceiling | Default 1024; AISim may grow effective ceiling to 2× fit floor | Default 1024, additionally hardware-capped except capacity | ConfigIQ |

For an **eight-GPU node**, the BLIS P/D pool menu is exactly:

`(TP, workers) = (1,1), (1,2), (1,4), (1,8), (2,1), (2,2), (2,4), (4,1), (4,2), (8,1)`.

The complete untruncated grid at a 16-GPU ceiling has **100 P/D combinations plus four aggregate candidates** (TP=1/2/4/8). Search budget, model fit, and native failures reduce what actually gets evaluated or returned. The full grid is captured in [blis-8gpu-node-candidate-grid.json](evidence/blis-8gpu-node-candidate-grid.json).

AISim's default menu is not its entire native recommendation API. Its SDK also accepts custom full parallelism presets and independent dimension domains. ConfigIQ's public `RecommendRequest` exposes neither.

Sources: [ConfigIQ AISim recommendation construction][ais-search], [BLIS pool/grid construction][blis-search], [BLIS ceiling exception][blis-ceiling], [installed SDK source](evidence/installed-sdk-sources.json).

### Objective-specific modes

| Objective | AISim | BLIS |
|---|---|---|
| `min_gpus`, `sla_mode=enforce` | Aggregate + P/D unless restricted to agg; service-owned window ladder | Aggregate TP + bounded one-node-per-pool P/D grid |
| `throughput_demand`, `sla_mode=none` | Aggregate + P/D; open-loop replay | Same bounded topology grid, open-loop replay |
| `pareto` | Sampled candidates from both modes; no `mode` override | Bounded topology/concurrency enumeration; optional decision-front prediction |
| `concurrency_capacity`, `sla_mode=none` | Aggregate minimum plus P/D comparison alternatives; optional timing simulations | Aggregate only; replicas may span nodes; **no target-concurrency timing simulation** |

`mode="disagg"` in recommendation means **include P/D**, not “P/D only.” An aggregate result remains possible. `sweep.modes_searched`, evaluated GPU counts, and budget/exhaustiveness fields describe coverage; neither a GPU ceiling nor a successful response proves exhaustive search. Capacity rejects explicit `mode="disagg"` for both simulators.

BLIS recommendation: omitted `fabric` defaults to `roce-200g`; explicit null suppresses P/D. BLIS explicit P/D prediction instead requires a named fabric. Capacity rejects an explicitly non-null fabric. AISim rejects named fabric selections.

## 6. Native simulator capability versus ConfigIQ limiters

| Capability / restriction | Native AISim | Native BLIS | What ConfigIQ limits / where |
|---|---|---|---|
| Multi-node P/D pools | TP16 per pool runs through API | TP16 per pool and 9 workers per pool run through API | **BLIS recommendation only:** one node per pool; `_pd_pool_shapes`, `_recommend_disagg_scenario`, `_window_bounds` |
| Aggregate multi-node worker | TP16 executed | **TP16 across two H100 nodes executed with vLLM and SGLang** | **BLIS adapter:** `TP×PP×DP ≤ GPUs/node`, scenario nodes=1 |
| Independent aggregate replicas | Native `parallelism.replicas=3` executed | Native `--num-instances=9` across two nodes executed with vLLM and SGLang | **API/UI:** no dedicated aggregate replica input; AISim has an unintended per-pool-field leak noted below; **BLIS search:** none except capacity arithmetic |
| Custom recommendation parallelism | SDK custom presets and independent domains | ConfigIQ constructs its own BLIS-run grid | **API:** no exposed search dimensions; AISim always default preset, BLIS hard-coded grid |
| CP / DCP | **Native SGLang CP=2 and vLLM DCP=2 executed**; CP/DCP are model/layout-gated; neither is enumerated by native recommend | **vLLM DCP=2 executed**; SGLang DCP rejected; PCP is attention-backend-dependent and the tested GQA layout was rejected | **API/adapter/UI:** absent; sending invented keys does not activate them |
| Heterogeneous P/D GPU types | **Native H100-prefill/H200-decode executed** using worker `hardware` | Scenario cluster has one hardware type | **AISim adapter:** accepts `decode_system` but never sets worker hardware; **BLIS:** explicit rejection |
| P/D attention DP | Runs for all three AISim backends | **Native vLLM MoE P/D DP=2 executed**; SGLang DP not modeled | **BLIS adapter:** unconditional DP=1 guard |
| Pipeline parallelism | Replay only permits SGLang prefill PP>1 | vLLM aggregate/prefill PP>1 run; NIXL decode PP>1 rejected; SGLang PP lowering absent | Native runtime restrictions **plus** both ConfigIQ recommendation spaces fixing PP=1 |
| Arbitrary expert tensor/expert widths | SDK supports factorized widths subject to backend rules | Native schema uses enable-EP, not independent ETP/EP widths | BLIS's numerical API validation translates a fundamentally different native representation; not just a search cap |
| DP for a dense model | AISim explicit prediction succeeded | vLLM rejects dense DP placement; use independent instances; SGLang DP attention unmodeled | Native BLIS restriction, surfaced as HTTP 502 |
| P/D transfer-delay model | Native `engine.kv_transfer` | Native fabric + connector; CLI has optional contention modeling | ConfigIQ exposes AISim bandwidth only for Pareto; no prediction bandwidth field. BLIS fixes NIXL and does not expose contention switch |
| DP placement/balancing | Backend-specific native controls | Schema: `dp_local`, `data_parallel_load_balancing` | ConfigIQ does not expose these native BLIS fields |
| Router choice / routing policy | Native replay controls | Native router configuration and CLI policy options | BLIS adapter selects pinned agg/P/D reference router files; no arbitrary router input on prediction |
| Attention/FFN disaggregation, encoder pools, speculative layouts | SDK has additional worker/engine structures | Native CLI/schema have additional serving options | ConfigIQ public mode is only `agg`/`disagg`; no AFD/EPD/speculative topology contract |
| Serving engine choice | vLLM, SGLang, TensorRT-LLM catalogs | vLLM and SGLang build reports | TensorRT-LLM absence in BLIS is native, not an artificial ConfigIQ switch |
| Model/GPU coverage | Native performance data and architecture support | Native catalog graph, engine lowering and kernels | ConfigIQ catalog filters/aliases do not guarantee every model×GPU×backend intersection executes |

Native probes deliberately bypass the ConfigIQ request adapter using its replay artifacts; see [probe_native.py](probe_native.py) and [raw results](evidence/native-probes.jsonl). Native-schema presence without execution is described as such.

**Native context constraints:** AISim's installed `supports_cp` model gates allow prefill CP on SGLang, not vLLM/TensorRT-LLM, for the listed implementations; SGLang additionally requires TP=attention-DP=1 when CP>1. CP also participates in the expert-width invariant. Native vLLM DCP is a different dimension: the successful AISim probe used TP=16, DCP=2, whereas TP=2/DCP=2 failed because that GQA layout had no replicated KV heads to deduplicate. BLIS vLLM accepted DCP=2 in the tested layout but refused PCP=2 for its GQA attention backend. These native restrictions exist independently of ConfigIQ not exposing either field. See [model gates](evidence/aisim-cp-model-gates.json), [context probes](evidence/native-context-probes.jsonl), and [native SDK validation source](evidence/installed-sdk-validation.json).

The corrected native SGLang CP probe succeeded with TP=1, attention-DP=1, CP=2, ETP=2, EP=1: [request and result](evidence/native-sglang-cp-corrected.jsonl). Its stderr includes native low-fidelity data fallback warnings, reinforcing that successful execution is not an accuracy certification.

**Undocumented aggregate-replica leak:** although there is no aggregate replica-count contract, AISim's worker builder uses `decode_num_workers` for every role other than prefill, including aggregate. An aggregate request with `decode_num_workers=3` returned `engine.agg.replicas=3`. This is reachable behavior, not a proper aggregate UI/API control. Generic invented `replicas`/`num_workers` keys were ignored. BLIS rejects `decode_num_workers` in aggregate mode. Evidence: [AISim leak](evidence/edge-aisim-agg-decode-workers-leak.json), [BLIS rejection](evidence/edge-blis-agg-decode-workers-leak.json).

### Why increasing BLIS's recommendation ceiling alone is insufficient

The node cap is enforced in multiple places:

1. `_pd_pool_shapes(gpus_per_node)` only yields whole pools that fit one node.
2. `_recommend_disagg_scenario()` writes `nodes=1` for both pools.
3. `_window_bounds()` caps non-capacity P/D candidates at `2 × GPUs/node`.
4. Aggregate scenario generation separately rejects shapes larger than one node.
5. EP and DP candidates are absent independently of the node limit.

Thus raising `AISIMULATORS_MAX_CANDIDATE_GPUS` alone cannot enable larger BLIS performance searches. The candidate topology model, node allocation, and scenario generation need to change together. This report does not modify them.

## 7. Network and placement choices

| Item | AISim via ConfigIQ | BLIS via ConfigIQ |
|---|---|---|
| Named inter-node fabric | None; `/networks` empty | `ethernet-100gbe`, `ib-400g`, `ib-800g`, `roce-200g`, `roce-400g`, `roce-800g` |
| P/D transfer default | No modeled P/D transfer delay when `engine.kv_transfer` omitted | Named fabric required for prediction; recommendation defaults to RoCE 200G |
| Explicit transfer bandwidth | `kv_transfer_bandwidth_gb_per_second`, **Pareto recommendation only** | Rejected; fabric defines transfer model |
| Cross-node TP | No node-placement input; native hardware cost modeling | Explicit P/D allows TP above GPUs/node only in whole-node multiples |
| Node count per pool | Not a public field | Derived as `ceil(workers×TP×PP / GPUs_per_node)` for prediction |
| Same-node colocated P/D | No selectable physical placement contract | Separate node allocation per pool; two nonempty pools require at least two nodes |
| Mixed GPU types within one worker/pool | Not exposed | Not exposed |
| Connector selection | Not exposed | Fixed `NixlConnector`; SGLang also sets native transfer backend `nixl` |
| Concurrent-transfer contention toggle | Not exposed | Native `--pd-transfer-contention` exists, but adapter does not pass it; native default is off |

Evidence: [network catalog](evidence/networks-blis.json), [BLIS prediction node accounting][blis-predict], [AISim recommendation bandwidth mapping][ais-search].

## 8. UI exposure versus REST API

| Setting | Predict UI | REST API |
|---|---|---|
| Simulator/backend/version | Global Settings selection | Request fields |
| Aggregate TP and PP | Editable | Exposed; runtime may reject PP |
| MoE EP and ETP | Editable for models the UI identifies as MoE | Exposed |
| Attention DP | Not sent by Predict page | Exposed; adapter type can forward it |
| P/D TP, PP, workers, batch | Independently editable per pool | Exposed |
| P/D EP / ETP independently per pool | Not forwarded by page's phase controls | Exposed via per-pool fields |
| CP / DCP | No control | No input field |
| Aggregate replica count | No dedicated control | No dedicated input field |
| Node count / placement | No direct control | No direct input field |
| Heterogeneous P/D systems | Not forwarded | `decode_system` declared but ineffective for AISim, rejected for BLIS |
| Recommendation shape restrictions | Workload/objective controls, not a TP/EP search-grid editor | Same limitation |

The KV-cache UI exposes TP/PP/MoE TP/MoE EP, while the memory API also has `attention_dp_size`. `/memory` estimates a worker shape; it has no P/D layout/replica topology input. A memory-estimation result is **not** proof that `/predict` can replay the same PP configuration.

Sources: [Predict page][ui], [estimate adapter][ui-adapter], [memory request][memory].

## 9. Deployment backend is a separate axis

Simulator support does not imply deployable-artifact support.

| Artifact target | Serving backend | Modes | Pins |
|---|---|---|---|
| `llm-d` (default) | **vLLM only** | Aggregate Deployment; P/D DisaggregatedSet | llm-d v1.0.0; vLLM 0.31.0 |
| `dynamo-dgd` | **vLLM only** | Aggregate/P/D DynamoGraphDeployment | Dynamo 1.3.0; vLLM 0.24.0 |

Both simulators can supply evaluated engine sections, but rendering still depends on supported fields/topology and compatible engine version. SGLang/TensorRT-LLM estimates are not equivalent to supported SGLang/TensorRT-LLM deploy targets. Engine-version mismatch requires explicit opt-in; the render gate can reject evaluated fields it cannot reproduce. No deployment or cluster operation was performed.

Sources: [target pins and backend allowlists][deploy], [local target response](evidence/deploy-targets.json).

## 10. Reproducibility and boundaries

Spreadsheet exports: [prediction](prediction-matrix.csv), [MoE](moe-matrix.csv), [recommendation search](search-matrix.csv), [native versus ConfigIQ](native-vs-configiq-matrix.csv), [UI versus API](ui-vs-api-matrix.csv). [Probe index](probe-index.json) maps outcomes to raw evidence; [SHA-256 manifest](evidence-sha256.json) fingerprints the captured evidence.

Final fabric-aware exports: [prediction requirements](final-prediction-fabric-matrix.csv) and [recommendation requirements](final-recommendation-fabric-matrix.csv).

- Image: `ghcr.io/redhat-performance/aisimulators:sha-bbc6ebd24dd7`; full image identity and repository digest in [image.json](evidence/image.json).
- Source revision: `bbc6ebd24dd76b6c6730e19922b0e5e4f7449893` (the original local research worktree was `task-capability-matrix`).
- API probes run locally on `127.0.0.1:17860`, CPU-only, with 4 CPUs/8 GiB allocated.
- Completed **133 recorded checks**: 116 API/catalog calls (70 HTTP 200, 37 HTTP 422, nine HTTP 502) and 17 native probes (ten successful, seven rejected). Rejected probes are useful boundary evidence, not claimed successful configurations.
- The API container `configiq-matrix-bbc6ebd` was stopped after probing; the pinned image and stopped container remain available for reproduction.
- Replay probes use the same image and native simulator CLIs. Each native result saves the modified documents, command, stdout, stderr, and return code.
- Probes are deliberately tiny: they establish capability/rejection and forwarded configuration, **not accuracy, throughput capacity, or realistic scaling**.
- No model weights, production service mutations, cluster deployments, or application-code changes were needed.
- Catalog entries are individual dimensions, not an exhaustive compatibility product. Unprobed model/quantization/hardware intersections remain conditional.
- Unknown fields are not reliable feature probes: the API Pydantic models ignore extras. Inspect `include=debug,engine` to confirm the requested setting actually reached the simulator.
- Error ownership matters: ConfigIQ validation usually returns 422; native BLIS execution refusals can surface as 502. A 502 here often identifies an unsupported native shape, not a connectivity failure.

Re-run `probe.py` and `probe_edges.py` after starting the pinned service image; run `probe_native.py` inside that image with `evidence/` mounted at `/evidence`. The initial Qwen3-8B BLIS catalog rejections are retained to preserve the investigation history.

### Source references

The ConfigIQ sources below are all pinned to the same commit. Installed SDK sources are retained with simulator identity evidence rather than assumed from a moving branch.

[request]: https://github.com/redhat-performance/configiq/blob/bbc6ebd24dd76b6c6730e19922b0e5e4f7449893/services/aisimulators/tools/api_service/app.py#L292-L659
[ais-map]: https://github.com/redhat-performance/configiq/blob/bbc6ebd24dd76b6c6730e19922b0e5e4f7449893/services/aisimulators/tools/api_service/app.py#L2138-L2227
[width]: https://github.com/redhat-performance/configiq/blob/bbc6ebd24dd76b6c6730e19922b0e5e4f7449893/services/aisimulators/tools/api_service/app.py#L2068-L2107
[ais-search]: https://github.com/redhat-performance/configiq/blob/bbc6ebd24dd76b6c6730e19922b0e5e4f7449893/services/aisimulators/tools/api_service/app.py#L1902-L2065
[blis-predict]: https://github.com/redhat-performance/configiq/blob/bbc6ebd24dd76b6c6730e19922b0e5e4f7449893/services/aisimulators/tools/api_service/blis/service.py#L966-L1096
[blis-search]: https://github.com/redhat-performance/configiq/blob/bbc6ebd24dd76b6c6730e19922b0e5e4f7449893/services/aisimulators/tools/api_service/blis/service.py#L1228-L1425
[blis-ceiling]: https://github.com/redhat-performance/configiq/blob/bbc6ebd24dd76b6c6730e19922b0e5e4f7449893/services/aisimulators/tools/api_service/blis/service.py#L1428-L1458
[scenario]: https://github.com/redhat-performance/configiq/blob/bbc6ebd24dd76b6c6730e19922b0e5e4f7449893/services/aisimulators/tools/api_service/blis/scenario.py#L339-L516
[backends]: https://github.com/redhat-performance/configiq/blob/bbc6ebd24dd76b6c6730e19922b0e5e4f7449893/services/aisimulators/tools/api_service/app.py#L5625-L5782
[ui]: https://github.com/redhat-performance/configiq/blob/bbc6ebd24dd76b6c6730e19922b0e5e4f7449893/app/predict/Performance.tsx#L965-L1001
[ui-adapter]: https://github.com/redhat-performance/configiq/blob/bbc6ebd24dd76b6c6730e19922b0e5e4f7449893/lib/api/estimate-adapter.ts#L130-L179
[memory]: https://github.com/redhat-performance/configiq/blob/bbc6ebd24dd76b6c6730e19922b0e5e4f7449893/services/aisimulators/tools/api_service/app.py#L1196-L1231
[deploy]: https://github.com/redhat-performance/configiq/blob/bbc6ebd24dd76b6c6730e19922b0e5e4f7449893/services/aisimulators/tools/api_service/deploy/catalog.py#L18-L185

## 11. Final prediction matrix: topology and fabric requirements

The last two tables apply the **user-specified deployment requirements** below. They are an assessment policy layered onto the capability findings, **not existing ConfigIQ validation or a measured universal performance threshold**.

- **P/D and wide-EP are always classified as multi-node for this assessment.** PP is multi-node when stages cross node boundaries. Cross-node TP also requires a multi-node topology. Independent replicas on separate nodes form a multi-node deployment but do not inherently exchange model-parallel collectives.
- **P/D or wide-EP requires RDMA**, including when combined with PP. Require **one RDMA-capable interface per participating GPU on each node**: eight for eight GPUs. Fewer interfaces means **performance-risk/degraded**, not equivalent performance; no penalty magnitude was established by these probes.
- **Cross-node PP alone permits TCP; RDMA is preferred.** The one-interface-per-GPU requirement is not imposed on PP-only layouts. TCP performance remains workload-dependent; these probes did not measure its penalty.
- A **multi-node fabric declaration** identifies participating nodes, GPUs per node, transport/fabric, per-interface link rate, usable interface count per node, and GPU-to-interface mapping. Effective bandwidth/latency assumptions must be explicit when interpreting performance. Interface count means RDMA-capable data-path interfaces, not merely eight logical names.
- A named fabric or a scalar bandwidth **does not prove** RDMA reachability, one interface per GPU, or usable aggregate bandwidth. ConfigIQ currently exposes no per-node interface-count or GPU/NIC mapping input.

“Reachable” below means reachable through ConfigIQ's prediction API, subject to the model/backend caveats in Tables 3–4. A reachable simulation can still fail the deployment requirements.

| Prediction configuration | Reachable through ConfigIQ? | Multi-node classification | Required transport | Interface requirement | Explicit fabric information and current modeling gap |
|---|---|---|---|---|---|
| Aggregate TP / EP / supported PP entirely within one node | **Yes / conditional** — Tables 3–4 define valid backend/layout combinations | **No** | No inter-node fabric required | No inter-node interface ratio imposed | Confirm all ranks fit the node; node-local GPU interconnect still matters |
| Aggregate TP spanning nodes, without wide-EP | **Yes — AISim**; BLIS adapter blocks it although native BLIS runs it | **Yes** | Declare actual collective transport; no additional hard RDMA rule assigned to TP-only here | Declare actual count/mapping; no universal ratio assigned here | Full fabric declaration required for assessment; AISim has no selectable fabric input, so the result is not validation of the declared network |
| Aggregate independent replicas distributed across nodes | **No dedicated control**; AISim vLLM's undocumented replica-count path was verified | **Yes — deployment only** | Client/router network; no inter-replica RDMA requirement solely from replication | No one-per-GPU rule solely from replication | Declare replica placement and service network; do not confuse replica count with attention DP or infer RDMA requirements from it |
| Aggregate PP spanning nodes, without P/D or wide-EP | **No verified ConfigIQ path** — AISim rejects aggregate PP; BLIS aggregate adapter is single-node | **Yes** | **TCP permitted; RDMA preferred** | Declare actual interface count; no mandatory one-per-GPU ratio for PP alone | Full fabric declaration required if this path is enabled; current aggregate PP=2 BLIS success was single-node, not cross-node proof |
| P/D, one single-node worker per pool | **Yes — all five simulator/backend combinations** in the representative probes | **Yes — always, under this policy** | **RDMA required** | **One RDMA interface per GPU on each participating node; fewer = performance risk** | BLIS prediction requires named `fabric`; choose a matching `ib-*` or `roce-*` entry. AISim prediction has no transfer-bandwidth input and omits modeled P/D transfer delay. Neither validates interface count/mapping |
| P/D with replicated workers, including pools spanning nodes | **Yes** — 2+3 replicas verified with all five combinations; 9+9 verified with both BLIS backends | **Yes** | **RDMA required** | **One per GPU per node; fewer = performance risk** | Declare every pool's node/GPU/interface allocation; BLIS derives pool node counts and models the selected fabric, but offers no NIC-count control or exposed contention toggle |
| P/D with TP spanning nodes within each worker | **Yes — TP=16 per pool verified with all five combinations** | **Yes — inter-pool and intra-worker traffic** | **RDMA required** | **One per GPU per node; fewer = performance risk** | Full declaration must cover both collective traffic and KV handoff. BLIS named fabric does not establish rail/interface provisioning; AISim cannot select that fabric |
| P/D with prefill PP>1, including cross-node stages | **Conditional** — AISim SGLang and BLIS vLLM prefill PP=2 verified; cross-node PP variant not separately verified | **Yes — P/D alone qualifies** | **RDMA required: P/D rule overrides PP-only TCP allowance** | **One per GPU per node; fewer = performance risk** | Declare stage placement and P/D transfer fabric; PP=2 alone does not establish that its stages occupy separate nodes |
| P/D with decode PP>1 | **No** in the tested implementations | **Yes — P/D** | **RDMA required if implemented; does not remove the runtime restriction** | **One per GPU per node if enabled** | Fabric availability cannot make an unsupported simulator layout reachable |
| Wide-EP, aggregate or P/D | **Conditional / unverified** — AISim exposes widths; BLIS blocks aggregate multi-node, exposes a possible P/D path; no wide-EP run verified | **Yes — always** | **RDMA required** | **One per GPU per node; fewer = performance risk** | Full declaration must cover expert collectives and, for P/D, KV handoff. Current ConfigIQ cannot validate NIC count/mapping; BLIS P/D additionally requires its named fabric |
| Any combination containing wide-EP or P/D, including PP | **Conditional on every constituent capability** | **Yes** | **RDMA required; strongest requirement wins** | **One per GPU per node; fewer = performance risk** | Satisfy the combined communication topology; a successful simpler TP/PP prediction does not verify the combined layout |

## 12. Final recommendation matrix: topology and fabric requirements

These requirements describe how a recommendation should be assessed. **Current ConfigIQ does not enforce this fabric/interface policy or filter candidates by available RDMA interfaces.** “Searched” means present in a candidate space, not necessarily evaluated before the search budget expires or returned as the winner.

| Recommendation configuration / objective | Reachable in current recommendation search? | Multi-node classification | Required transport | Interface requirement | Explicit fabric information and current modeling gap |
|---|---|---|---|---|---|
| Single-node aggregate TP; AISim's supported single-node MoE patterns | **Yes** — AISim default shapes; BLIS TP-only, EP disabled | **No**, when the complete worker fits one node | No inter-node fabric required | No inter-node interface ratio imposed | Confirm selected worker width against actual GPUs/node; no fabric prerequisite for an entirely node-local worker |
| Aggregate single worker spanning nodes, without wide-EP | **Conditional — AISim** default ladder reaches 16 GPUs/worker; **not searched by BLIS** | **Yes**, when worker width exceeds node capacity | Declare actual collective transport; TP-only RDMA requirement not separately specified here | Declare actual count/mapping | Full fabric declaration required to assess multi-node performance; AISim's search has no selectable fabric or NIC inventory |
| Aggregate independent replicas across nodes — `min_gpus`, `throughput_demand`, `pareto` | **AISim: searched**; **BLIS: not searched**, one aggregate instance per TP candidate | **Yes — deployment only**, when replicas occupy multiple nodes | Client/router network; no RDMA requirement solely from independent replicas | No one-per-GPU rule solely from replication | Node placement and service-network assumptions remain external; each replica's internal TP/EP topology may impose additional requirements |
| Aggregate replicas across nodes — `concurrency_capacity` | **Yes — both simulators** can add replicas; BLIS does not simulate target-concurrency performance | **Yes — deployment only**, when spread across nodes | No RDMA requirement solely from replication | No one-per-GPU rule solely from replication | Capacity/residency evidence is not fabric-performance evidence. Declare placement; BLIS capacity rejects explicit non-null `fabric` |
| P/D — `min_gpus`, `throughput_demand`, `pareto` | **Yes — both**; BLIS limits the entire prefill pool and entire decode pool to one node each | **Yes — always** | **RDMA required** | **One RDMA interface per GPU on each participating node; fewer = performance risk** | Explicitly declare fabric rather than treating BLIS's omitted-field `roce-200g` default as evidence. AISim only exposes transfer bandwidth for Pareto; other objectives omit modeled P/D transfer delay. Neither checks NIC count |
| P/D with more than one node in a pool | **Conditional — AISim search can form larger pools**; **not searched by BLIS**, despite explicit prediction support | **Yes** | **RDMA required** | **One per GPU per node; fewer = performance risk** | Declare all pool nodes/interfaces and bandwidth assumptions. BLIS's ConfigIQ grid/node ceiling must change before such candidates can be recommended |
| P/D comparison alternatives — `concurrency_capacity` | **AISim: available as larger comparison options**, not the aggregate minimum; **BLIS: unavailable** | **Yes — always** | **RDMA required** | **One per GPU per node; fewer = performance risk** | Residency fit does not validate handoff performance or network provisioning; ConfigIQ does not expose a fabric selection for AISim capacity |
| PP>1, either node-local or cross-node | **No — both current default search spaces fix PP=1** | **Yes if stages cross nodes**; also always yes if combined with P/D/wide-EP | **TCP permitted, RDMA preferred for PP-only**; **RDMA required with P/D/wide-EP** | No mandatory ratio for PP-only; **one per GPU per node with P/D/wide-EP** | Requires search-space changes before recommendation; fabric information alone cannot enable PP candidates |
| Wide-EP, aggregate or P/D | **Conditional — AISim** MoE/default-width search and wide-EP heuristic; **BLIS: not searched**, EP disabled | **Yes — always** | **RDMA required** | **One per GPU per node; fewer = performance risk** | Require full fabric declaration before interpreting performance. ConfigIQ lacks a selectable AISim fabric and per-node NIC inventory; no wide-EP recommendation was execution-verified here |
| Any candidate combining wide-EP / P/D with other dimensions | **Only if all dimensions occur in the search space**; PP>1 combinations currently excluded | **Yes** | **RDMA required; strongest requirement wins** | **One per GPU per node; fewer = performance risk** | Report topology reachability separately from fabric compliance. Missing fabric/interface information means **requirements unverified**; non-RDMA means **fails the stated requirement** |
