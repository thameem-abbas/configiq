"""Run inside the pinned image with evidence mounted at /evidence (read-only).

Change replay documents directly to distinguish simulator capability from the
ConfigIQ API surface. These are short functional probes, not benchmarks.
"""
import copy
import json
import pathlib
import shlex
import subprocess
import tempfile

import yaml

EVIDENCE = pathlib.Path("/evidence")


def native(source, name, mutate):
    data = json.loads((EVIDENCE / f"{source}.json").read_text())
    invocation = data["body"]["debug"]["invocations"][0]
    with tempfile.TemporaryDirectory(prefix="matrix-") as directory:
        root = pathlib.Path(directory)
        for file in invocation["files"]:
            path = root / file["path"]
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(file["contents"])
        config = root / invocation["files"][0]["path"]
        docs = list(yaml.safe_load_all(config.read_text()))
        argv = shlex.split(invocation["command"])
        if argv[0] == "$BLIS_BINARY":
            argv[0] = "blis"
        mutate(docs, argv)
        config.write_text(yaml.safe_dump_all(docs, sort_keys=False))
        record = {"name": name, "source": source, "command": argv, "documents": docs}
        try:
            result = subprocess.run(argv, cwd=root, capture_output=True, text=True, timeout=90)
            record.update(returncode=result.returncode, stdout=result.stdout, stderr=result.stderr)
        except subprocess.TimeoutExpired:
            record["error"] = "timeout after 90 seconds"
        print(json.dumps(record), flush=True)


def ais_change(**changes):
    def mutate(docs, argv):
        docs[0]["engine"]["workers"]["aggregated"]["parallelism"].update(changes)
    return mutate


def heterogeneous(docs, argv):
    docs[0]["engine"]["workers"]["decode"]["hardware"] = "h200_sxm"


def blis_multinode(docs, argv):
    docs[0]["cluster"].update(nodes=2, fabric="roce-200g")
    docs[1]["pools"][0].update(nodes=2)
    docs[1]["pools"][0]["parallel"]["tp"] = 16


def blis_replicas(docs, argv):
    docs[0]["cluster"].update(nodes=2, fabric="roce-200g")
    docs[1]["pools"][0].update(nodes=2)
    argv.extend(["--num-instances", "9"])


def blis_pd_dp(docs, argv):
    docs[0]["model"] = "qwen3-30b-a3b"
    for pool in docs[1]["pools"]:
        pool["parallel"].update(dp=2, enable_expert_parallel=True)


def blis_cp(docs, argv):
    docs[1]["pools"][0]["parallel"].update(tp=2, dcp=2)


if __name__ == "__main__":
    native("aisim-vllm-tp2", "aisim-vllm-native-cp2", ais_change(prefill_context=2))
    native("aisim-vllm-tp2", "aisim-vllm-native-dcp2", ais_change(decode_context=2))
    native("aisim-vllm-tp1", "aisim-vllm-native-replicas3", ais_change(replicas=3))
    native("edge-aisim-heterogeneous-pd", "aisim-native-heterogeneous", heterogeneous)
    for backend in ("vllm", "sglang"):
        native(f"edge-blis-{backend}-tp1", f"blis-{backend}-native-agg-tp16", blis_multinode)
        native(f"edge-blis-{backend}-tp1", f"blis-{backend}-native-9replicas", blis_replicas)
        native(f"edge-blis-{backend}-tp1", f"blis-{backend}-native-dcp2", blis_cp)
    native("edge-blis-vllm-pd", "blis-vllm-native-pd-dp2", blis_pd_dp)
