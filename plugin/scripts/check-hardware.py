"""Run with the same IHA revision as the hardware admin image."""

import json
import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import yaml
from pydantic import ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "chart" / "files"))
import hardware as api  # noqa: E402


class HardwareTest(unittest.TestCase):
    def setUp(self):
        self.service = Mock()
        self.obj = {"metadata": {"resourceVersion": "8"}, "data": {"other": "unchanged"}}
        self.raw = {
            "apiVersion": "hardware.inference.openshift.io/v1alpha1",
            "kind": "HardwareBinding",
            "bindings": [],
        }
        self.service.maps.read.return_value = self.obj, self.raw
        self.service.review.return_value = {"classes": [], "changes": [], "revision": "pin"}

    @patch.object(api.ssl, "create_default_context")
    @patch.object(api, "urlopen")
    @patch.object(api, "SharedInventory")
    def test_authorization_precedes_every_operation(self, inventory, request, context):
        reply = request.return_value.__enter__.return_value
        for action in ("access", "stage", "review", "apply"):
            with self.assertRaises(PermissionError):
                api.execute("", action, {})
            reply.read.return_value = b'{"status":{"allowed":false}}'
            with self.assertRaises(PermissionError):
                api.execute("Bearer test", action, {})
        inventory.assert_not_called()
        self.assertEqual(request.call_count, 4)
        attrs = json.loads(request.call_args.args[0].data)["spec"]["resourceAttributes"]
        self.assertEqual(attrs, {"verb": "*", "group": "*", "resource": "*"})
        reply.read.return_value = b'{"status":{"allowed":true}}'
        self.assertEqual(api.execute("Bearer test", "access", {}), {"allowed": True})

    def test_stale_or_invalid_draft_never_writes(self):
        for action in ("stage", "apply"):
            with self.assertRaisesRegex(api.InventoryError, "draft_changed"):
                api.operate(self.service, action, {"version": "7"})
        with self.assertRaises(ValidationError):
            api.operate(self.service, "stage", {"version": "8", "bindings": [{}]})
        self.service.maps.replace.assert_not_called()
        self.service.apply.assert_not_called()

    def test_stage_only_and_check_for_concurrent_edits(self):
        binding = {"name": "pool", "classId": "sha256:" + "a" * 64, "formFactor": "SXM"}
        self.service.maps.replace.return_value = {"metadata": {"resourceVersion": "9"}}
        with self.assertRaisesRegex(api.InventoryError, "draft_changed"):
            api.operate(self.service, "stage", {"version": "8", "bindings": [binding]})
        data = self.service.maps.replace.call_args.args[0]["data"]
        self.assertEqual(yaml.safe_load(data["bindings.yaml"])["bindings"], [binding])
        self.assertEqual(data["other"], "unchanged")
        self.service.apply.assert_not_called()

    def test_only_explicit_confirmation_reaches_adapter(self):
        for flag in ("true", 1, False, True):
            api.operate(self.service, "apply", {"revision": "reviewed", "version": "8", "confirmDra": flag})
            self.service.apply.assert_called_with("reviewed", approve_dra_migration=flag is True)


if __name__ == "__main__":
    unittest.main()
