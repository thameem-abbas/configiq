# ConfigIQ deployments in the RHOAI dashboard

**Deployed with ConfigIQ** helps users find servings in the active project. Native RHOAI owns details, editing and deletion.

| Behavior | Acceptance |
|---|---|
| Origin | Before dry-run, label the `LLMInferenceService` `configiq.io/created-by=rhoai-plugin` and annotate `configiq.io/run-id` with the opaque sizing run ID. Verify editable metadata against [receipt and UID](rhoai-control-api-design.md#contract-for-review). Never infer from names or relabel existing resources. |
| List | As caller, use the exact origin selector server-side in the active namespace. Refresh with `list`; no `watch` required. Show name, creation time and KServe readiness including unknown. Only a successful empty list invites first creation. |
| Navigation | Serving name and post-create **View deployment** open the same native details in one click. Use each release's navigation helper if available. Users with create/get but no list retain the direct link; explain list denial. |
| Isolation | In A, create through ConfigIQ and directly in RHOAI. Native shows both; after reload ConfigIQ shows only its own. Switch to B: neither A serving appears. Delete in native RHOAI and verify disappearance on refresh. |

## Desktop-first viewport release gate

Run Playwright in the dashboard shell using deterministic fixtures and CSS pixels. Desktop flow: size → project review → confirm → result → open from list. Assert interactions and layout; capture failures. Screenshots alone cannot pass.

| Viewport | Checks |
|---|---|
| 1280×720, 1440×900, 1920×1080 | Full flow at each. At smallest, expand navigation and use long names/warnings. Keyboard and normal scrolling must reach project, warning and primary action without obscured focus. Only tables/YAML may scroll horizontally. |
| 3840×2160 DPR 1 and 2560×1440 DPR 1.5 | Full flow at 4K 100% and 150%. Capture results, review and list at device resolution. Check CSS control/text sizes, line length, chart sharpness, icons, labels and legends. |
| 390×844 | Smoke only: readable page/list, working link and dismissible dialog. |

## Team hands-on checkpoint U1

**Planned; no invitation, deployment or reservation yet.** Test independent use without coaching or YAML download/apply. Full viewport automation remains a [D2 gate](jira-backlog.md).

### Entry gate and shared build

- Require identity/recovery proof, B1/B2 caller review/create and durable receipt, minimal B3 list/link and C3 explanations. Manual selection suffices before C2.
- After approval, lease one [D1 test slot](rhoai-plugin-runtime-configuration.md) on `thameem-l4-lab`. Pin build and config; protect baseline. Only then share dashboard URL, commit/digest, individual restricted access instructions, script, model/image, startup window, exclusions and feedback template.
- Use H1-verified hosted sizing or label recorded sizing and keep H1 open. Separate fixture mode visibly; disable mutations. Never present simulated readiness or capacity as live.

### Participants and tasks

Invite ≥3 participants across a deployer unfamiliar with the implementation, Dashboard/UX and ConfigIQ or serving engineering. Integration owner observes 30–45 minutes each plus separate live startup time. Record interventions as assisted. One participant uses keyboard only at 1280×720 with navigation expanded.

| Task | Demonstrate independently |
|---|---|
| Size and explain | Choose model/workload/hardware. Explain latency, throughput, assumptions, fit, unknowns and a rejected alternative. Change fixture counts/readiness: only availability/layout updates. Distinguish requirements from free capacity. |
| Review | Identify project, resources, aggregate/router policy and warnings. Explain what confirmation creates; YAML optional. |
| Follow and return | Distinguish submitted, Created, Ready and unknown. Reload, find and open the exact serving, then switch projects. Live participant observes Ready, deletes natively and verifies removal. |
| Recover | Explain next steps for denied vs empty, unavailable/stale inventory, unsupported layout, expired review and ambiguous submission. Never encourage blind resubmission. |

### GPU and cluster coordination

One approved restricted-user run: reserve one GPU for a prequalified TP1 replica, startup, inference smoke and cleanup. Others use fixtures/read-only views. Two nodes × one L4 cannot test single-node TP2. TP1×2 routing needs separate two-GPU qualification.

Obtain approval for installation, users/RBAC and workloads. Verify free capacity; record reservation and cleanup in `~/workspace/worktrees/github.com/thameem-abbas/configiq/notes/gpu-test-queue.md`.

### Feedback and exit gate

Record build, role, task, live/fixture, completed/assisted/blocked, time, expected vs observed, redacted evidence, severity, owner and retest. Exclude credentials and unrelated project data.

1. ≥3 independently size, explain uncertainty, review, find and open after any retests. One live journey reaches Ready, opens the correct resource and verifies cleanup.
2. Fix and retest every blocker: misleading state, wrong resource, disclosure, unsafe retry or blocked primary flow. Assign remaining wording/discovery findings an owner and milestone.
3. Publish build, live/fixture coverage, limitations and next priorities.
