#!/usr/bin/env python3
"""Sync held_eval exclusions and build split-safe `tasks.json` manifests for `natlang evolve`.

Subcommands:
  sync-exclusions --domain DIR [--out FILE]
      Exports the repository's `held_eval.exclusion_ids()` into `<domain>/.natlang/exclusions.json`
      so `natlang evolve run` and `natlang evolve consolidate` automatically block held-out leakage.

  from-harbor --harbor-dir DIR --out tasks.json [--domain software-engineering] [--sandbox docker]
      Scans Harbor-style containerized task directories (containing `instruction.md` or `task.yaml`,
      a `workspace/` or `environment/` dir, and a `tests/` verifier dir), assigns deterministic
      source-group splits (`train`, `sanity`, `holdout`) respecting `held_eval.exclusion_ids()`,
      and writes a ready-to-run `tasks.json`.

  from-jsonl --input FILE.jsonl --out tasks.json [--domain software-engineering]
      Converts a normalized task JSONL file into split-safe `tasks.json` for `natlang evolve`.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
NEURALESE_SRC = REPO_ROOT / 'training' / 'neuralese'
if str(NEURALESE_SRC) not in sys.path:
    sys.path.insert(0, str(NEURALESE_SRC))


def normalize_source_split_text(text: str) -> str:
    """Exact ``natlang.source-split-reservations/1`` normalization:
    replace backslashes with spaces, collapse whitespace, trim, preserve case."""
    return re.sub(r'\s+', ' ', str(text or '').replace('\\', ' ')).strip()


def source_split_text_hash(text: str) -> str:
    """Compute the SHA-256 reservation ID for ``text`` under ``natlang.source-split-reservations/1``."""
    return hashlib.sha256(normalize_source_split_text(text).encode('utf-8')).hexdigest()


def _extract_reservation_manifest_ids(res_data: dict[str, Any]) -> set[str]:
    """Extract every reserved ID / group / chosen application key from a ``natlang.rl-held-reservations/1`` file."""
    out: set[str] = set()
    for key in ('groups', 'excluded_split_groups', 'split_groups', 'task_ids', 'source_ids', 'ids'):
        vals = res_data.get(key)
        if isinstance(vals, list):
            out.update(str(v).strip() for v in vals if str(v or '').strip())
    for nested_key in ('design_briefs', 'applications'):
        section = res_data.get(nested_key)
        if isinstance(section, dict):
            chosen = section.get('chosen')
            if isinstance(chosen, list):
                for item in chosen:
                    if isinstance(item, str) and item.strip():
                        out.add(item.strip())
                    elif isinstance(item, dict):
                        for f in ('id', 'group', 'slug', 'name'):
                            if item.get(f):
                                out.add(str(item[f]).strip())
    return out


def load_source_split_reservations(
    reservations_path: Path | None = None,
) -> tuple[set[str], Path]:
    """Fail-closed loader for ``training/source-split-reservations.json`` (``natlang.source-split-reservations/1``)."""
    path = Path(reservations_path).resolve() if reservations_path is not None else (
        REPO_ROOT / 'training' / 'source-split-reservations.json'
    )
    if not path.is_file():
        raise FileNotFoundError(f'Source-split reservations file not found (fail-closed): {path}')
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
    except Exception as exc:
        raise ValueError(f'Failed to parse source-split reservations JSON ({path}): {exc}') from exc
    if not isinstance(data, dict) or not isinstance(data.get('records'), list):
        raise ValueError(f'Invalid source-split reservations schema in {path}: expected dict with list "records"')
    if data.get('schema') and data.get('schema') != 'natlang.source-split-reservations/1':
        raise ValueError(f'Unsupported source-split reservations schema in {path}: {data.get("schema")!r}')

    ids: set[str] = set()
    for rec in data['records']:
        if not isinstance(rec, dict):
            raise ValueError(f'Invalid non-object record in {path}')
        rec_split = str(rec.get('split') or '').strip().lower()
        if rec_split == 'train':
            continue
        for single_key in ('id', 'task_id', 'source_id', 'source_group', 'split_group'):
            val = rec.get(single_key)
            if val is not None and str(val).strip():
                ids.add(str(val).strip())
        for list_key in ('source_ids', 'source_groups', 'split_groups', 'excluded_split_groups', 'ids'):
            vals = rec.get(list_key)
            if isinstance(vals, list):
                for item in vals:
                    if item is not None and str(item).strip():
                        ids.add(str(item).strip())
    return ids, path


def _load_public_10x_exclusions(pub_excl_path: Path | None = None) -> tuple[set[str], Path]:
    """Fail-closed loader for ``training/public-10x-benchmark-exclusions.json``."""
    path = Path(pub_excl_path).resolve() if pub_excl_path is not None else (
        REPO_ROOT / 'training' / 'public-10x-benchmark-exclusions.json'
    )
    if not path.is_file():
        raise FileNotFoundError(f'Public 10x benchmark exclusions file not found (fail-closed): {path}')
    try:
        pub_data = json.loads(path.read_text(encoding='utf-8'))
    except Exception as exc:
        raise ValueError(f'Failed to parse public 10x benchmark exclusions JSON ({path}): {exc}') from exc
    if not isinstance(pub_data, dict):
        raise ValueError(f'Invalid public 10x benchmark exclusions JSON (expected object): {path}')
    ids: set[str] = set()
    for key in ('excludedIds', 'excluded_ids', 'task_ids', 'slugs', 'db_ids', 'source_groups'):
        vals = pub_data.get(key)
        if isinstance(vals, list):
            ids.update(str(v).strip() for v in vals if str(v or '').strip())
    benchmarks_map = pub_data.get('benchmarks')
    if not isinstance(benchmarks_map, dict):
        raise ValueError(f'Invalid public 10x benchmark exclusions JSON (missing "benchmarks" dict): {path}')
    for binfo in benchmarks_map.values():
        if not isinstance(binfo, dict):
            continue
        for key in ('excluded_ids', 'task_ids', 'slugs', 'db_ids', 'source_groups', 'doc_ids', 'question_ids'):
            vals = binfo.get(key)
            if isinstance(vals, list):
                ids.update(str(v).strip() for v in vals if str(v or '').strip())
    return ids, path


def _discover_held_manifest_paths(manifest_paths: list[str] | None = None) -> list[Path]:
    """Discover explicit or registry/ops held-eval manifests and reservation files."""
    if manifest_paths:
        return [Path(p).resolve() for p in manifest_paths]
    candidates: list[Path] = []
    from natlang_neuralese.rl.held_eval import held_manifests  # type: ignore

    for item in held_manifests():
        p = Path(item[1] if isinstance(item, tuple) else item)
        if p.is_dir():
            p = p / 'manifest.json'
        if not p.is_file():
            raise FileNotFoundError(f'Registered held manifest missing (fail-closed): {p}')
        candidates.append(p.resolve())
    for base in [REPO_ROOT / 'ops']:
        if base.is_dir():
            candidates.extend(sorted(base.glob('held*/manifest.json')))
            candidates.extend(sorted(base.glob('held*/reservations.json')))
    from natlang_neuralese.common import paths as nl_paths  # type: ignore

    for key in ('data_nvme', 'data_hdd'):
        try:
            root = nl_paths.root(key)
        except Exception:
            continue
        for sub in (root / 'ops', root):
            if sub.is_dir():
                candidates.extend(sorted(sub.glob('held*/manifest.json')))
                candidates.extend(sorted(sub.glob('held*/reservations.json')))
    seen: set[Path] = set()
    deduped: list[Path] = []
    for p in candidates:
        rp = p.resolve()
        if rp not in seen:
            seen.add(rp)
            deduped.append(rp)
    return deduped


def load_held_reservation_specs(manifest_paths: list[str] | None = None) -> list[dict[str, Any]]:
    """Return parsed ``natlang.rl-held-reservations/1`` dicts (with ``groups``, ``patterns``, ``share_rules``)."""
    specs: list[dict[str, Any]] = []
    for mpath in _discover_held_manifest_paths(manifest_paths):
        if not mpath.is_file():
            raise FileNotFoundError(f'Held manifest not found: {mpath}')
        raw = json.loads(mpath.read_text(encoding='utf-8'))
        if isinstance(raw, dict) and (
            raw.get('schema') == 'natlang.rl-held-reservations/1'
            or 'patterns' in raw
            or 'share_rules' in raw
        ):
            specs.append(raw)
    return specs


def load_held_exclusions(
    manifest_paths: list[str] | None = None,
    *,
    reservations_path: Path | None = None,
    pub_excl_path: Path | None = None,
) -> tuple[set[str], list[str]]:
    """Fail-closed union of source-split reservations, Public 10x exclusions, and held_eval manifests."""
    ids: set[str] = set()
    sources: list[str] = []

    # 1. Tracked source-split test reservations in-repo (fail-closed)
    res_ids, res_path = load_source_split_reservations(reservations_path)
    ids.update(res_ids)
    sources.append(str(res_path))

    # 1b. Tracked Public 10x Externalization Benchmark exclusions (fail-closed across all training pipelines)
    pub_ids, pub_path = _load_public_10x_exclusions(pub_excl_path)
    ids.update(pub_ids)
    sources.append(str(pub_path))

    # 2. Explicit or discovered held_eval manifests & reservation manifests (e.g. ops/held-v3/manifest.json)
    candidates = _discover_held_manifest_paths(manifest_paths)

    from natlang_neuralese.rl.held_eval import exclusion_ids, held_source_groups  # type: ignore

    for mpath in candidates:
        if not mpath.is_file():
            raise FileNotFoundError(f'Held manifest not found: {mpath}')
        try:
            found = exclusion_ids(mpath)
            ids.update(str(x) for x in found if x)
            try:
                sgs = held_source_groups(mpath)
                ids.update(str(x) for x in sgs if x)
            except Exception:
                pass
        except ValueError as exc:
            if 'reservation' not in str(exc).lower():
                raise
            # Reservation manifests (natlang.rl-held-reservations/1) list groups, patterns, design_briefs/applications.
            res_data = json.loads(mpath.read_text(encoding='utf-8'))
            if not isinstance(res_data, dict):
                raise ValueError(f'Invalid reservation manifest JSON (expected object): {mpath}') from exc
            ids.update(_extract_reservation_manifest_ids(res_data))
        sources.append(str(mpath))

    return ids, sources


def assign_group_split(
    source_group: str,
    task_id: str,
    excluded: set[str],
    sanity_ratio: float,
    holdout_ratio: float,
) -> str:
    if task_id in excluded or source_group in excluded:
        return 'holdout'
    digest = hashlib.sha256(f'natlang-evolve-split:{source_group}'.encode()).digest()
    bucket = int.from_bytes(digest[:4], 'big') / float(2**32)
    if bucket < holdout_ratio:
        return 'holdout'
    if bucket < holdout_ratio + sanity_ratio:
        return 'sanity'
    return 'train'


def ensure_sanity_split(tasks: list[dict[str, Any]], sanity_ratio: float) -> None:
    """Guarantee at least one non-holdout sanity task when a batch has enough train tasks."""
    if sanity_ratio <= 0.0:
        return
    if any(t.get('split') == 'sanity' for t in tasks):
        return
    train_tasks = [t for t in tasks if t.get('split') == 'train']
    if len(train_tasks) >= 5:
        train_tasks[0]['split'] = 'sanity'


def _audit_ingested_tasks(
    tasks: list[dict[str, Any]],
    excluded: set[str],
    *,
    enabled: bool = True,
    source_label: str = '',
) -> list[dict[str, Any]]:
    """Run static schema/spoiler verifier admission checks on non-holdout ingested tasks."""
    if not enabled or not tasks:
        return tasks
    nd_dir = str(REPO_ROOT / 'scripts' / 'neuralese_data')
    if nd_dir not in sys.path:
        sys.path.insert(0, nd_dir)
    import audit_task_verifiers as atv

    audited: list[dict[str, Any]] = []
    rejected = 0
    excl = frozenset(excluded)
    for row in tasks:
        if row.get('split') == 'holdout':
            audited.append(row)
            continue
        res = atv.audit_single_task(
            row,
            excluded=excl,
            require_train_split=False,
            require_verifier=False,
            run_subprocess_verifiers=False,
        )
        if res['admitted']:
            audited.append(row)
        else:
            rejected += 1
    if rejected:
        suffix = f' from {source_label}' if source_label else ''
        print(f'Verifier admission gate rejected {rejected} task(s){suffix}')
    return audited


_LOCAL_OR_MOCK_NETWORK_RE = re.compile(
    r'(?:HTTPServer|http\.server|socketserver|localhost|127\.0\.0\.1|Flask\(|unittest\.mock|'
    r'monkeypatch|responses\.add|respx|pytest_httpserver)',
    re.I,
)
_CONFIG_ONLY_NETWORK_RE = re.compile(
    r'(?:\.htaccess|nginx\.conf|\.gitconfig|npm\s+config|pip\.conf|\.npmrc|'
    r'content-security-policy|protocol-relative|mixed\s+content|url\s+shortener)',
    re.I,
)
_LIVE_EXTERNAL_HOST_RE = re.compile(
    r'https?://(?:www\.)?(?:'
    r'httpbin\.org|'
    r'(?:en\.)?wikipedia\.org|'
    r'python\.org|'
    r'raw\.githubusercontent\.com|'
    r'api\.github\.com|'
    r'jsonplaceholder\.typicode\.com|'
    r'ifconfig\.me|'
    r'api\.ipify\.org|'
    r'icanhazip\.com|'
    r'postman-echo\.com|'
    r'google\.com/[^\s\'")`]+'
    r')',
    re.I,
)
_EXEC_NETWORK_CLIENT_RE = re.compile(
    r'(?:subprocess\.(?:run|check_output|Popen)|urllib\.request|requests\.(?:get|post|head)|'
    r'http\.client|curl\s+|wget\s+|https\.get\()',
    re.I,
)
_ONLY_CONFIG_SUBPROCESS_RE = re.compile(
    r'subprocess\.(?:run|check_output)\s*\(\s*\[\s*[\'"](?:npm|git)[\'"]\s*,\s*[\'"]config[\'"]',
    re.I,
)


def detect_offline_network_requirement(instruction: str, test_code: str) -> str | None:
    """Return a reason string when a task requires live external internet in an offline sandbox."""
    if _LOCAL_OR_MOCK_NETWORK_RE.search(test_code) or _LOCAL_OR_MOCK_NETWORK_RE.search(instruction):
        return None
    if _CONFIG_ONLY_NETWORK_RE.search(instruction):
        return None
    if not _EXEC_NETWORK_CLIENT_RE.search(test_code):
        return None
    # If every subprocess call in the test is merely `npm config` / `git config`, it runs offline.
    all_subprocs = re.findall(r'subprocess\.(?:run|check_output|Popen)\s*\([^)]{0,120}', test_code)
    if all_subprocs and all(_ONLY_CONFIG_SUBPROCESS_RE.search(s) for s in all_subprocs):
        return None
    match = _LIVE_EXTERNAL_HOST_RE.search(test_code) or _LIVE_EXTERNAL_HOST_RE.search(instruction)
    if match:
        return f'live_external_host:{match.group(0)}'
    if re.search(r'(?:scrape\s+websites|scraping\s+wikipedia|live\s+internet)', instruction, re.I):
        return 'live_network_prompt'
    return None


_APT_BOOTSTRAP_ALLOWLIST = frozenset({
    'curl', 'ca-certificates', 'gnupg', 'gnupg2', 'wget', 'apt-transport-https',
    'python3', 'python3-pip', 'python3-venv', 'python3-pytest', 'pytest',
})
_UNSUPPORTED_DAEMON_PKGS = frozenset({
    'docker.io', 'docker-ce', 'docker-ce-cli', 'containerd.io', 'systemd', 'snapd',
})
_APT_INSTALL_LINE_RE = re.compile(
    r'apt(?:-get)?\s+install\b([^\n;&|]*)',
    re.I,
)
_SUBPROC_BINARY_TO_PKG = {
    'nginx': 'nginx',
    'apache2': 'apache2',
    'apachectl': 'apache2',
    'node': 'nodejs',
    'npm': 'npm',
    'php': 'php',
    'snmpget': 'snmp',
    'snmpwalk': 'snmp',
    'grabc': 'grabc',
    'psql': 'postgresql-client',
    'postgres': 'postgresql',
    'pg_ctl': 'postgresql',
    'mysql': 'default-mysql-client',
    'mysqld': 'mysql-server',
    'redis-cli': 'redis-tools',
    'redis-server': 'redis-server',
    'mongod': 'mongodb',
    'mongosh': 'mongodb',
    'swift': 'swift',
    'swiftc': 'swift',
    'jupyter': 'jupyter',
    'javac': 'default-jdk',
    'go': 'golang-go',
    'rustc': 'rustc',
    'cargo': 'cargo',
    'dotnet': 'dotnet-sdk',
    'pwsh': 'powershell',
    'powershell': 'powershell',
    'mono': 'mono-runtime',
    'mcs': 'mono-mcs',
    'rscript': 'r-base-core',
    'ruby': 'ruby',
    'octave': 'octave',
    'octave-cli': 'octave',
    'sqlcmd': 'mssql-tools',
    'docker': 'docker.io',
    'systemctl': 'systemd',
}
_EXTERNAL_INSTALLER_RE = re.compile(
    r'(?:dotnet-install\.sh|rustup\.rs|packages\.microsoft\.com|get\.docker\.com|'
    r'raw\.githubusercontent\.com/nvm-sh|install-powershell|sdkman\.io)',
    re.I,
)
_MISSING_RUNTIME_PROMPT_PATTERNS = (
    ('dotnet-sdk', re.compile(r'(?:\bdotnet\s+(?:build|run|test|restore|new)\b|\.csproj\b|\bASP\.NET\b|\bT4\s+template\b|\.tt\b)', re.I)),
    ('powershell', re.compile(r'(?:\bpwsh\b|\bpowershell\b|\.ps1\b)', re.I)),
    ('default-jdk', re.compile(r'(?:\b(?:javac|mvn|maven|gradle|gradlew|logback|grails|kotlin)\b|\bpom\.xml\b|\bbuild\.gradle\b|\.(?:java|kt)\b|\bAndroid\s+(?:app|application|Studio|debug|SDK|Gradle|configuration|AsyncTask)\b|\bSpring\s+Boot\b|\bJava\s+(?:Docker|container|application|project|JVM|heap|memory)\b)', re.I)),
    ('groovy', re.compile(r'(?:\bgroovy\b|\.groovy\b)', re.I)),
    ('clojure', re.compile(r'(?:\b(?:clojure|leiningen|lein\s+(?:test|run|uberjar))\b|\bdeps\.edn\b|\.clj[cs]?\b)', re.I)),
    ('scala', re.compile(r'(?:\b(?:scalac|sbt\s+(?:test|compile|run))\b|\bbuild\.sbt\b|\.scala\b)', re.I)),
    ('elixir', re.compile(r'(?:\b(?:elixir|mix\s+(?:test|compile|deps))\b|\bmix\.exs\b|\.exs?\b)', re.I)),
    ('erlang', re.compile(r'(?:\b(?:erlc|rebar3)\b|\.erl\b|\bin\s+Erlang\b)', re.I)),
    ('ocaml', re.compile(r'(?:\b(?:ocamlc|ocamlopt|opam|dune\s+(?:build|runtest))\b|\bin\s+OCaml\b)', re.I)),
    ('julia', re.compile(r'(?:\b(?:julia\s+|Pkg\.add)\b|\.jl\b|\bin\s+Julia\b)', re.I)),
    ('dart', re.compile(r'(?:\b(?:flutter|dart\s+(?:run|test|pub|analyze))\b|\bpubspec\.yaml\b|\.dart\b)', re.I)),
    ('ghc', re.compile(r'(?:\b(?:ghc|ghci|cabal|stack\s+build)\b|\.hs\b|\bHaskell\b)', re.I)),
    ('rustc', re.compile(r'(?:\b(?:rustc|cargo\s+(?:build|test|run))\b|\bCargo\.toml\b)', re.I)),
    ('golang-go', re.compile(r'(?:\bgo\s+(?:build|test|run|mod)\b|\bgo\.mod\b)', re.I)),
    ('ruby', re.compile(r'(?:\b(?:ruby|bundle\s+exec|rspec|gem\s+install)\b|\bGemfile\b|\.rb\b)', re.I)),
    ('php', re.compile(r'(?:\b(?:php\s+|phpunit|composer\s+install)\b|\bcomposer\.json\b|\.php\b)', re.I)),
    ('swift', re.compile(r'(?:\b(?:swiftc|swift\s+(?:build|run|test|package))\b|\.swift\b|\bin\s+Swift\b)', re.I)),
    ('postgresql', re.compile(r'(?:\b(?:postgresql|postgres|psql|pg_ctl|initdb|pl/pgsql|plpgsql)\b)', re.I)),
    ('mysql-server', re.compile(r'(?:\b(?:mysql|mysqld|mysqladmin|mariadb)\b)', re.I)),
    ('redis-server', re.compile(r'(?:\b(?:redis-server|redis-cli|sidekiq)\b|\bRedis\s+(?:CLI|server|cluster|replication|eviction|caching|OOM|Out-of-Memory)\b)', re.I)),
    ('mongodb', re.compile(r'(?:\b(?:mongod|mongosh|mongodb)\b)', re.I)),
    ('nginx', re.compile(r'(?:\bnginx\b)', re.I)),
    ('r-base-core', re.compile(r'(?:\b(?:rscript|r-base|CRAN|IRkernel)\b|\bUpgrade\s+R\s+to\b)', re.I)),
    ('octave', re.compile(r'(?:\b(?:octave-cli|fminunc|fmincg)\b|\bin\s+(?:GNU\s+)?Octave\b|\bOctave/MATLAB\b)', re.I)),
    ('cuda-toolkit', re.compile(r'(?:\b(?:CUDA\s+\d|cuDNN|nvidia-smi)\b|\bTensorFlow\s+GPU\b|\bNVIDIA\s+GPU\b)', re.I)),
    ('jupyter', re.compile(r'(?:\bjupyter(?:\s+(?:kernelspec|notebook|lab|nbconvert))?\b|\bipykernel\b)', re.I)),
    ('linux-headers', re.compile(r'(?:\bLinux\s+Kernel\s+Module\b|\b(?:insmod|rmmod|modprobe)\b)', re.I)),
    ('docker.io', re.compile(r'(?:\bdocker\s+(?:build|run|compose|exec|ps|pull)\b|\bDockerfile\b|\bDocker\s+Container\b)', re.I)),
    ('grunt', re.compile(r'(?:\bgrunt(?:\s+task|\s+cli|file\.js)?\b)', re.I)),
)
_MISSING_PY_FRAMEWORK_PROMPT_PATTERNS = (
    ('flask', re.compile(r'(?:\bFlask\s+(?:app|application|server|reverse\s+proxy|route|blueprint|API)\b|\bfrom\s+flask\s+import\b|\bimport\s+flask\b)', re.I)),
    ('fastapi', re.compile(r'(?:\bFastAPI\b|\bfrom\s+fastapi\s+import\b)', re.I)),
    ('sqlalchemy', re.compile(r'(?:\bSQLAlchemy\b|\bfrom\s+sqlalchemy\b)', re.I)),
    ('celery', re.compile(r'(?:\bCelery\s+(?:worker|task|beat|app)\b|\bfrom\s+celery\b)', re.I)),
    ('tensorflow', re.compile(r'(?:\bfrom\s+(?:tensorflow|keras)\b|\bimport\s+(?:tensorflow|keras)\b|\btf\.(?:keras|Tensor|data|function|GradientTape|train\.Example)\b|\bImageDataGenerator\b|\bTFRecords?\b|\bTensorFlow\s+(?:tensors?|unit\s+tests?|Object\s+Detection|GPU|models?|graphs?|sessions?|datasets?)\b|\b(?:in|using|with)\s+TensorFlow\b|\bKeras\s+(?:Sequential|Models?|layers?|ImageDataGenerator|Defines|metrics?|loss|accuracy|callbacks?)\b|\b(?:in|using|with)\s+Keras\b)', re.I)),
    ('torch', re.compile(r'(?:\bfrom\s+torch\b|\bimport\s+torch\b|\btorch\.(?:nn|cuda|optim|autograd)\b|\b(?:in|using|with)\s+PyTorch\b|\bPyTorch\s+(?:tensors?|models?|DataLoaders?|nn\.Module)\b)', re.I)),
    ('opencv-python', re.compile(r'(?:\bimport\s+cv2\b|\bfrom\s+cv2\b|\bOpenCV\s+(?:image|video|cascade|filter|resize)\b|\b(?:in|using|with)\s+OpenCV\b)', re.I)),
    ('pyspark', re.compile(r'(?:\bfrom\s+pyspark\b|\bimport\s+pyspark\b|\bSparkSession\b|\bPySpark\b)', re.I)),
    ('xgboost', re.compile(r'(?:\bimport\s+xgboost\b|\bfrom\s+xgboost\b|\bXGB(?:Classifier|Regressor)\b)', re.I)),
    ('lightgbm', re.compile(r'(?:\bimport\s+lightgbm\b|\bfrom\s+lightgbm\b|\bLGBM(?:Classifier|Regressor)\b)', re.I)),
    ('transformers', re.compile(r'(?:\bfrom\s+transformers\s+import\b|\bAuto(?:Model|Tokenizer)\b)', re.I)),
    ('spacy', re.compile(r'(?:\bimport\s+spacy\b|\bspacy\.load\b)', re.I)),
    ('selenium', re.compile(r'(?:\bfrom\s+selenium\b|\bimport\s+selenium\b|\bwebdriver\.Chrome\b)', re.I)),
    ('playwright', re.compile(r'(?:\bfrom\s+playwright\b|\bimport\s+playwright\b)', re.I)),
    ('scrapy', re.compile(r'(?:\bimport\s+scrapy\b|\bfrom\s+scrapy\b)', re.I)),
)
_PURE_NUMPY_OVERRIDE_RE = re.compile(
    r'(?:without\s+(?:using\s+)?(?:tensorflow|keras|pytorch|torch|external\s+deep\s+learning)|'
    r'(?:pure|only)\s+numpy\b|from\s+scratch\s+(?:in|using)\s+(?:pure\s+)?(?:python|numpy)\b)',
    re.I,
)


def query_docker_image_packages(image: str) -> set[str]:
    """Return the set of installed Debian package names inside `image` (empty set on failure)."""
    if not image:
        return set()
    try:
        proc = subprocess.run(
            ['docker', 'run', '--rm', '--entrypoint', 'dpkg-query', image, '-W', '-f=${Package}\n'],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            return {line.strip().lower() for line in proc.stdout.splitlines() if line.strip()}
    except Exception:
        pass
    return set()


def query_docker_python_packages(image: str) -> set[str]:
    """Return installed normalized Python distribution names inside `image` (empty set on failure)."""
    if not image:
        return set()
    try:
        proc = subprocess.run(
            [
                'docker', 'run', '--rm', '--entrypoint', 'python3', image, '-c',
                'import importlib.metadata as m; print("\\n".join(sorted({d.metadata["Name"].lower().replace("_","-") for d in m.distributions() if d.metadata and d.metadata.get("Name")})))',
            ],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            return {line.strip().lower() for line in proc.stdout.splitlines() if line.strip()}
    except Exception:
        pass
    return set()


_PY_BOOTSTRAP_ALLOWLIST = frozenset({'pytest', 'pytest-json-ctrf', 'uv', 'pip', 'setuptools', 'wheel'})
_UVX_WITH_RE = re.compile(r'(?:--with|-w)\s+([a-zA-Z0-9_.-]+)')
_PIP_INSTALL_LINE_RE = re.compile(r'pip3?\s+install\b([^\n;&|]*)', re.I)


def _extract_python_test_packages(script_text: str) -> list[str]:
    """Extract Python packages requested by `uvx -w/--with` or `pip install` in tests/test.sh."""
    pkgs: list[str] = []
    for match in _UVX_WITH_RE.finditer(script_text):
        pkg = re.split(r'[<>=!~\[]', match.group(1), maxsplit=1)[0].strip().lower().replace('_', '-')
        if pkg:
            pkgs.append(pkg)
    for match in _PIP_INSTALL_LINE_RE.finditer(script_text):
        tail = re.sub(r'\d*>&?\s*\S+', ' ', match.group(1))
        for tok in tail.split():
            tok = tok.strip('\'"(),')
            if not tok or tok.startswith('-') or '/' in tok or '$' in tok:
                continue
            pkg = re.split(r'[<>=!~\[]', tok, maxsplit=1)[0].strip().lower().replace('_', '-')
            if pkg and re.fullmatch(r'[a-z0-9][a-z0-9.-]*', pkg):
                pkgs.append(pkg)
    return pkgs


def _extract_apt_install_packages(script_text: str) -> list[str]:
    """Extract package names passed to `apt-get install` in a shell script (joining backslash lines)."""
    joined = re.sub(r'\\\s*\n', ' ', script_text)
    pkgs: list[str] = []
    for match in _APT_INSTALL_LINE_RE.finditer(joined):
        tail = match.group(1)
        # Strip shell redirections like `>/dev/null` or `2>&1`
        tail = re.sub(r'\d*>&?\s*\S+', ' ', tail)
        for tok in tail.split():
            tok = tok.strip('\'"(),')
            if not tok or tok.startswith('-') or '=' in tok or '$' in tok or '/' in tok:
                continue
            low = tok.lower()
            if low in ('xxx', 'package', 'pkg'):
                continue
            if re.fullmatch(r'[a-z0-9][a-z0-9+._-]*', low):
                pkgs.append(low)
    return pkgs


def detect_offline_sandbox_incompatibility(
    instruction: str,
    test_code: str,
    test_sh: str = '',
    installed_packages: set[str] | None = None,
    installed_python_packages: set[str] | None = None,
) -> str | None:
    """Return a reason string if a task cannot run or verify cleanly in an offline Docker sandbox."""
    net_reason = detect_offline_network_requirement(instruction, test_code)
    if net_reason:
        return net_reason

    pkgs = installed_packages or set()
    py_pkgs = installed_python_packages or set()
    # 0. Check for non-uv external runtime/SDK installers in tests/test.sh (e.g. dotnet-install.sh).
    ext_inst = _EXTERNAL_INSTALLER_RE.search(test_sh)
    if ext_inst:
        return f'external_test_installer:{ext_inst.group(0).lower()}'

    # 0b. Check for Python packages requested via `uvx -w` / `pip install` in tests/test.sh absent from image.
    if py_pkgs:
        for pypkg in _extract_python_test_packages(test_sh):
            if pypkg in _PY_BOOTSTRAP_ALLOWLIST:
                continue
            if pypkg not in py_pkgs:
                return f'missing_python_pkg:{pypkg}'

    # 1. Check extra apt-get packages requested by tests/test.sh (beyond curl/uv bootstrap).
    for pkg in _extract_apt_install_packages(test_sh):
        if pkg in _APT_BOOTSTRAP_ALLOWLIST:
            continue
        if pkg in _UNSUPPORTED_DAEMON_PKGS:
            return f'unsupported_daemon_pkg:{pkg}'
        if pkgs and pkg not in pkgs:
            # Allow virtual/versioned matches like `nginx-core` for `nginx` or `python3-*`
            if not any(p == pkg or p.startswith(f'{pkg}-') for p in pkgs):
                return f'missing_image_pkg:{pkg}'

    # 2. Check binaries directly executed by test_outputs.py when dpkg list is available.
    if pkgs:
        for binary, pkg in _SUBPROC_BINARY_TO_PKG.items():
            if re.search(
                rf'(?:subprocess\.(?:run|check_output|Popen)\s*\(\s*\[?\s*[\'"]{re.escape(binary)}\b|shutil\.which\s*\(\s*[\'"]{re.escape(binary)}[\'"])',
                test_code,
            ):
                if pkg in _UNSUPPORTED_DAEMON_PKGS:
                    return f'unsupported_daemon_cmd:{binary}'
                if pkg not in pkgs and not any(p.startswith(f'{pkg}-') for p in pkgs):
                    return f'missing_test_binary:{binary}'

    # 3. Reject prompts that explicitly require installing unavailable OS packages via apt-get
    #    or targeting language runtimes absent from the container image (e.g. .NET/PowerShell).
    if pkgs:
        for req_pkg, pat in _MISSING_RUNTIME_PROMPT_PATTERNS:
            if (pat.search(instruction) or pat.search(test_code)) and not any(
                p == req_pkg or p.startswith(f'{req_pkg}-') for p in pkgs
            ):
                return f'missing_runtime:{req_pkg}'
    if py_pkgs:
        pure_numpy_task = bool(_PURE_NUMPY_OVERRIDE_RE.search(instruction))
        for req_py, pat in _MISSING_PY_FRAMEWORK_PROMPT_PATTERNS:
            if req_py in py_pkgs:
                continue
            if pat.search(test_code):
                return f'missing_python_framework:{req_py}'
            if pat.search(instruction) and not (pure_numpy_task and req_py in ('tensorflow', 'torch')):
                return f'missing_python_framework:{req_py}'
    if pkgs and re.search(r'\bapt(?:-get)?\s+install\b', instruction, re.I):
        for pkg in _extract_apt_install_packages(instruction):
            if pkg in _APT_BOOTSTRAP_ALLOWLIST:
                continue
            if pkg in _UNSUPPORTED_DAEMON_PKGS:
                return f'unsupported_prompt_pkg:{pkg}'
            if pkg not in pkgs and not any(p == pkg or p.startswith(f'{pkg}-') for p in pkgs):
                return f'missing_prompt_pkg:{pkg}'

    return None


def cmd_sync_exclusions(args: argparse.Namespace) -> int:
    domain_root = Path(args.domain).resolve()
    out_path = Path(args.out).resolve() if args.out else domain_root / '.natlang' / 'exclusions.json'
    out_path.parent.mkdir(parents=True, exist_ok=True)
    ids_set, sources = load_held_exclusions(args.manifest)
    ids = sorted(ids_set)
    payload = {
        'schema': 'natlang.exclusions/v1',
        'count': len(ids),
        'sources': sources,
        'excludedIds': ids,
    }
    out_path.write_text(json.dumps(payload, indent=2) + '\n', encoding='utf-8')
    print(f'Wrote {len(ids)} held exclusion IDs from {len(sources)} source(s) to {out_path}')
    return 0


def cmd_from_harbor(args: argparse.Namespace) -> int:
    harbor_root = Path(args.harbor_dir).resolve()
    if not harbor_root.is_dir():
        raise SystemExit(f'Harbor directory does not exist: {harbor_root}')
    excluded, _ = load_held_exclusions(args.manifest)
    tasks: list[dict[str, Any]] = []

    for child in sorted(harbor_root.iterdir()):
        if not child.is_dir() or child.name.startswith('.'):
            continue
        inst_path = child / 'instruction.md'
        prompt = inst_path.read_text(encoding='utf-8').strip() if inst_path.is_file() else f'Solve task {child.name}'
        workspace_dir = child / 'workspace' if (child / 'workspace').is_dir() else child
        tests_dir = child / 'tests' if (child / 'tests').is_dir() else None
        task_id = child.name
        source_group = child.name.split('__')[0] if '__' in child.name else child.name
        split = assign_group_split(source_group, task_id, excluded, args.sanity_ratio, args.holdout_ratio)

        verifier_cmd = args.verifier_command
        if not verifier_cmd and tests_dir:
            if (tests_dir / 'test.sh').is_file():
                verifier_cmd = 'bash "$NATLANG_VERIFIER_DIR/test.sh"'
            else:
                verifier_cmd = 'pytest -q "$NATLANG_VERIFIER_DIR"'

        entry: dict[str, Any] = {
            'id': task_id,
            'domain': args.domain,
            'sourceGroup': source_group,
            'taskFamily': args.task_family or 'harbor-cli',
            'split': split,
            'prompt': prompt,
            'sourceDir': str(workspace_dir),
            'sandbox': args.sandbox,
        }
        if args.image:
            entry['dockerImage'] = args.image
        if tests_dir:
            entry['verifierDir'] = str(tests_dir)
        if verifier_cmd:
            entry['verifierCommand'] = verifier_cmd
        tasks.append(entry)

    ensure_sanity_split(tasks, args.sanity_ratio)
    tasks = _audit_ingested_tasks(
        tasks,
        excluded,
        enabled=bool(getattr(args, 'audit_verifiers', True)),
        source_label=str(args.out),
    )
    out_path = Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(tasks, indent=2) + '\n', encoding='utf-8')
    counts = {s: sum(1 for t in tasks if t['split'] == s) for s in ('train', 'sanity', 'holdout')}
    print(f'Wrote {len(tasks)} tasks to {out_path} ({counts})')
    return 0


_DIFFICULTY_RANK = {'easy': 0, 'medium': 1, 'hard': 2}


def cmd_from_hf_terminal_lego(args: argparse.Namespace) -> int:
    from huggingface_hub import hf_hub_download, snapshot_download

    repo_id = args.repo
    staging_root = Path(args.staging_dir).resolve()
    staging_root.mkdir(parents=True, exist_ok=True)
    excluded, _ = load_held_exclusions(args.manifest)

    # Also honor dataset's own decontaminated exclusion list when present.
    try:
        excl_file = hf_hub_download(repo_id, 'prime-data-excluded-tasks.jsonl', repo_type='dataset')
        for line in Path(excl_file).read_text(encoding='utf-8').splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            for key in ('task_id', 'id', 'name'):
                if row.get(key):
                    excluded.add(str(row[key]))
    except Exception:
        pass

    stride = max(1, int(getattr(args, 'stride', 1) or 1))
    min_diff = str(getattr(args, 'min_difficulty', 'easy') or 'easy').lower()
    min_rank = _DIFFICULTY_RANK.get(min_diff, 0)
    if min_rank > 0:
        scan_count = max(args.count, int(getattr(args, 'scan_count', 0) or args.count * 4))
        cand_ids = [f'task_{args.offset + idx * stride:05d}' for idx in range(scan_count)]
        toml_dir = Path(
            snapshot_download(
                repo_id=repo_id,
                repo_type='dataset',
                allow_patterns=[f'{tid}/task.toml' for tid in cand_ids],
                local_dir=str(staging_root / '_hf_cache'),
            )
        )
        task_ids = []
        skipped_easy = 0
        for tid in cand_ids:
            tp = toml_dir / tid / 'task.toml'
            if not tp.is_file():
                continue
            try:
                diff = str(tomllib.loads(tp.read_text(encoding='utf-8')).get('metadata', {}).get('difficulty') or 'easy').lower()
            except Exception:
                diff = 'easy'
            if _DIFFICULTY_RANK.get(diff, 0) >= min_rank:
                task_ids.append(tid)
                if len(task_ids) >= args.count:
                    break
            else:
                skipped_easy += 1
        print(
            f'Difficulty filter (min={min_diff}): selected {len(task_ids)}/{len(cand_ids)} candidates '
            f'(skipped {skipped_easy} below {min_diff})',
            flush=True,
        )
    else:
        task_ids = [f'task_{args.offset + idx * stride:05d}' for idx in range(args.count)]
    patterns = [f'{tid}/instruction.md' for tid in task_ids]
    patterns += [f'{tid}/task.toml' for tid in task_ids]
    patterns += [f'{tid}/environment/task_file/**' for tid in task_ids]
    patterns += [f'{tid}/tests/**' for tid in task_ids]

    dl_dir = Path(
        snapshot_download(
            repo_id=repo_id,
            repo_type='dataset',
            allow_patterns=patterns,
            local_dir=str(staging_root / '_hf_cache'),
        )
    )

    tasks: list[dict[str, Any]] = []
    skipped_network: list[str] = []
    allow_external_network = bool(getattr(args, 'allow_external_network', False))
    installed_packages = set() if allow_external_network else query_docker_image_packages(args.image)
    installed_python_packages = set() if allow_external_network else query_docker_python_packages(args.image)
    if not allow_external_network and (not installed_packages or not installed_python_packages):
        print(
            f'[ingest_evolve_tasks] WARNING: docker image package probe returned empty '
            f'(dpkg={len(installed_packages)}, py={len(installed_python_packages)}) for image={args.image!r}; '
            'runtime/framework filtering may be incomplete.',
            file=sys.stderr,
            flush=True,
        )
    for idx, tid in enumerate(task_ids):
        tdir = dl_dir / tid
        inst = tdir / 'instruction.md'
        tests_dir = tdir / 'tests'
        task_file_dir = tdir / 'environment' / 'task_file'
        if not inst.is_file() or not (tests_dir / 'test_outputs.py').is_file():
            continue

        inst_text = inst.read_text(encoding='utf-8').strip()
        test_text = (tests_dir / 'test_outputs.py').read_text(encoding='utf-8', errors='replace')
        test_sh_path = tests_dir / 'test.sh'
        test_sh_text = test_sh_path.read_text(encoding='utf-8', errors='replace') if test_sh_path.is_file() else ''
        if not allow_external_network:
            net_reason = detect_offline_sandbox_incompatibility(
                inst_text,
                test_text,
                test_sh_text,
                installed_packages=installed_packages,
                installed_python_packages=installed_python_packages,
            )
            if net_reason:
                skipped_network.append(f'{tid} ({net_reason})')
                continue

        meta: dict[str, Any] = {}
        toml_path = tdir / 'task.toml'
        if toml_path.is_file():
            try:
                meta = tomllib.loads(toml_path.read_text(encoding='utf-8')).get('metadata', {})
            except Exception:
                meta = {}

        # Materialize clean workspace (containing task_file/ -> mounted at /app/task_file) and isolated tests/.
        ws_root = staging_root / 'tasks' / tid / 'workspace'
        ver_root = staging_root / 'tasks' / tid / 'tests'
        if ws_root.exists():
            shutil.rmtree(ws_root)
        if ver_root.exists():
            shutil.rmtree(ver_root)
        (ws_root / 'task_file').mkdir(parents=True, exist_ok=True)
        if task_file_dir.is_dir():
            shutil.copytree(task_file_dir, ws_root / 'task_file', dirs_exist_ok=True)
        shutil.copytree(tests_dir, ver_root)

        source_group = str(meta.get('source_url') or tid)
        if args.explicit_smoke_splits:
            split = 'holdout' if (tid in excluded or source_group in excluded) else 'train'
        else:
            split = assign_group_split(source_group, tid, excluded, args.sanity_ratio, args.holdout_ratio)

        tags = [str(t) for t in (meta.get('tags') or ['linux', 'shell'])]
        tasks.append(
            {
                'id': tid,
                'domain': args.domain,
                'taskFamily': str(meta.get('category') or 'system-administration'),
                'sourceGroup': source_group,
                'split': split,
                'prompt': inst_text,
                'sourceDir': str(ws_root),
                'verifierDir': str(ver_root),
                'verifierCommand': 'pytest -q /verifier/test_outputs.py',
                'sandbox': 'docker',
                'dockerImage': args.image,
                'containerWorkdir': '/app',
                'tags': tags,
            }
        )

    if args.explicit_smoke_splits and tasks:
        # Assign final surviving tasks after offline-incompatibility filtering so skipped tail tasks
        # never leave explicit smoke manifests without holdout/sanity splits.
        if tasks[-1]['split'] != 'holdout':
            tasks[-1]['split'] = 'holdout'
        if len(tasks) >= 2 and tasks[-2]['split'] == 'train':
            tasks[-2]['split'] = 'sanity'

    ensure_sanity_split(tasks, args.sanity_ratio)
    tasks = _audit_ingested_tasks(
        tasks,
        excluded,
        enabled=bool(getattr(args, 'audit_verifiers', True)),
        source_label=str(args.out),
    )
    out_path = Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(tasks, indent=2) + '\n', encoding='utf-8')
    counts = {s: sum(1 for t in tasks if t['split'] == s) for s in ('train', 'sanity', 'holdout')}
    print(
        f'Materialized {len(tasks)} tasks from {repo_id} into {out_path} ({counts})'
        + (f' [skipped {len(skipped_network)} live-network tasks: {", ".join(skipped_network[:5])}]' if skipped_network else '')
    )
    return 0


def cmd_from_jsonl(args: argparse.Namespace) -> int:
    in_path = Path(args.input).resolve()
    excluded, _ = load_held_exclusions(args.manifest)
    tasks: list[dict[str, Any]] = []
    with in_path.open('r', encoding='utf-8', newline='\n') as fh:
        for line in fh:
            if not line.strip():
                continue
            row = json.loads(line)
            task_id = str(row.get('id') or row.get('task_id') or row.get('taskId') or '')
            source_group = str(row.get('sourceGroup') or row.get('source_group') or row.get('repo') or task_id)
            row_ids = {
                str(x)
                for x in (
                    task_id,
                    source_group,
                    row.get('task_id'),
                    row.get('taskId'),
                    row.get('source_group'),
                    row.get('sourceGroup'),
                    *(row.get('source_groups') or ()),
                    *(row.get('sourceGroups') or ()),
                    *(row.get('source_ids') or ()),
                )
                if x
            }
            raw_split = row.get('split')
            explicit_split = str(raw_split).strip().lower() if raw_split is not None else ''
            if row_ids & excluded:
                split = 'holdout'
            elif explicit_split in ('train', 'sanity', 'holdout'):
                split = explicit_split
            elif explicit_split:
                # Fail-closed: any explicit non-train split (test, held, confirm, ctrl_val_pool, val, eval, etc.)
                # must NEVER be reassigned into train!
                split = 'holdout'
            else:
                split = assign_group_split(source_group, task_id, excluded, args.sanity_ratio, args.holdout_ratio)
            row['domain'] = row.get('domain') or args.domain
            row['sourceGroup'] = source_group
            row['split'] = split
            tasks.append(row)

    ensure_sanity_split(tasks, args.sanity_ratio)
    tasks = _audit_ingested_tasks(
        tasks,
        excluded,
        enabled=bool(getattr(args, 'audit_verifiers', True)),
        source_label=str(args.out),
    )
    out_path = Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(tasks, indent=2) + '\n', encoding='utf-8')
    counts = {s: sum(1 for t in tasks if t['split'] == s) for s in ('train', 'sanity', 'holdout')}
    print(f'Wrote {len(tasks)} tasks to {out_path} ({counts})')
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description='Ingest tasks and sync held exclusions for natlang evolve.')
    sub = parser.add_subparsers(dest='cmd', required=True)

    p_sync = sub.add_parser('sync-exclusions')
    p_sync.add_argument('--domain', required=True)
    p_sync.add_argument('--out', default='')
    p_sync.add_argument('--manifest', action='append', default=[])
    p_sync.set_defaults(func=cmd_sync_exclusions)

    p_harbor = sub.add_parser('from-harbor')
    p_harbor.add_argument('--harbor-dir', required=True)
    p_harbor.add_argument('--out', required=True)
    p_harbor.add_argument('--domain', default='software-engineering')
    p_harbor.add_argument('--task-family', default='harbor-cli')
    p_harbor.add_argument('--sandbox', choices=['git', 'docker'], default='docker')
    p_harbor.add_argument('--image', default='python:3.12-slim')
    p_harbor.add_argument('--verifier-command', default='')
    p_harbor.add_argument('--manifest', action='append', default=[])
    p_harbor.add_argument('--sanity-ratio', type=float, default=0.1)
    p_harbor.add_argument('--holdout-ratio', type=float, default=0.15)
    p_harbor.add_argument('--audit-verifiers', action=argparse.BooleanOptionalAction, default=True,
                          help='Run static verifier/spoiler admission gate on non-holdout ingested tasks '
                               '(default: on; --no-audit-verifiers opts out)')
    p_harbor.set_defaults(func=cmd_from_harbor)

    p_lego = sub.add_parser('from-hf-terminal-lego')
    p_lego.add_argument('--repo', default='PrimeIntellect/Terminal-Lego-15k')
    p_lego.add_argument('--staging-dir', required=True)
    p_lego.add_argument('--out', required=True)
    p_lego.add_argument('--domain', default='software-engineering')
    p_lego.add_argument('--image', default='natlang-swe-py312:latest')
    p_lego.add_argument('--offset', type=int, default=0)
    p_lego.add_argument('--stride', type=int, default=1, help='Step between task indices to sample broadly across the 15k dataset')
    p_lego.add_argument('--count', type=int, default=6)
    p_lego.add_argument(
        '--min-difficulty',
        choices=['easy', 'medium', 'hard'],
        default='easy',
        help='Filter Terminal-Lego tasks to at least this task.toml difficulty tier (breaks easy-task saturation).',
    )
    p_lego.add_argument(
        '--scan-count',
        type=int,
        default=0,
        help='Number of candidate task.toml indices to scan when --min-difficulty > easy (default: 4x --count).',
    )
    p_lego.add_argument('--explicit-smoke-splits', action='store_true')
    p_lego.add_argument(
        '--allow-external-network',
        action='store_true',
        help='Include tasks whose tests appear to require live external internet access.',
    )
    p_lego.add_argument('--manifest', action='append', default=[])
    p_lego.add_argument('--sanity-ratio', type=float, default=0.1)
    p_lego.add_argument('--holdout-ratio', type=float, default=0.15)
    p_lego.add_argument('--audit-verifiers', action=argparse.BooleanOptionalAction, default=True,
                        help='Run static verifier/spoiler admission gate on non-holdout ingested tasks '
                             '(default: on; --no-audit-verifiers opts out)')
    p_lego.set_defaults(func=cmd_from_hf_terminal_lego)

    p_jsonl = sub.add_parser('from-jsonl')
    p_jsonl.add_argument('--input', required=True)
    p_jsonl.add_argument('--out', required=True)
    p_jsonl.add_argument('--domain', default='software-engineering')
    p_jsonl.add_argument('--manifest', action='append', default=[])
    p_jsonl.add_argument('--sanity-ratio', type=float, default=0.1)
    p_jsonl.add_argument('--holdout-ratio', type=float, default=0.15)
    p_jsonl.add_argument('--audit-verifiers', action=argparse.BooleanOptionalAction, default=True,
                         help='Run static verifier/spoiler admission gate on non-holdout ingested tasks '
                              '(default: on; --no-audit-verifiers opts out)')
    p_jsonl.set_defaults(func=cmd_from_jsonl)

    args = parser.parse_args()
    return int(args.func(args))


if __name__ == '__main__':
    raise SystemExit(main())
