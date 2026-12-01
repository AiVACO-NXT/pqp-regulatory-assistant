"""What the API serves for audits. Records nothing and calls no model; only PQP staff who draft documents."""

import base64
import binascii
import re

import psycopg

from app import drafting
from app.audits import checklist, report, scope
from app.drafting import DraftRefused
from app.sow_workbook import WorkbookRefused

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _drafter(conn: psycopg.Connection, persona_id: str) -> drafting.Persona:
    p = drafting.persona(conn, persona_id)
    if not drafting.may_draft(p):
        raise DraftRefused("not_allowed", "Audit documents are drafted by PQP consultants and QA staff.")
    return p


def options(conn: psycopg.Connection, persona_id: str) -> dict:
    _drafter(conn, persona_id)
    cfg = scope.config()
    clients = [{"id": cid, "name": c["legal_name"], "sites": c.get("sites") or []}
               for cid, c in drafting.load_register()["clients"].items()]
    return {"site_types": [{"id": s["id"], "title": s["title"], "areas": s["areas"]} for s in cfg["site_types"]],
            "areas": [{"id": a["id"], "title": a["title"]} for a in cfg["areas"]],
            "markets": list(scope.MARKETS), "grades": [{"id": g["id"], "label": g["label"]} for g in cfg["grades"]],
            "clients": clients, "status": cfg["status"], "notice": " ".join(cfg["notice"].split())}


def checklist_file(conn: psycopg.Connection, persona_id: str, *, site_type: str, markets: list[str], areas: list[str],
                   qp_certification: bool, client: str, auditee: str, site: str, reference: str) -> tuple[str, bytes]:
    _drafter(conn, persona_id)
    try:
        content = scope.build(site_type, markets, areas or None, qp_certification=qp_certification)
    except scope.ScopeError as e:
        raise DraftRefused("invalid", str(e)) from e
    data = checklist.build(content, client=client, auditee=auditee, site=site, reference=reference)
    stem = re.sub(r"[^\w .()-]+", "", reference or auditee or content["site_type_title"]).strip()[:60] or "audit"
    return f"{stem} audit checklist.xlsx", data


def report_file(conn: psycopg.Connection, persona_id: str, content_base64: str) -> tuple[str, bytes, dict]:
    _drafter(conn, persona_id)
    try:
        data = base64.b64decode(content_base64, validate=True)
    except (binascii.Error, ValueError) as e:
        raise DraftRefused("invalid", "The file could not be read.") from e
    try:
        assembled = report.assemble(checklist.read(data))
    except WorkbookRefused as e:
        raise DraftRefused("invalid", str(e)) from e
    except report.ReportRefused as e:
        raise DraftRefused("not_ready", "The checklist is not ready for a report.", e.problems) from e
    name, z = report.bundle(assembled)
    summary = {"observations": len(assembled["observations"]), "worst": assembled["worst"]}
    return name, z, summary
