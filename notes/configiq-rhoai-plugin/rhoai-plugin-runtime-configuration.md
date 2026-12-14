# Runtime configuration · D1

Use one plugin digest on Janus and `thameem-l4-lab`. The prototype patched a webpack chunk; the [local experiment](README.md) still needs live qualification.

| Decision | Requirement |
|---|---|
| Installer | Render public ConfigMap settings as data-only JSON relative to plugin assets through the dashboard proxy. Keep registry credentials and OAuth cookie keys in Secrets; exclude receipts and user choices. |
| Startup | Validate the exact HTTPS origin before iframe or bridge setup. Missing/invalid: actionable error, no hosted fallback. The web app also validates the dashboard origin. |
| Qualification | Test two origins with the same digest. Each dashboard loads its own instance, rejects the other's messages and reports invalid config. Document refresh timing; test upgrade and rollback. |
| Isolation | Pending approval, lease one `configiqTest` slot at `/configiq-test/*` serially. Use distinct compiled remote, chunk globals, assets, area and navigation IDs. A registration rename alone fails. |
| Verification | Inspect built chunks, load both remotes in a fresh browser, preserve `configiq` and roll back only owned changes. A distinct test shell cannot certify the production digest. |
