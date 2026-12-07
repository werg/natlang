"""Targeted tests for exp1_collect terminal finish handling (resource limits vs infra failures)."""
from __future__ import annotations

import importlib.util
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def _load_script(name: str):
    path = REPO / 'scripts' / 'neuralese_data' / f'{name}.py'
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


def test_is_terminal_finish_treats_resource_limit_as_terminal():
    mod = _load_script('exp1_collect')
    assert mod.is_terminal_finish({'event': 'finish', 'status': 'complete'}) is True
    assert mod.is_terminal_finish({'event': 'finish', 'status': 'timeout'}) is True
    assert mod.is_terminal_finish({
        'event': 'finish',
        'status': 'incomplete',
        'resource_limit_reason': 'model_request_budget',
    }) is True
    assert mod.is_terminal_finish({
        'event': 'finish',
        'status': 'incomplete',
        'resource_limit_reason': 'case_wall_budget',
    }) is True
    assert mod.is_terminal_finish({
        'event': 'finish',
        'status': 'incomplete',
        'resource_limit_reason': None,
    }) is False
    assert mod.is_terminal_finish({'event': 'finish', 'status': 'incomplete'}) is False
    assert mod.is_terminal_finish(None) is False
    assert mod.is_terminal_finish({}) is False


def test_exp1_consumers_import_shared_terminal_finish():
    pass_rates = _load_script('exp1_pass_rates')
    score_shards = _load_script('exp1_score_shards')
    assert pass_rates.is_terminal_finish({'status': 'incomplete', 'resource_limit_reason': 'model_request_budget'})
    assert score_shards.is_terminal_finish({'status': 'incomplete', 'resource_limit_reason': 'model_request_budget'})
