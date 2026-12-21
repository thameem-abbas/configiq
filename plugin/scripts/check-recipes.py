"""Check a trusted Playbooks catalog and IHA export without cluster access."""

import json
import sys
from pathlib import Path
from unittest.mock import Mock

from inference_hardware_adapter import load_yaml, match_snapshot
from inference_hardware_adapter.core import digest
from inference_hardware_adapter.inventory import InventoryError

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "chart" / "files"))
from recipes import DeploymentError, Recipes, customize, deployment_fields, version_group  # noqa: E402


def check_publications(catalog, snapshot, project):
    inventory = Mock()
    reader = Recipes(catalog, snapshot, inventory, project)
    offline = Recipes(catalog, snapshot)

    def publish(**fields):
        body = {**snapshot, **fields}
        body.pop("snapshotRevision")
        inventory.export_capabilities.return_value = {**body, "snapshotRevision": digest(body)}

    publish(classes=[], publicationRevision=digest([]))
    assert not reader.current().options()["classes"]
    assert offline.current().options()["classes"]
    publish()
    live = reader.current()
    inventory.export_capabilities.assert_called_with(include_labels=snapshot["labelKeys"])
    assert live.options()["classes"] == offline.options()["classes"]
    publish(capturedAt="2026-12-21T01:00:00+00:00")
    assert reader.current().revision == live.revision
    group = snapshot["classes"][0]
    publish(classes=[{**group, "decisionId": digest("reapproved")}])
    changed = reader.current()
    assert changed.revision != live.revision
    data = dict(revision=live.revision, nodeType=group["nodeType"], project=project, model="m", placement="")
    for path, extra in (("/match", {}), ("/review", {"entryId": "stale"})):
        try:
            changed.query(path, {**data, **extra})
        except InventoryError as exc:
            assert str(exc) == "snapshot_changed"
        else:
            raise AssertionError("Old selection accepted after reapproval")
    inventory.render.assert_not_called()
    inventory.export_capabilities.side_effect = InventoryError("forbidden")
    try:
        reader.current()
    except InventoryError as exc:
        assert str(exc) == "forbidden"
    else:
        raise AssertionError("Live failure fell back to bundled approvals")


def check(catalog, snapshot, project):
    manifest = {
        "metadata": {"name": "original", "namespace": project, "annotations": {"network": "approved"}},
        "spec": {"model": {"uri": "pvc://old/path"}, "template": {"nodeSelector": {"pool": "approved"}}},
    }
    fields = dict(deployment_fields(manifest), name="custom", uri="pvc://new/model", displayName="Custom")
    for invalid in (dict(fields, namespace="other"), dict(fields, template={}), dict(fields, uri="invalid")):
        try:
            customize(manifest, invalid)
        except DeploymentError:
            pass
        else:
            raise AssertionError("Invalid overrides accepted")
    assert set(customize(manifest, fields)) == {"uri", "name", "displayName"}
    assert manifest["metadata"]["annotations"]["network"] == "approved"
    assert manifest["spec"]["template"]["nodeSelector"] == {"pool": "approved"}
    assert deployment_fields(manifest) == fields
    expected = match_snapshot(catalog, snapshot, project=project)
    inventory = Mock()
    inventory.render.return_value = {"compatibility": {"reasons": [{"message": "Live binding changed"}]}}
    offline = Recipes(catalog, snapshot)
    live = Recipes(catalog, snapshot, inventory, project)
    assert expected["classes"], "Export has no approved classes"
    check_publications(catalog, snapshot, project)
    assert version_group(["model", "recipe", "rhoai", "3.10"], "3.9.1") == "newer"
    assert version_group(["model", "recipe", "rhoai", "3.6"], "3.6.1") == "exact"
    assert version_group(["model", "recipe", "vllm", "3.6"], "3.6.1") is None
    all_versions = ("older", "newer")
    for choices in ((), ("older",), ("newer",), all_versions):
        visible = offline.visible(choices)
        assert all(e["identity"][2] == "rhoai" for e in visible.values())
        assert set(offline.options(choices)["models"]) == {e["identity"][0] for e in visible.values()}
        assert all(offline.groups[key] in ("exact", *choices) for key in visible)
    count = 0
    for group in expected["classes"]:
        for model in {e["identity"][0] for e in catalog["entries"]}:
            data = dict(model=model, project=project, placement="", nodeType=group["nodeType"])
            rows = offline.query("/match", dict(data, revision=offline.revision), all_versions)
            assert not any(row["deployable"] for row in rows)
            assert {r["entryId"]: r["decision"] for r in rows} == {
                m["entryId"]: m["decision"] for m in group["entries"]
                if m["identity"][0] == model and m["identity"][2] == "rhoai" and m["platformStatus"] != "unknown"
            }
            data["revision"] = live.revision
            results = live.query("/match", data, all_versions)
            for row in results:
                count += 1
                request = dict(data, entryId=row["entryId"])
                inventory.reset_mock()
                if row["deployable"]:
                    assert row["suggested"] and row["platform"] == "rhoai 3.6"
                    assert live.query("/review", request) == {"blocked": ["Live binding changed"]}
                    assert inventory.render.call_args.kwargs["expected_revision"] == group["decisionId"]
                else:
                    try:
                        live.query("/review", request)
                    except InventoryError as exc:
                        assert str(exc) == "not_deployable"
                    else:
                        raise AssertionError("Unexpected render")
                    inventory.render.assert_not_called()
    assert count == len(expected["classes"]) * len(offline.visible(all_versions))
    print(f"Verified {count} class/recipe results and review gates without cluster access.")


if __name__ == "__main__":
    catalog_file, snapshot_file, project = sys.argv[1:]
    check(json.loads(Path(catalog_file).read_bytes()), load_yaml(Path(snapshot_file).read_bytes()), project)
