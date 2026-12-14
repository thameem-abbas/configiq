"""Reproduce the bounded ConfigIQ API probes against a local pinned image."""
import concurrent.futures
import json
import pathlib
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).parent
BASE = "http://127.0.0.1:17860"


def call(path, body=None):
    request = urllib.request.Request(
        BASE + path,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=100) as response:
            return {"status": response.status, "body": json.load(response)}
    except urllib.error.HTTPError as error:
        return {"status": error.code, "body": json.load(error)}
    except Exception as error:
        return {"error": str(error)}


def probe(item):
    name, path, body = item
    result = {"name": name, "path": path, "request": body, **call(path, body)}
    (ROOT / "evidence" / f"{name}.json").write_text(json.dumps(result, indent=2) + "\n")
    response = result.get("body", {})
    print(name, result.get("status", result.get("error")),
          str(response.get("detail", ""))[:500], flush=True)
    return result


if __name__ == "__main__":
    (ROOT / "evidence").mkdir(exist_ok=True)
    catalogs = [
        (f"{endpoint}-{sim}", f"/{endpoint}?simulator={sim}", None)
        for sim in ("aisim", "blis")
        for endpoint in ("backends", "systems", "models", "networks")
    ] + [("simulators", "/simulators", None), ("deploy-targets", "/deploy/targets", None)]
    for item in catalogs:
        probe(item)
    cases = []
    for sim in ("aisim", "blis"):
        for backend in ("vllm", "sglang", "tensorrt-llm"):
            base = dict(simulator=sim, backend=backend, model_path="Qwen/Qwen3-8B",
                        system="h100_sxm", isl=128, osl=8, batch_size=1)
            shapes = {
                "tp1": {},
                "tp2": {"tp_size": 2},
                "pp2": {"pp_size": 2},
                "dp2": {"attention_dp_size": 2},
                "tp16": {"tp_size": 16},
                "pd": {"mode": "disagg"},
                "pd-replicas": {"mode": "disagg", "prefill_num_workers": 2, "decode_num_workers": 3},
                "pd-tp16": {"mode": "disagg", "prefill_tp_size": 16, "decode_tp_size": 16},
            }
            if sim == "blis" and backend == "tensorrt-llm":
                shapes = {"tp1": {}}
            for name, shape in shapes.items():
                body = {**base, **shape}
                if sim == "blis" and body.get("mode") == "disagg":
                    body["fabric"] = "roce-200g"
                cases.append((f"{sim}-{backend}-{name}", "/predict?include=config,engine,debug", body))
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
        list(executor.map(probe, cases))
