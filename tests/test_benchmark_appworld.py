"""API bridge fixtures. The live official AppWorld grader is tested separately."""
import io
import json
from types import SimpleNamespace

import pytest

from scripts import benchmark_appworld as bridge


class World:
    task_id = "fixture_1"
    task = SimpleNamespace(instruction="Do the task.", allowed_apps=["api_docs", "supervisor", "admin"])

    def __init__(self):
        self.calls = []
        self.saved = False
        self.routes = {
            ("api_docs", "show_app_descriptions"): "/api_docs/app_descriptions",
            ("supervisor", "complete_task"): "/supervisor/complete_task",
            ("supervisor", "path"): "/supervisor/path/{name}",
        }
        self.apis = {
            "api_docs": {"show_app_descriptions": self.describe},
            "supervisor": {"complete_task": self.complete, "access_token_from": self.complete,
                           "path": self.complete},
            "admin": {"secret": self.complete},
            "_requester": {"call": self.complete},
        }

    def describe(self):
        self.calls.append("describe")
        return [{"name": "supervisor"}]

    def complete(self, **args):
        self.calls.append(args)
        if args.get("answer") == "error":
            raise RuntimeError("private traceback")
        return {"message": "done"}

    def execute(self, code):
        assert code == f"print({bridge.SAVE_MARKER!r})"
        self.saved = True
        return bridge.SAVE_MARKER + "\n"


def call(app="supervisor", api="complete_task", **args):
    return {"op": "call", "app": app, "api": api, "arguments": args}


def test_complete_results_and_all_attempts_counted():
    world = World()
    messages = [call("api_docs", "show_app_descriptions"), call(answer="error"),
                call("admin", "secret"), call(track=False), call(answer=42), {"op": "finish"}]
    inp = io.BytesIO(b"".join(json.dumps(msg).encode() + b"\n" for msg in messages))
    out = io.StringIO()
    result = bridge.run_protocol(world, world.routes, inp, out, max_requests=5, max_line_bytes=1024)
    replies = [json.loads(line) for line in out.getvalue().splitlines()]
    assert replies[0]["apps"] == ["api_docs", "supervisor"]
    assert replies[1]["result"] == [{"name": "supervisor"}]
    assert "private traceback" not in out.getvalue()
    assert result == {"status": "saved", "attempts": 5, "dispatches": 3,
                      "rejected": 2, "api_errors": 1}
    assert world.calls == ["describe", {"answer": "error"}, {"answer": 42}]
    assert world.saved


@pytest.mark.parametrize("message", [
    {"op": "grade"}, {"op": "execute", "code": "print('x')"},
    call("_requester", "call"), call("supervisor", "access_token_from"),
    call(_system_datetime="2100"), call(client="http://outside"), call(show=True),
    call(raise_on_failure=False), call(self="other"),
])
def test_private_or_transport_access_rejected(message):
    world = World()
    result, dispatched = bridge.public_call(world, world.routes, message)
    assert not result["ok"] and not dispatched and not world.calls


@pytest.mark.parametrize(("data", "status"), [
    (b"", "interrupted"),
    (b'{"op":"finish"}', "invalid_frame"),
    (b"x" * 65 + b"\n", "invalid_frame"),
    (b"{}\n{}\n", "budget_exhausted"),
])
def test_fail_closed_without_saving(data, status):
    world = World()
    result = bridge.run_protocol(world, world.routes, io.BytesIO(data), io.StringIO(),
                                 max_requests=1, max_line_bytes=64)
    assert result["status"] == status and not world.saved


@pytest.mark.parametrize("raw", [b'{"op":"call","op":"finish"}', b'{"value":NaN}', b'{"value":1e309}'])
def test_non_json_or_duplicate_rejected(raw):
    with pytest.raises(ValueError):
        bridge.decode(raw)


def test_claim_is_exclusive_and_names_cannot_escape(tmp_path):
    result = bridge.begin_attempt(tmp_path, "new-run", "task_1", "serve", {"max_requests": 2})
    assert not result.exists()
    with pytest.raises(FileExistsError):
        bridge.begin_attempt(tmp_path, "new-run", "task_1", "serve", {})
    with pytest.raises(ValueError):
        bridge.paths(tmp_path, "../old-run", "task_1")


@pytest.mark.parametrize("value", ["", ".", "..", "../admin", "x/y", "x\\y",
                                   "%2f", "x?y", "x#y", "{name}", "x\n", True, []])
def test_route_substitution_rejects_escape(value):
    world = World()
    result, dispatched = bridge.public_call(world, world.routes, call(api="path", name=value))
    assert not result["ok"] and not dispatched and not world.calls


def test_route_substitution_preserves_encoded_single_segment_and_other_arguments():
    world = World()
    result, dispatched = bridge.public_call(
        world, world.routes, call(api="path", name="a +é@example.org", answer="x/y"))
    assert dispatched and result["ok"]
    assert world.calls == [{"name": "a%20%2B%C3%A9%40example.org", "answer": "x/y"}]
    assert bridge.path_arguments("/app/{id}", {"id": 7}) == {"id": "7"}


def test_only_structured_app_error_is_exposed():
    result = bridge.api_error(Exception('Response status code is 422:\n{"message":"bad ID"}'))
    assert result["status_code"] == 422 and result["detail"] == {"message": "bad ID"}
    assert "detail" not in bridge.api_error(Exception("Response status code is 500:\nprivate"))
    assert "detail" not in bridge.api_error(Exception("Response status code is 422:\nprivate"))


@pytest.mark.parametrize("split", ["train", "dev", "test_normal", "test_challenge"])
def test_explicit_official_split_is_enforced(split):
    bridge.validate_task_split("fixture_1", split, "serve", lambda value: ["fixture_1"] if value == split else [])
    with pytest.raises(ValueError, match="declared split"):
        bridge.validate_task_split("other_1", split, "grade", lambda _: ["fixture_1"])
    if split != "dev":
        with pytest.raises(ValueError, match="development-only"):
            bridge.validate_task_split("fixture_1", split, "reference", lambda _: ["fixture_1"])


def test_attempt_records_declared_split(tmp_path):
    bridge.begin_attempt(tmp_path, "confirmation", "task_1", "serve", {}, split="test_normal")
    claim, _, _ = bridge.paths(tmp_path, "confirmation", "task_1")
    assert json.loads(claim.read_text())["split"] == "test_normal"
