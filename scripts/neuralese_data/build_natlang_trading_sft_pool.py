#!/usr/bin/env python3
"""Re-export historical OPSD hindsight packets into the exact live `kernel/constructTradePlan.nl` contract.

Reads all `opsd_jolt_packet.json` files from train-split OPSD batches, enforces strict
`custody_split == "train"`, converts every episode via `convert_opsd_episode_to_execution_sft_row(...,
use_natlang_contract=True)` with calibrated `expectedNetAlphaBps`, deduplicates, and caps
abstention HOLD share (`--max-hold-fraction`, default `0.28`) to prevent mode collapse to 100% HOLD.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import sys

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(REPO_ROOT / "training" / "neuralese"), str(REPO_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.trading.opsd_hindsight import (  # noqa: E402
    convert_opsd_episode_to_execution_sft_row,
)


def build_natlang_trading_pool(
    packet_paths: list[Path],
    *,
    output_path: Path,
    max_hold_fraction: float = 0.28,
) -> dict[str, int | float | str]:
    seen: set[str] = set()
    active_rows: list[dict] = []
    hold_rows: list[dict] = []
    skipped_non_train = 0
    skipped_dup = 0

    for pp in sorted(packet_paths):
        if not pp.is_file():
            continue
        data = json.loads(pp.read_text(encoding="utf-8"))
        if str(data.get("custody_split") or "").strip().lower() != "train":
            skipped_non_train += 1
            continue
        for ep in data.get("episodes") or []:
            if not isinstance(ep, dict):
                continue
            horizon_s = max(300.0, float(ep.get("t_exit", 0.0)) - float(ep.get("t_entry", 0.0)))
            row = convert_opsd_episode_to_execution_sft_row(
                ep,
                horizon_seconds=horizon_s,
                use_natlang_contract=True,
            )
            fp = hashlib.sha256(
                json.dumps(row["messages"], ensure_ascii=False, sort_keys=True).encode("utf-8")
            ).hexdigest()
            if fp in seen:
                skipped_dup += 1
                continue
            seen.add(fp)
            if row.get("active"):
                active_rows.append(row)
            else:
                hold_rows.append(row)

    if active_rows:
        cap = max(1, int(round(len(active_rows) * (max_hold_fraction / max(1e-6, 1.0 - max_hold_fraction)))))
        kept_holds = hold_rows[:cap]
    else:
        kept_holds = hold_rows[:1]

    # Deterministic interleave so batches always see both active trades and calibrated holds
    merged: list[dict] = []
    a_i = h_i = 0
    while a_i < len(active_rows) or h_i < len(kept_holds):
        for _ in range(3):
            if a_i < len(active_rows):
                merged.append(active_rows[a_i])
                a_i += 1
        if h_i < len(kept_holds):
            merged.append(kept_holds[h_i])
            h_i += 1

    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8") as fh:
        for r in merged:
            fh.write(json.dumps(r, ensure_ascii=False) + "\n")

    return {
        "packets_read": len(packet_paths),
        "skipped_non_train_packets": skipped_non_train,
        "skipped_duplicates": skipped_dup,
        "active_rows": len(active_rows),
        "hold_rows_available": len(hold_rows),
        "hold_rows_kept": len(kept_holds),
        "total_written": len(merged),
        "hold_fraction": round(len(kept_holds) / max(1, len(merged)), 4),
        "output": str(output_path),
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--glob", type=str, required=True, help="Glob for opsd_jolt_packet.json files")
    ap.add_argument("--output", type=Path, required=True)
    ap.add_argument("--max-hold-fraction", type=float, default=0.28)
    args = ap.parse_args(argv)

    paths = [Path(p) for p in sorted(Path("/").glob(args.glob.lstrip("/")))]
    summary = build_natlang_trading_pool(
        paths,
        output_path=args.output,
        max_hold_fraction=args.max_hold_fraction,
    )
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
