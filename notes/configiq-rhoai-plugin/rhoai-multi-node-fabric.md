# Multi-node fabric evidence

## First-release networking direction

**IB plus RoCE for wide-EP**, with the sysadmin/user explicitly specifying the participating NICs/NADs and resource requests. Each participating pod receives its full required NIC set; applications handle path selection. For multi-pod shapes, apply and verify the attachments on every participating pod rather than assuming wide-EP implies a single pod. Runtime/topology support and transport behavior require qualification. Automated RHAII affinity mapping below remains future/stretch; P/D is also a candidate when all GPUs and participating NICs required by the chosen layout can be allocated and exposed to the appropriate prefill/decode pods, with joint resource feasibility and P/D KV-transfer qualification separate from collective success and distinct per-role allocation.

**Optional, under review.** Check the reviewed layout: does **one replica** span nodes? Several single-node replicas on different nodes need no fabric lookup. Neither integration is required for installation, inventory or single-node sizing.

Offline AISim recommended one TP16 replica for Llama 3.1 405B on eight GPUs/node: at least two nodes, but no selected pair or fabric proof. The investigated BLIS path lacked equivalent evidence. This evidence alone does not constitute release qualification for multi-node inference, P/D or wide-EP deployment; those remain subject to the first-release direction and qualification above.

## Future/stretch: administrator-reviewed NIC–GPU mappings

**Not committed to RHOAI 3.7 and not a dependency for C1 or the current single-node aggregate milestone.**

- **Deliverable:** extend RHAII's existing topology discovery to generate per-node NIC–GPU affinity and physical-port → NAD/resource-pool mappings. Store detailed mappings in ConfigMaps in the ConfigIQ plugin namespace; use node labels for approved fabric membership and revision. Bind records to Node UIDs.
- **Ownership:** RHAII generates candidates; the sysadmin reviews and approves the exact revision. ConfigIQ consumes only approved, current mappings. Changed mappings require renewed approval.
- **Existing setup to describe and verify:** eight VFs per participating NIC, with each pod receiving one VF from every participating NIC. Applications select paths; exact scheduler-enforced GPU–NIC pairing is not required. Resource/NAD names remain site-specific.
- **Acceptance:** verify complete usable NIC exposure per participating container, per-NIC capacity including rollout demand, matching runtime-class evidence for prefill/decode where applicable, and rejection of stale, unapproved or mismatched mappings. Respect the existing resource writer (explicit requests or admission injection).
- **Out of scope:** VF/network provisioning redesign, automatic connectivity discovery, RoCE qualification, DRA implementation and automatic approval. Cross-node connectivity is administrator-attested; runtime support and release qualification remain separate.
- **Before implementation:** agree the authoritative admin mapping inputs, validation execution mechanism and refresh/revocation owner. Supporting this mapping does not itself approve multi-node or P/D deployment for a release.

## Evidence and limits

| Source | What to verify |
|---|---|
| [Topograph v1.3.0](https://github.com/NVIDIA/topograph/blob/v1.3.0/docs/reference/nic-topology.md) | Match [NodeNICTopology](https://github.com/NVIDIA/topograph/blob/v1.3.0/charts/topograph/crds/nodenictopologies.yaml) `spec.nodeRef.uid` to current Node UID. `status.nics` gives PCIe locality, best paths and tied GPUs. Check `status.sources.lldp` and `status.sources.pciTopology` freshness separately. Missing neighbors leave switch attachment unknown. |
| Local links | Port state/rate and structural locality do not prove throughput, GPUDirect readiness or reachability. Do not derive rack placement or scheduling decisions. |
| [RHAII merged report](https://github.com/opendatahub-io/rhaii-cluster-validation/blob/76d83b75f5e7c13c0a74e2979011cba9df4c0a13/pkg/report/report.go) | A private ConfigMap may hold directed edges keyed by source/destination Node UIDs and transport. Match each endpoint's NIC PCI address and GPU UUID or GPU PCI address, not names/ordinals. Record host vs GPU buffer, benchmark, average bandwidth, policy threshold, units, measurement time and allowed age. |
| Interpretation | `READY` can include old results. Require a fresh matching measurement for each direction; A→B says nothing about B→A. Missing, mismatched, incomplete or stale evidence leaves that path unvalidated. Separate assumptions from measurements. Recheck required edges against actual placement; no workload performance guarantee. |

### ACS/IOMMU

At `76d83b7`, no explicit check or rationale for omission was found. A fresh matching GPU-buffer [RDMA average-bandwidth test](https://github.com/opendatahub-io/rhaii-cluster-validation/blob/76d83b75f5e7c13c0a74e2979011cba9df4c0a13/pkg/checks/rdma/rdmabw_job.go) meeting the Gbps threshold satisfies the proposed path check. It does not establish ACS/IOMMU settings. Inspect them only to diagnose failures or regressions; neither is a required field or gate.

## Permissions and acceptance

- Admin opt-in only. Grant only the inventory controller `get/list/watch` on NodeNICTopology in the approved producer namespace. Review producer SCC separately: host LLDP socket, read-only host sysfs and UID 0 VPD init with capabilities dropped. The reader needs none of these.
- RHAII is separately administered outside the base chart and can operate without Topograph. Active probes require explicit approval; importing reports never starts probes. Keep raw IDs, MACs, switch/chassis/port data and pair reports private. Expose only [caller-authorized summaries](rhoai-control-api-design.md#inventory-authorization).
- Replay saved records without writes: fresh matches show locality and measured A→B only. Replace a same-name Node's UID, NIC or GPU, or expire the probe: no current pair match. Omit topology or deny access: preserve baseline and independently valid evidence. Verify independent replicas skip lookup.
