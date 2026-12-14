"""Two-endpoint live acceptance test. Start a fresh reader with the same release/state prefix."""
import argparse
import json
import os
import urllib.request
from urllib.parse import urlsplit


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError("redirect refused")


def call(base, path, payload=None):
    parsed = urlsplit(base)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("use an HTTPS endpoint without embedded credentials or query parameters")
    headers = {"Content-Type": "application/json", "X-Natlang-Token": os.environ["NATLANG_SERVICE_TOKEN"],
               "x-natlang-owner": "runpod-smoke"}
    if os.environ.get("RUNPOD_INFERENCE_KEY"):
        headers["Authorization"] = "Bearer " + os.environ["RUNPOD_INFERENCE_KEY"]
    request = urllib.request.Request(base.rstrip("/").removesuffix("/v1") + path,
            data=json.dumps(payload).encode() if payload is not None else None, headers=headers)
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=310) as response:
        return json.load(response)

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--writer", required=True)
    p.add_argument("--reader", required=True)
    p.add_argument("--model", default="native-lfm3")
    p.add_argument("--state-id", help="reuse previously written ID after terminating writer")
    a = p.parse_args()
    if not a.state_id:
        info = call(a.writer, "/v1/neuralese/info")
        assert info["native_state"]["enabled"]
        placeholder = call(a.writer, "/v1/neuralese/native-states/write-text", {"text": "placeholder"})
        # Ordinary text writes can intentionally read inline under current policy.
        # Contextual body initialization creates a spliceable state.
        written = call(a.writer, "/v1/neuralese/native-states/init-body", {
            "messages": [{"role": "system", "content": [{"type": "native_state", "id": placeholder["id"]}]},
                         {"role": "user", "content": "Which team handles an invoice?"}],
            "placeholder": placeholder["id"], "text": "The example ticket belongs to billing."})
        ident = written["id"]
        print("written", ident, flush=True)
    else:
        ident = a.state_id
    info = call(a.reader, "/v1/neuralese/info")
    assert info["native_state"]["enabled"]
    response = call(a.reader, "/v1/chat/completions", {
        "model": a.model,
        "messages": [{"role": "user", "content": [{"type": "text", "text": "Which department should receive this ticket? "},
                       {"type": "native_state", "id": ident}]}],
        "max_tokens": 64, "temperature": 0})
    receipts = response["native_state"]["imports"]
    if not any(r["id"] == ident and r["mode"] == "exact-native-state" and r.get("observed_native_state_id", ident) == ident for r in receipts):
        raise SystemExit("FAIL: reader did not import the exact native state")
    print("PASS: exact native-state import", ident)

if __name__ == "__main__":
    main()
