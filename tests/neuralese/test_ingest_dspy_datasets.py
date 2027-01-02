"""Tests for canonical DSPy dataset ingestion (HotpotQA, GSM8K, Banking77, DROP)."""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / 'scripts' / 'neuralese_data'))

import ingest_dspy_datasets as ids  # noqa: E402


def test_ingest_dspy_datasets_builds_verified_evolve_tasks_and_meta_episodes(tmp_path: Path) -> None:
    gsm_rows = [
        {'question': f'If Alice has {i + 2} apples and buys {i + 3} more, how many apples total?', 'answer': f'Total = {2*i + 5}\n#### {2*i + 5}'}
        for i in range(18)
    ]
    res_gsm = ids.ingest_from_rows(
        dataset_name='gsm8k',
        train_rows=gsm_rows[:15],
        held_rows=gsm_rows[15:],
        out_dir=tmp_path / 'out',
        max_train_evolve=3,
        max_held_evolve=2,
        support_worlds=3,
        query_worlds=12,
        python_bin=sys.executable,
    )
    assert len(res_gsm['evolve_train']) == 3
    assert len(res_gsm['evolve_held']) == 2
    assert len(res_gsm['meta_train']) == 1
    assert res_gsm['meta_train'][0]['support_count'] == 3
    assert res_gsm['meta_train'][0]['query_count'] == 12

    # Run the generated verifier script against both a correct and wrong answer.txt.
    task = res_gsm['evolve_train'][0]
    ws = Path(task['sourceDir'])
    expected = json.loads((Path(task['verifierDir']) / 'expected.json').read_text())['answers'][0]
    (ws / 'answer.txt').write_text(str(expected) + '\n', encoding='utf-8')
    ok = subprocess.run(task['verifierCommand'].split(), cwd=ws, capture_output=True, text=True)
    assert ok.returncode == 0, ok.stdout + ok.stderr

    (ws / 'answer.txt').write_text('999999\n', encoding='utf-8')
    bad = subprocess.run(task['verifierCommand'].split(), cwd=ws, capture_output=True, text=True)
    assert bad.returncode != 0

    # Verify HotpotQA & Banking77 exact/F1 verifiers as well.
    hp_rows = [
        {
            'question': f'Which city hosts landmark {i}?',
            'answer': f'City{i}',
            'context': {'title': [f'Doc{i}'], 'sentences': [[f'Landmark {i} is located in City{i}.']]},
        }
        for i in range(6)
    ]
    res_hp = ids.ingest_from_rows(
        dataset_name='hotpotqa',
        train_rows=hp_rows[:4],
        held_rows=hp_rows[4:],
        out_dir=tmp_path / 'out',
        max_train_evolve=2,
        max_held_evolve=1,
        support_worlds=2,
        query_worlds=2,
        python_bin=sys.executable,
    )
    assert len(res_hp['evolve_train']) == 2
    hp_task = res_hp['evolve_train'][0]
    hp_ws = Path(hp_task['sourceDir'])
    hp_exp = json.loads((Path(hp_task['verifierDir']) / 'expected.json').read_text())['answers'][0]
    (hp_ws / 'answer.txt').write_text(hp_exp, encoding='utf-8')
    assert subprocess.run(hp_task['verifierCommand'].split(), cwd=hp_ws).returncode == 0

    b77_labels = [f'intent_{i}' for i in range(10)]
    b77_rows = [{'text': f'Customer asks about issue {i}', 'label': i % 10} for i in range(16)]
    res_b77 = ids.ingest_from_rows(
        dataset_name='banking77',
        train_rows=b77_rows[:15],
        held_rows=b77_rows[15:],
        out_dir=tmp_path / 'out',
        max_train_evolve=2,
        max_held_evolve=1,
        support_worlds=3,
        query_worlds=12,
        label_names=b77_labels,
        python_bin=sys.executable,
    )
    assert len(res_b77['evolve_train']) == 2
    assert len(res_b77['meta_train']) == 1
