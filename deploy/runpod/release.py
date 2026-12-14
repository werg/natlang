"""Role-aware immutable deployment release contract (no executable flags from a manifest)."""
from pathlib import Path
import re

# Component paths are fixed inside the release, never shell arguments supplied by callers.
COMPONENTS = {
    "compiler": ("compiler/state.pt", "file", {"compiler"}),
    "scoped_kb": ("knowledge/scoped.sqlite", "file", {"compiler"}),
    "admission": ("knowledge/admission.jsonl", "file", {"compiler"}),
    "seed_kb": ("knowledge/seed.sqlite", "file", {"compiler"}),
    "query_projector": ("compiler/query-projector.pt", "file", {"compiler"}),
    "shared_basis": ("compiler/shared-basis.safetensors", "file", {"inference"}),
    "decision_head": ("decision", "directory", {"inference", "vision", "native"}),
    "adapter_release": ("default-adapter", "directory", {"inference", "vision"}),
    "prompt_states": ("client/prompt-states", "directory", {"client"}),
    "programs": ("client/programs", "directory", {"client"}),
    "vision_bridge": ("vision/bridge.pt", "file", {"vision"}),
    "vision_base": ("vision/base", "directory", {"vision"}),
    "writer_snapshot": ("compiler/writer-snapshot", "directory", {"compiler"}),
}
ROLES = {"inference", "compiler", "vision", "native", "client", "integrated", "author"}
FULL_REQUIRED = {"compiler", "scoped_kb", "admission", "seed_kb", "query_projector",
                 "shared_basis", "decision_head", "prompt_states"}

def component_files(name, source):
    dest, kind, _ = COMPONENTS[name]
    source = Path(source)
    if kind == "file":
        if not source.is_file():
            raise ValueError(f"{name} requires a file")
        if name in {"scoped_kb", "seed_kb"} and any(Path(str(source)+suffix).exists() for suffix in ("-wal", "-shm", "-journal")):
            raise ValueError("publish a coherent closed SQLite backup, not a live database")
        return [(dest, source)]
    if not source.is_dir():
        raise ValueError(f"{name} requires a directory")
    if name == "writer_snapshot":
        if not re.fullmatch(r"[a-f0-9]{40}", source.name):
            raise ValueError("PPLX writer snapshot must be named by its exact HF commit")
        dest += "/" + source.name
    files = [(str(Path(dest)/p.relative_to(source)), p) for p in sorted(source.rglob("*"))
             if p.is_file() and ".git" not in p.relative_to(source).parts]
    if not files:
        raise ValueError(f"empty component: {name}")
    return files

def bound(path, seen, kind):
    return path in seen if kind == "file" else any(p.startswith(path + "/") for p in seen)

def validate(manifest, seen):
    """Validate all paths and feature dependencies, even when staging just one role."""
    if manifest["schema"] not in ("natlang.runpod.release/1", "natlang.runpod.release/2"):
        raise ValueError("unsupported release schema")
    if manifest["checkpoint"] not in seen or not bound(manifest["base"], seen, "directory"):
        raise ValueError("release must bind checkpoint and base snapshot")
    if manifest["schema"].endswith("/1"):
        return
    parts = manifest.get("components", {})
    if not isinstance(parts, dict):
        raise ValueError("components must be a mapping")
    for name, path in parts.items():
        if name not in COMPONENTS or path != COMPONENTS[name][0] or not bound(path, seen, COMPONENTS[name][1]):
            raise ValueError(f"unbound or unknown component: {name}")
    if ("scoped_kb" in parts) != ("admission" in parts):
        raise ValueError("scoped KB and held-admission rows must be published together")
    if any(n in parts for n in ("scoped_kb", "seed_kb", "query_projector", "shared_basis", "writer_snapshot")) and "compiler" not in parts:
        raise ValueError("knowledge and shared basis require a compiler checkpoint")
    if ("vision_bridge" in parts) != ("vision_base" in parts):
        raise ValueError("vision bridge and exact vision base must be published together")
    if manifest.get("require_full") and not FULL_REQUIRED <= parts.keys():
        raise ValueError("full release lacks: " + ", ".join(sorted(FULL_REQUIRED - parts.keys())))
    for name, marker in (("decision_head", "decision_head.json"), ("prompt_states", "result.json"),
                         ("adapter_release", "result.json")):
        if name in parts and parts[name] + "/" + marker not in seen:
            raise ValueError(f"{name} missing {marker}")
    if "writer_snapshot" in parts:
        prefix = parts["writer_snapshot"] + "/"
        revisions = {p[len(prefix):].split("/")[0] for p in seen if p.startswith(prefix)}
        if len(revisions) != 1 or not re.fullmatch(r"[a-f0-9]{40}", next(iter(revisions))):
            raise ValueError("writer snapshot needs exactly one pinned revision")
        revision = next(iter(revisions))
        for path in ("config.json", "1_Dense/config.json", "1_Dense/model.safetensors"):
            if prefix + revision + "/" + path not in seen:
                raise ValueError("writer snapshot is missing " + path)
    identity = manifest.get("source", {})
    if not isinstance(identity, dict) or set(identity) != {"natlang", "sglang", "hindsight"}:
        raise ValueError("release requires all three source pins")
    for sha in identity.values():
        if not isinstance(sha, str) or not re.fullmatch(r"[a-f0-9]{40}", sha):
            raise ValueError("source revisions must be full commit SHAs")

def selected(manifest, path, role):
    if role == "all":
        return True
    if role == "integrated":
        return selected(manifest, path, "inference") or selected(manifest, path, "compiler")
    if role == "author":
        return selected(manifest, path, "compiler")
    if role not in ROLES:
        raise ValueError("unknown deployment role")
    if role != "client" and (path == manifest["checkpoint"] or path.startswith(manifest["base"] + "/")):
        return True
    return any(role in COMPONENTS[name][2] and
               (path == dest or path.startswith(dest + "/"))
               for name, dest in manifest.get("components", {}).items())

def source_identity(manifest, image_identity):
    if manifest["schema"].endswith("/2") and manifest["source"] != image_identity:
        raise ValueError("release source pins do not match the image")
