"""Dashboard proxy only. Every Kubernetes operation uses the requesting user."""

import json
import os
import ssl
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import yaml
from pydantic import ValidationError

from inference_hardware_adapter import Kubernetes, SharedInventory, load_yaml
from inference_hardware_adapter.inventory import InventoryError
from inference_hardware_adapter.shared import STAGE, Stage

API = "https://kubernetes.default.svc"
CA = "/ca/ca.crt"


def require_admin(authorization):
    if not authorization.startswith("Bearer ") or len(authorization.split()) != 2:
        raise PermissionError
    request = Request(
        API + "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews",
        headers={"Authorization": authorization, "Content-Type": "application/json"},
        data=json.dumps(
            {
                "apiVersion": "authorization.k8s.io/v1",
                "kind": "SelfSubjectAccessReview",
                "spec": {"resourceAttributes": {"verb": "*", "group": "*", "resource": "*"}},
            }
        ).encode(),
    )
    try:
        with urlopen(request, context=ssl.create_default_context(cafile=CA), timeout=10) as reply:
            status = json.load(reply)["status"]
    except HTTPError as exc:
        if exc.code in (401, 403):
            raise PermissionError from exc
        raise
    if status.get("allowed") is not True or status.get("evaluationError"):
        raise PermissionError


def execute(authorization, action, body):
    require_admin(authorization)
    if action == "access":
        return {"allowed": True}
    # A private tmpfs directory per request, including concurrent users. Never
    # put the token in argv, environment, browser responses or a shared cache.
    with tempfile.TemporaryDirectory() as directory:
        config = Path(directory) / "config"
        config.write_text(
            json.dumps(
                {
                    "apiVersion": "v1",
                    "kind": "Config",
                    "clusters": [{"name": "local", "cluster": {"server": API, "certificate-authority": CA}}],
                    "contexts": [{"name": "local", "context": {"cluster": "local", "user": "caller"}}],
                    "current-context": "local",
                    "users": [{"name": "caller", "user": {"token": authorization.split()[1]}}],
                }
            )
        )
        service = SharedInventory(Kubernetes(config), os.environ["INVENTORY_NAMESPACE"])
        return operate(service, action, body)


def display(binding):
    return yaml.safe_dump(binding, sort_keys=False) if binding else "—"


def operate(service, action, body):
    obj, raw = service.maps.read(STAGE)
    version = obj["metadata"]["resourceVersion"]
    if action in ("stage", "apply") and body.get("version") != version:
        raise InventoryError("draft_changed")
    if action == "apply":
        return service.apply(body["revision"], approve_dra_migration=body.get("confirmDra") is True)
    if action == "stage":
        draft = Stage.model_validate({**raw, "bindings": body["bindings"]}).model_dump(exclude_none=True)
        text = display(draft)
        if load_yaml(text.encode()) != draft:
            raise InventoryError("draft_roundtrip_failed")
        obj["data"][STAGE[1]] = text
        version = service.maps.replace(obj)["metadata"]["resourceVersion"]
    elif action != "review":
        raise ValueError
    review = service.review()
    if service.maps.read(STAGE)[0]["metadata"]["resourceVersion"] != version:
        raise InventoryError("draft_changed")
    for change in review["changes"]:
        previous = change["previous"] or {}
        change["before"] = display(previous.get("binding"))
        change["after"] = display(change["proposed"])
    for candidate in review["classes"]:
        candidate["evidence"] = display(
            {key: candidate[key] for key in ("selector", "hardware", "allocations", "infrastructure")}
        )
    return dict(review, version=version)


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, data):
        payload = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self):
        prefix = "/configiq-hardware-api/"
        if not self.path.startswith(prefix) or self.path[len(prefix) :] not in ("access", "review", "stage", "apply"):
            return self.reply(404, {})
        if self.headers.get_content_type() != "application/json" or self.headers.get("X-ConfigIQ") != "hardware":
            return self.reply(400, {})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 1024 * 1024:
                return self.reply(413, {})
            body = json.loads(self.rfile.read(size))
            if not isinstance(body, dict):
                raise ValueError
            result = execute(self.headers.get("Authorization", ""), self.path[len(prefix) :], body)
        except PermissionError:
            return self.reply(403, {"message": "Cluster administrator permissions required."})
        except ValidationError as exc:
            issue = exc.errors(include_input=False)[0]
            field = ".".join(map(str, issue["loc"]))
            return self.reply(422, {"message": f"{field}: {issue['msg']}"})
        except InventoryError as exc:
            return self.reply(409, {"message": str(exc)})
        except (KeyError, ValueError, TypeError):
            return self.reply(400, {"message": "Invalid request or inventory document."})
        except Exception:
            return self.reply(503, {"message": "Inventory unavailable. Reload before retrying."})
        self.reply(200, result)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", 8443), Handler)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain("/tls/tls.crt", "/tls/tls.key")
    server.socket = context.wrap_socket(server.socket, server_side=True)
    server.serve_forever()
