"""What the API serves for audits. Records nothing and calls no model; only PQP staff who draft documents."""

import base64
import binascii
import re

import psycopg

from app import drafting
from datetime import date

from app.audits import checklist, plan, programme, report, scope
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


DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def programme_template(conn: psycopg.Connection, persona_id: str, *, client_id: str, start: str, site_type: str) -> tuple[str, bytes]:
    _drafter(conn, persona_id)
    try:
        first = date.fromisoformat(start) if start else None
    except ValueError as e:
        raise DraftRefused("invalid", "The start date is not a date.") from e
    name, sites = programme.register_sites(client_id) if client_id else ("", [])
    data = programme.template(client=name, start=first, sites=sites, site_type=site_type or None)
    stem = re.sub(r"[^\w .-]+", "", name or "Audit").strip()[:50]
    return f"{stem} audit programme inputs.xlsx", data


def programme_file(conn: psycopg.Connection, persona_id: str, content_base64: str) -> tuple[str, bytes, dict]:
    _drafter(conn, persona_id)
    try:
        data = base64.b64decode(content_base64, validate=True)
    except (binascii.Error, ValueError) as e:
        raise DraftRefused("invalid", "The file could not be read.") from e
    try:
        p = programme.schedule(programme.read(data))
    except WorkbookRefused as e:
        raise DraftRefused("invalid", str(e)) from e
    except programme.ProgrammeRefused as e:
        raise DraftRefused("not_ready", "The programme inputs are not complete.", e.problems) from e
    name, z = programme.bundle(p)
    return name, z, {"audits": p["in_year"], "days": p["days"], "overdue": p["overdue"]}


def plan_file(conn: psycopg.Connection, persona_id: str, *, site_type: str, markets: list[str], areas: list[str],
              qp_certification: bool, client: str, auditee: str, site: str, reference: str, start: str, end: str, mode: str,
              lead: str, auditors: str, contact: str) -> tuple[str, bytes]:
    _drafter(conn, persona_id)
    try:
        first, last = date.fromisoformat(start), date.fromisoformat(end or start)
    except ValueError as e:
        raise DraftRefused("invalid", "Give the first and last audit days.") from e
    if last < first or (last - first).days > 9:
        raise DraftRefused("invalid", "The last audit day must be on or after the first, and within ten days of it.")
    try:
        content = scope.build(site_type, markets, areas or None, qp_certification=qp_certification)
    except scope.ScopeError as e:
        raise DraftRefused("invalid", str(e)) from e
    data = plan.plan_docx(content, auditee=auditee, site=site, client=client, reference=reference, start=first, end=last,
                          mode=mode or "Onsite", lead=lead, auditors=auditors, contact=contact)
    stem = re.sub(r"[^\w .()-]+", "", reference or auditee or content["site_type_title"]).strip()[:60] or "audit"
    return f"{stem} audit plan.docx", data
