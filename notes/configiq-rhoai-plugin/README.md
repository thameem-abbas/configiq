# ConfigIQ RHOAI plugin

**14 December 2026 · Research, not release qualification.** Keep the regular ConfigIQ iframe and hosted sizing. Explain hardware fit, review and deploy aggregate serving (including router settings) as the caller, then manage it in native RHOAI. No YAML download/apply required.

## Done and changes needed

| Track | Evidence | Still needed |
|---|---|---|
| A1 · identity | Accepted offline: 65 tests | Authenticate the dashboard connection; prove restricted-user audit, denial and revocation before writes. |
| A2 · sizing | Research only: 31 tests + 12 observations on unsupported Node.js 22 | Fix router refusal, requested vs evaluated replica provenance and runtime mismatch. Retest on supported Node.js; verify hosted L4 catalog support. |
| A3 · recovery | Accepted offline: 42 tests | Choose production storage/retention; verify concurrent submit and lost-response recovery across replicas. |
| C1 · inventory | Accepted offline: 4 contract tests with subcases + 17 original tests; independently verified | Integrate standard caller Node/profile permissions; verify live RBAC and catalog bindings. Hosted L4 support remains unverified. |
| D1 / ISO · installation | D1 accepted locally: 45 tests; ISO static: 65 | Verify built bundles together in a browser, two origins, upgrade and rollback. |

## Review and approvals

1. Review [team design and work breakdown](rhoai-team-design.md), then [Jira ticket drafts](jira-backlog.md). Thameem owns RHAISTRAT-4357 and RHAIRFE-3993. Jira reconciliation and child-epic creation are blocked until Thameem confirms completion of the full documentation review; none created yet.
2. Agree on target versions, owners, caller transport and storage. Review the [cluster API](rhoai-control-api-design.md) and [runtime configuration](rhoai-plugin-runtime-configuration.md) before enabling deployment.
3. **Approval pending:** one serial `configiqTest` slot alongside `configiq` and shared infrastructure/RBAC changes. GPU test workloads and normal cleanup are authorized: queue competing tests and report insufficient resources for a single test.
4. Plan [U1](rhoai-deployed-servings-ux.md#team-hands-on-checkpoint-u1): three or more participants, fixtures and one restricted-user TP1 live run. Two nodes with one L4 each cannot run single-node TP2.

This research made no cluster changes, ran no GPU tests and produced no commits.

## References

| Topic | Reference |
|---|---|
| Design history | [Session summaries](rhoai-session-summary.md) |
| Dashboard experience | [Deployed servings and viewport requirements](rhoai-deployed-servings-ux.md) |
| Optional evidence | [Multi-node fabric: Topograph and RHAII](rhoai-multi-node-fabric.md) |
| Historical prototype | [Overview](rhoai-design-overview.md) · [API contracts](rhoai-api-contracts.md) · [integration guide at the prototype commit](https://github.com/thameem-abbas/configiq/blob/ef24279286c9727eb1d2c6cdd8627b8ae3ed3da5/docs/rhoai-integration.md) |
| Prototype repositories | [ConfigIQ fork PR](https://github.com/thameem-abbas/configiq/pull/1) · [dashboard plugin fork PR](https://github.com/thameem-abbas/hello-world/pull/1) |
