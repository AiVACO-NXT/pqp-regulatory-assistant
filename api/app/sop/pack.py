"""Knowledge packs: load one SOP type with everything it uses, and fingerprint it.

A pack is the SOP type's own files (drafting/sop/types/<id>/sop.yaml and procedure.json) plus the
shared files it names: question files, rule files, requirement files, sources, roles and glossary.
The fingerprint covers every one of those files and the engine version, so a draft records exactly
which content produced it, and a draft made from content that has since changed can be detected.
"""

import hashlib
import json
import re
from functools import cache
from pathlib import Path

import yaml

from app.corpus import REPO_ROOT

ENGINE_VERSION = "sop-engine/0.2"
PACKS = REPO_ROOT / "drafting" / "sop"
PROFILES = REPO_ROOT / "drafting" / "registers" / "sop-profiles.yaml"
TYPE_ID = re.compile(r"^[A-Z]{2}-\d{2}$")


class PackError(Exception):
    """The pack cannot be loaded (missing file, unknown id)."""


def _read(path: Path) -> tuple[object, str]:
    raw = path.read_bytes()
    data = json.loads(raw) if path.suffix == ".json" else yaml.safe_load(raw)
    return data, hashlib.sha256(raw).hexdigest()


def type_ids() -> list[str]:
    return sorted(p.name for p in (PACKS / "types").iterdir() if (p / "sop.yaml").is_file())


@cache
def load_pack(type_id: str) -> dict:
    if not TYPE_ID.match(type_id or "") or not (PACKS / "types" / type_id / "sop.yaml").is_file():
        raise PackError(f"No SOP type called {type_id!r}.")
    files: dict[str, str] = {}

    def read(rel: str):
        data, sha = _read(PACKS / rel)
        files[rel] = sha
        return data

    sop = read(f"types/{type_id}/sop.yaml")
    procedure = read(f"types/{type_id}/{sop['procedure']}")
    questions = [q for name in sop["questions"] for q in read(f"questions/{name}.yaml")["questions"]]
    tables = [t for name in sop["rules"] for t in read(f"rules/{name}.yaml")["tables"]]
    requirements = {r["id"]: r for name in sop["requirements"] for r in read(f"requirements/{name}.yaml")["requirements"]}
    sources = read("requirements/sources.yaml")["sources"]
    roles = read("catalogue/roles.yaml")["roles"]
    glossary = {t["term"]: t for t in read("catalogue/glossary.yaml")["terms"]}
    digest = hashlib.sha256(ENGINE_VERSION.encode())
    for rel in sorted(files):
        digest.update(f"\n{rel}:{files[rel]}".encode())
    return {"id": type_id, "sop": sop, "procedure": procedure, "questions": questions, "tables": tables,
            "requirements": requirements, "sources": sources, "roles": roles, "glossary": glossary,
            "files": files, "sha256": digest.hexdigest(), "engine": ENGINE_VERSION}


@cache
def load_profiles() -> dict:
    return yaml.safe_load(PROFILES.read_text())


def client_profile(client_id: str) -> dict:
    return load_profiles()["profiles"].get(client_id, {})


def summary(pack: dict) -> dict:
    sop = pack["sop"]
    return {"id": pack["id"], "title": sop["title"], "version": sop["version"], "status": sop["status"],
            "archetype": sop["archetype"], "summary": " ".join(sop["summary"].split()),
            "notice": " ".join(sop["notice"].split()), "sha256": pack["sha256"]}


def summaries() -> list[dict]:
    return [summary(load_pack(t)) for t in type_ids()]
