"""Targeted follow-up probes: catalog-supported BLIS model, MoE and boundary cases."""
import concurrent.futures
from probe import probe

cases = []
for sim in ("aisim", "blis"):
    backends = ("vllm", "sglang", "tensorrt-llm") if sim == "aisim" else ("vllm", "sglang")
    for backend in backends:
        base = dict(simulator=sim, backend=backend, model_path="Qwen/Qwen3-14B",
                    system="h100_sxm", isl=128, osl=8, batch_size=1)
        shapes = {
            "pd-prefill-pp2": {"mode": "disagg", "prefill_pp_size": 2},
            "pd-decode-pp2": {"mode": "disagg", "decode_pp_size": 2},
            "pd-dp2": {"mode": "disagg", "attention_dp_size": 2},
        }
        if sim == "blis":
            shapes.update({
                "tp1": {}, "tp2": {"tp_size": 2}, "pp2": {"pp_size": 2},
                "dp2": {"attention_dp_size": 2}, "tp16": {"tp_size": 16},
                "pd": {"mode": "disagg"},
                "pd-replicas": {"mode": "disagg", "prefill_num_workers": 2, "decode_num_workers": 3},
                "pd-tp16": {"mode": "disagg", "prefill_tp_size": 16, "decode_tp_size": 16},
                "pd-tp12": {"mode": "disagg", "prefill_tp_size": 12},
                "pd-9replicas": {"mode": "disagg", "prefill_num_workers": 9, "decode_num_workers": 9},
            })
        for name, shape in shapes.items():
            body = {**base, **shape}
            if sim == "blis" and body.get("mode") == "disagg":
                body["fabric"] = "roce-200g"
            cases.append((f"edge-{sim}-{backend}-{name}", "/predict?include=config,engine,debug", body))
        moe_shapes = {
            "moe-tp": dict(tp_size=2, moe_tp_size=2, moe_ep_size=1),
            "moe-tep": dict(tp_size=2, moe_tp_size=1, moe_ep_size=2),
            "moe-dep": dict(tp_size=1, attention_dp_size=2, moe_tp_size=1, moe_ep_size=2),
            "moe-dtp": dict(tp_size=1, attention_dp_size=2, moe_tp_size=2, moe_ep_size=1),
        }
        if sim == "blis":
            moe_shapes["moe-derived-ep"] = dict(tp_size=2, moe_ep_size=2)
        for name, shape in moe_shapes.items():
            cases.append((f"edge-{sim}-{backend}-{name}", "/predict?include=config,engine,debug",
                          {**base, "model_path": "Qwen/Qwen3-30B-A3B", **shape}))
    base = dict(simulator=sim, backend="vllm", model_path="Qwen/Qwen3-14B",
                system="h100_sxm", isl=128, osl=8, batch_size=1)
    for name, extra in {
        "cp-unexposed": {"cp_size": 2, "dcp_size": 2},
        "replicas-unexposed": {"replicas": 3, "num_workers": 3},
        "heterogeneous-pd": {"mode": "disagg", "decode_system": "h200_sxm"},
    }.items():
        body = {**base, **extra}
        if sim == "blis" and body.get("mode") == "disagg":
            body["fabric"] = "roce-200g"
        cases.append((f"edge-{sim}-{name}", "/predict?include=config,engine,debug", body))

if __name__ == "__main__":
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
        list(executor.map(probe, cases))
