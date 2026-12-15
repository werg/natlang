from datetime import date
import json

import pytest

from scripts.ai_as_function_search import DEFAULT_RECIPE, plan_searches


def test_discovery_allocations_and_grounded_expansion():
    recipe = json.loads(DEFAULT_RECIPE.read_text())
    cutoff = date(2026, 12, 15)
    empty = plan_searches(recipe, cutoff)
    assert len(empty['queue']) == 650
    assert empty['counts']['expansion']['unfilled'] == 350
    cards = [{'id': 'meeting', 'input': 'meeting notice', 'outcome': 'session record'},
             {'id': 'jobs', 'job': 'vacancy monitoring', 'failure': 'duplicate alerts'}]
    plan = plan_searches(recipe, cutoff, cards)
    assert plan == plan_searches(recipe, cutoff, list(reversed(cards)))
    assert plan['counts']['expansion']['queued'] == 3
    assert len({q['query_id'] for q in plan['queue']}) == 653
    assert {q['evidence_id'] for q in plan['queue'] if q['family'] == 'expansion'} == {'meeting', 'jobs'}
    assert len({q['query'] for q in plan['queue'][:20]}) == 20
    with pytest.raises(ValueError):
        plan_searches(recipe, cutoff, cards * 2)


def test_discovery_resume_and_weekly_refresh():
    recipe = json.loads(DEFAULT_RECIPE.read_text())
    today = date(2026, 12, 15)
    first = plan_searches(recipe, today)
    done, failed = first['queue'][:2]
    receipts = [dict(done, status='complete'), dict(failed, status='failed')]
    resumed = plan_searches(recipe, today, receipts=receipts)
    assert resumed['queue'] == first['queue'][1:]
    refreshed = plan_searches(recipe, date(2026, 12, 22), receipts=receipts)
    assert refreshed['queue'][0] == dict(done, start='2026-12-08', cutoff='2026-12-22', operation='refresh')
    assert refreshed['queue'][1]['operation'] == 'initial'
    with pytest.raises(ValueError):
        plan_searches(recipe, date(2026, 12, 14), receipts=receipts)
