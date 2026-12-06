"""Audit and grade this frozen three-arm synthetic diagnostic, without model calls."""
import collections
import hashlib
import json
import math
from pathlib import Path
import random
import statistics
import sys

root = Path(sys.argv[1])
def load(name):
    return json.loads((root / name).read_text())
digests = {name: hashlib.sha256((root / name).read_bytes()).hexdigest()
           for name in ("manifest.json", "cases.json", "pilot.mjs", "cells.jsonl")}

manifest = load("manifest.json")
cases = {c["id"]: c for c in load("cases.json")}
arms = manifest["arms"]
labels = ["entailed", "contradicted", "not_mentioned"]
assert len(cases) == manifest["cases"] == 15
assert collections.Counter(c["gold"] for c in cases.values()) == dict.fromkeys(labels, 5)
assert digests["cases.json"] == manifest["cases_sha256"]
assert digests["pilot.mjs"] == manifest["runner_sha256"]
rows = [json.loads(line) for line in (root / "cells.jsonl").read_text().splitlines()]
expected_order = [(key, arms[(i+j) % len(arms)]) for i, key in enumerate(cases) for j in range(len(arms))]
assert [(r["id"], r["arm"]) for r in rows] == expected_order
assert len(rows) == manifest["quality_requests"] == 45
correct = {}
metrics = {}
for arm in arms:
    rr = [r for r in rows if r["arm"] == arm]
    confusion = {g: dict.fromkeys(labels + ["failure"], 0) for g in labels}
    tokens, durations, nll, brier, top, wrong_top = [], [], [], [], [], []
    dispatched = complete = errors = 0
    for r in rr:
        case = cases[r["id"]]
        gold = case["gold"]
        expected = {key: case[key] for key in ("text", "hypothesis")}
        assert len(r["calls"]) <= 1
        correct[r["id"], arm] = 0
        dispatched += len(r["calls"])
        if r["status"] != "completed":
            errors += 1
            confusion[gold]["failure"] += 1
            # A dispatched failure is charged as an attempt with unknown usage.
            continue
        assert len(r["calls"]) == 1
        call = r["calls"][0]
        assert call["status"] == "completed"
        assert call["options"] == [json.dumps(label) for label in labels]
        msg = call["messages"]
        if arm == "flat":
            assert json.loads(msg[1]["content"]) == expected
        elif arm == "typed-current":
            assert all(json.dumps(v, ensure_ascii=False) in msg[3]["content"] for v in expected.values())
        else:
            assert json.loads(msg[1]["content"].split("\nArguments (data):\n", 1)[1]) == expected
            original = call["original_messages"]
            assert all(json.dumps(v, ensure_ascii=False) in original[3]["content"] for v in expected.values())
            assert msg[0] == original[0] and msg[-1] == original[-1]
        assert all("<<cut off:" not in (m.get("content") or "") for m in msg)
        score = call["scores"]
        assert score["work"] == {"requests": 1, "completion_tokens": 0}
        assert len(score["log_probs"]) == len(labels) and all(math.isfinite(x) for x in score["log_probs"])
        pr = dict(zip(labels, map(math.exp, score["log_probs"])))
        assert abs(sum(pr.values())-1) < 1e-5
        pred = r["value"]
        assert pred == max(pr, key=pr.get)
        if arm != "flat":
            assert r["result"]["scored"] is True and r["result"]["value"] == pred
        confusion[gold][pred] += 1
        correct[r["id"], arm] = int(gold == pred)
        complete += 1
        tokens.append(score["prompt_tokens"])
        durations.append(call["ms"])
        top.append(pr[pred])
        nll.append(-score["log_probs"][labels.index(gold)])
        brier.append(sum((pr[l]-int(l == gold))**2 for l in labels))
        if pred != gold:
            wrong_top.append({"id": r["id"], "gold": gold, "predicted": pred, "selected_probability": pr[pred]})
    metrics[arm] = dict(selected=len(rr), valid=complete, correct=sum(correct[i,arm] for i in cases),
                        errors=errors, confusion=confusion, dispatched=dispatched,
                        completed_score_requests=complete, unknown_usage_attempts=dispatched-complete,
                        known_prompt_tokens=sum(tokens), known_generated_tokens=0,
                        median_score_ms=statistics.median(durations) if durations else None,
                        mean_selected_probability=statistics.mean(top) if top else None,
                        mean_nll=statistics.mean(nll) if nll else None,
                        mean_multiclass_brier=statistics.mean(brier) if brier else None,
                        incorrect=wrong_top, incorrect_at_or_above_0_9=sum(r["selected_probability"] >= .9 for r in wrong_top))
paired = {}
for a, b in [("typed-current","flat"), ("typed-compact-prototype","typed-current"), ("typed-compact-prototype","flat")]:
    pairs = [(correct[i,a],correct[i,b]) for i in cases]
    a_only = pairs.count((1,0))
    b_only = pairs.count((0,1))
    n = a_only+b_only
    p = min(1.,2*sum(math.comb(n,k) for k in range(min(a_only,b_only)+1))/2**n) if n else 1.
    diffs = [x-y for x,y in pairs]
    rng = random.Random(20261206)
    boot = sorted(statistics.mean(rng.choices(diffs,k=len(diffs))) for _ in range(2000))
    paired[f"{a} vs {b}"] = dict(a_only=a_only,b_only=b_only,both=pairs.count((1,1)),neither=pairs.count((0,0)),
                                  difference=statistics.mean(diffs),mcnemar_exact_two_sided=p,paired_bootstrap_95=[boot[49],boot[1949]])
summary = dict(schema="natlang.systemone-compact-development-summary/1",manifest_sha256=digests["manifest.json"],
               cells_sha256=digests["cells.jsonl"], selected_cells=len(rows), metrics=metrics,paired=paired)
print(json.dumps(summary,indent=2))
