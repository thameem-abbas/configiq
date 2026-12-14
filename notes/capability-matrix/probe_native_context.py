"""Follow-up context-parallel probes satisfying native topology invariants."""
from probe_native import ais_change, native


def pcp(docs, argv):
    docs[1]["pools"][0]["parallel"].update(tp=2, pcp=2)


native("aisim-vllm-tp2", "aisim-vllm-native-cp2-width4",
       ais_change(prefill_context=2, moe_tensor=4))
native("aisim-vllm-tp16", "aisim-vllm-native-dcp2-tp16",
       ais_change(decode_context=2))
native("aisim-sglang-tp2", "aisim-sglang-native-cp2-width4",
       ais_change(prefill_context=2, moe_tensor=4))
native("aisim-sglang-tp1", "aisim-sglang-native-cp2-tp1",
       ais_change(prefill_context=2, moe_tensor=2))
for backend in ("vllm", "sglang"):
    native(f"edge-blis-{backend}-tp1", f"blis-{backend}-native-pcp2", pcp)
