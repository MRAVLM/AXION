"""AXION .NET host protocol smoke test.

Spawns the published AxionHost (self-contained) and verifies the real NDJSON
stdio protocol: handshake, workspace inspection, git diff reads, structured errors,
tool/doctor diagnostics, config validation and graceful shutdown.

Usage: python tests/host_smoke.py [path-to-AxionHost]
"""

from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import queue
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_HOST = ROOT / "engine-dist" / (
    "win-x64/AxionHost.exe" if sys.platform.startswith("win")
    else "osx-arm64/AxionHost" if sys.platform == "darwin"
    else "linux-x64/AxionHost"
)


class HostClient:
    def __init__(self, exe: Path) -> None:
        exe = exe.resolve()
        self.proc = subprocess.Popen(
            [str(exe)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            bufsize=1,
            cwd=str(exe.parent),
        )
        self.queue: "queue.Queue[dict]" = queue.Queue()
        self.stderr_lines: list[str] = []
        self.counter = 0
        threading.Thread(target=self._read_stdout, daemon=True).start()
        threading.Thread(target=self._read_stderr, daemon=True).start()

    def _read_stdout(self) -> None:
        assert self.proc.stdout is not None
        for line in self.proc.stdout:
            line = line.strip()
            if not line:
                continue
            try:
                self.queue.put(json.loads(line))
            except json.JSONDecodeError:
                self.queue.put({"__unparsed__": line})

    def _read_stderr(self) -> None:
        assert self.proc.stderr is not None
        for line in self.proc.stderr:
            self.stderr_lines.append(line.rstrip())

    def notify(self, method: str, params: dict | None = None) -> None:
        payload = {"method": method}
        if params is not None:
            payload["params"] = params
        assert self.proc.stdin is not None
        self.proc.stdin.write(json.dumps(payload) + "\n")
        self.proc.stdin.flush()

    def request(self, method: str, params: dict | None = None, timeout: float = 45.0) -> tuple[dict, list[dict]]:
        self.counter += 1
        request_id = f"req-{self.counter}"
        assert self.proc.stdin is not None
        self.proc.stdin.write(json.dumps({"id": request_id, "method": method, "params": params or {}}) + "\n")
        self.proc.stdin.flush()
        events: list[dict] = []
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            try:
                message = self.queue.get(timeout=max(0.05, deadline - time.monotonic()))
            except queue.Empty:
                break
            if message.get("id") == request_id:
                return message, events
            if "__unparsed__" in message:
                raise AssertionError(f"Non-JSON line on stdout protocol: {message['__unparsed__'][:200]}")
            if message.get("method") == "event":
                events.append(message)
                continue
            if "id" in message and str(message.get("method", "")).startswith("ui."):
                # Never let a UI callback hang the test: answer with the safe default.
                answer = False if message["method"] == "ui.confirm" else ("" if message["method"] == "ui.ask" else {"selectedId": None, "cancelled": True})
                assert self.proc.stdin is not None
                self.proc.stdin.write(json.dumps({"id": message["id"], "result": answer}) + "\n")
                self.proc.stdin.flush()
                events.append(message)
                continue
        raise AssertionError(f"Timed out waiting for response to {method}")

    def close(self) -> None:
        try:
            if self.proc.stdin:
                self.proc.stdin.close()
        except OSError:
            pass
        try:
            self.proc.wait(timeout=8)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait(timeout=5)


def expect(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)
    print(f"  PASS  {message}")


def make_workspace() -> Path:
    path = Path(tempfile.mkdtemp(prefix="axion-host-smoke-"))
    env = {**os.environ, "GIT_AUTHOR_NAME": "AXION Test", "GIT_AUTHOR_EMAIL": "test@axion.local", "GIT_COMMITTER_NAME": "AXION Test", "GIT_COMMITTER_EMAIL": "test@axion.local"}
    subprocess.run(["git", "init", "-q", "-b", "main"], cwd=path, check=True, env=env)
    (path / "README.md").write_text("# Smoke workspace\n", encoding="utf-8")
    subprocess.run(["git", "add", "README.md"], cwd=path, check=True, env=env)
    subprocess.run(["git", "commit", "-q", "-m", "initial"], cwd=path, check=True, env=env)
    (path / "README.md").write_text("# Smoke workspace\n\nChanged by test.\n", encoding="utf-8")
    (path / "new-file.ts").write_text("export const answer = 42;\n", encoding="utf-8")
    return path


def main() -> int:
    exe = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_HOST
    if not exe.exists():
        print(f"FAIL: host binary not found: {exe}")
        return 1
    workspace = make_workspace()
    remote_state = Path(tempfile.mkdtemp(prefix="axion-remote-state-"))
    with socket.socket() as probe_socket:
        probe_socket.bind(("127.0.0.1", 0))
        remote_port = probe_socket.getsockname()[1]
    os.environ["AXION_REMOTE_PORT"] = str(remote_port)
    os.environ["AXION_REMOTE_STATE_DIR"] = str(remote_state)
    client = HostClient(exe)
    failures = 0
    try:
        print("AXION host protocol smoke test")
        ready = None
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            try:
                message = client.queue.get(timeout=1)
            except queue.Empty:
                continue
            if message.get("method") == "event" and message.get("params", {}).get("type") == "host.ready":
                ready = message["params"]["payload"]
                break
        expect(ready is not None, "host emits a host.ready event on startup")
        expect(ready is not None and ready["capabilities"]["realAgentLoop"] is True, "runtime reports the real KeylessAgent loop")
        expect(ready is not None and ready["capabilities"]["fakeChat"] is False, "fake chat engine is not present")
        expect(ready is not None and ready["capabilities"].get("remote") is True, "runtime reports the remote server capability")
        expect(ready is not None and ready["protocolVersion"] == "1", "protocol version is 1")

        response, _ = client.request("host.ping")
        result = response.get("result", {})
        expect(response.get("id") == "req-1" and "error" not in response, "request/response ids correlate")
        expect(result.get("name") == "AXION Runtime Host" and result.get("capabilities", {}).get("dryRun") is True, "host.ping returns runtime capabilities")

        response, _ = client.request("workspace.inspect", {"path": str(workspace)})
        info = response.get("result", {})
        expect("error" not in response, "workspace.inspect accepts a real folder")
        expect(info.get("name") == workspace.name, "workspace name is reported")
        expect(info.get("capabilities", {}).get("gitInstalled") is True and info.get("capabilities", {}).get("isRepository") is True, "git is detected in the workspace")
        expect(info.get("git", {}).get("currentBranch") in ("main", "master"), "current branch is reported")
        expect(isinstance(info.get("tools"), list) and len(info.get("tools")) > 0, "tool probe list is returned")
        expect(isinstance(info.get("config", {}).get("mode"), str), "keyless configuration defaults are returned")

        response, _ = client.request("git.status", {"path": str(workspace)})
        status = response.get("result", {})
        paths = {change["path"]: change for change in status.get("changes", [])}
        expect(status.get("isDirty") is True, "git.status reports a dirty working tree")
        expect("README.md" in paths and "new-file.ts" in paths, "git.status lists modified and untracked files")

        response, _ = client.request("git.file", {"path": str(workspace), "file": "new-file.ts"})
        diff = response.get("result", {})
        expect(diff.get("oldText") == "" and "answer = 42" in diff.get("newText", ""), "git.file returns the untracked file diff pair")
        expect(diff.get("status") == "added", "git.file classifies the new file as added")

        response, _ = client.request("git.file", {"path": str(workspace), "file": "../outside.txt"})
        expect("error" in response and response["error"]["code"] in ("AXION_INVALID_PATH", "AXION_PATH_FORBIDDEN", "AXION_PATH_OUTSIDE"), "path traversal is rejected with a structured error")

        response, _ = client.request("changes.undo_latest", {"path": str(workspace)})
        expect("error" in response and response["error"]["code"] == "AXION_CONFIRMATION_REQUIRED", "undo without confirmation is refused by the host")

        response, _ = client.request("config.set_approval_mode", {"path": str(workspace), "mode": "Always"})
        expect("error" in response and response["error"]["code"] == "AXION_INVALID_INPUT", "invalid approval mode is rejected")

        response, _ = client.request("config.set_approval_mode", {"path": str(workspace), "mode": "Ask"})
        expect("error" not in response and response.get("result", {}).get("mode") == "Ask", "valid approval mode is saved through Core")

        response, _ = client.request("diagnostics.system", {"path": str(workspace)})
        doctor = response.get("result", {})
        check_ids = {check["id"] for check in doctor.get("checks", [])}
        expect("error" not in response and "dotnet" in check_ids and "engine" in check_ids and "git" in check_ids, "doctor returns real system checks")
        expect(doctor.get("passed", 0) >= 5 and isinstance(doctor.get("host"), dict), "doctor reports passed checks and host probe")
        expect("workspace" in check_ids, "workspace permission/write probe ran")

        response, _ = client.request("remote.status", {"path": str(workspace)})
        remote = response.get("result", {})
        expect("error" not in response and remote.get("enabled") is True, "remote.status starts the authenticated LAN server")
        expect(isinstance(remote.get("token"), str) and len(remote["token"]) >= 32, "remote server exposes a persisted token")
        expect(isinstance(remote.get("lanUrls"), list), "remote status lists LAN addresses")
        remote_workspace = remote.get("workspace")
        try:
            same_workspace = isinstance(remote_workspace, str) and os.path.samefile(remote_workspace, workspace)
        except OSError:
            same_workspace = False
        expect(
            same_workspace,
            f"remote server tracks the active workspace (got {remote_workspace!r}, expected {str(workspace)!r})",
        )
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{remote_port}/api/health", timeout=5) as health:
                health_body = json.loads(health.read().decode("utf-8"))
            expect(health_body.get("ok") is True, "remote server answers the public health check")
        except Exception as exc:
            expect(False, f"remote server answers the public health check ({exc})")
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{remote_port}/api/status", timeout=5)
            expect(False, "remote API rejects requests without a token")
        except urllib.error.HTTPError as exc:
            expect(exc.code == 401, "remote API rejects requests without a token")
        except Exception as exc:
            expect(False, f"remote API rejects requests without a token ({exc})")

        response, _ = client.request("no.such.method")
        expect("error" in response and response["error"]["code"] == "AXION_UNKNOWN_METHOD", "unknown method returns AXION_UNKNOWN_METHOD")

        response, _ = client.request("turn.run", {"path": str(workspace), "request": ""})
        expect("error" in response and response["error"]["code"] == "AXION_INVALID_INPUT", "empty turn request is rejected")

        response, _ = client.request("host.shutdown", {})
        expect("error" not in response and response.get("result", {}).get("ok") is True, "host.shutdown is acknowledged")
        try:
            client.proc.wait(timeout=10)
            expect(True, "host.shutdown ends the process cleanly")
        except subprocess.TimeoutExpired:
            expect(False, "host.shutdown ends the process cleanly")
        if client.stderr_lines:
            print(f"  note: {len(client.stderr_lines)} stderr line(s); first: {client.stderr_lines[0][:160]}")
    except AssertionError as exc:
        failures += 1
        print(f"  FAIL  {exc}")
    finally:
        client.close()
        shutil.rmtree(workspace, ignore_errors=True)
        shutil.rmtree(remote_state, ignore_errors=True)
        os.environ.pop("AXION_REMOTE_PORT", None)
        os.environ.pop("AXION_REMOTE_STATE_DIR", None)
    print("RESULT:", "PASS" if failures == 0 else "FAIL")
    return 0 if failures == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
