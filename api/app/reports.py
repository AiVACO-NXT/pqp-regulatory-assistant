"""Status reports: what PQP tells a client about one engagement over a period, sent to the client's contacts.

A report starts as a draft built from the engagement's own records: the hours used in the period and to date
against the hours each statement-of-work task was given, the tasks finished in the period, the deliverables coming
next and the updates published to the client. PQP writes the summary, the next steps, the risks and issues and
what it needs from the client, and chooses the overall status. Sending numbers the report within the engagement and
freezes it exactly as the client receives it, with the SHA-256 of its content in the audit trail: later time
entries or edits never change a sent report. Each contact sees their client's reports in the client area; PQP sees
when each recipient first opened and acknowledged theirs. A sent report can be withdrawn with a reason (it stays on
record, marked withdrawn, so the client knows why); a draft can be discarded. A report never holds money, subtasks,
notes, time entries or who booked which hours.
"""

import hashlib
import io
import json
import re
from datetime import UTC, date, datetime, timedelta

import psycopg
from psycopg.types.json import Jsonb

from app import drafting
from app.audit import append_event
from app.client_area import Contact
from app.engagements import EngagementRefused, _check_runs, _dates, _hidden_test, _receipt, _runner, _staff, may_run, may_see

OVERALL = {"on_track": "On track", "at_risk": "At risk", "off_track": "Off track"}
TEXTS = {"summary": 6000, "next_steps": 4000, "risks": 4000, "client_actions": 4000}
TEXT_LABEL = {"summary": "The summary", "next_steps": "The next steps", "risks": "Risks and issues",
              "client_actions": "What PQP needs from the client"}
NEARING, ACTION = 75, 90       # as the engagement's own health: nearing the limit, action needed
COMING_NEXT = 5
REASON_MAX = 500
COMMENT_MAX = 2000
TASK_LABEL = {"not_started": "Not started", "in_progress": "In progress", "done": "Done"}


def _short(title: str | None) -> str:
    return (title or "").split(",")[0].strip()


def _iso(value) -> str | None:
    return value.isoformat() if value is not None else None


# --- the engagement a report is about -----------------------------------------------------------------------------

ENGAGEMENT_SQL = """SELECT id, tenant_id, client_id, client_name, title, sow_number, start_date, status, sample, created_by
                      FROM engagements WHERE id = %s AND tenant_id = %s"""
ENGAGEMENT_KEYS = ("id", "tenant_id", "client_id", "client_name", "title", "sow_number", "start_date", "status",
                   "sample", "created_by")


def _engagement(conn: psycopg.Connection, p: drafting.Persona, engagement_id: int, *, run: bool = False,
                lock: bool = False) -> dict:
    row = conn.execute(ENGAGEMENT_SQL + (" FOR UPDATE" if lock else ""), (engagement_id, p.tenant_id)).fetchone()
    if row is None or _hidden_test(conn, p, row[9]) or not may_see(conn, p, row[2]):
        raise EngagementRefused(404, "No engagement with this number is visible to you.")
    if run:
        _check_runs(conn, p, engagement_id)
    return dict(zip(ENGAGEMENT_KEYS, row, strict=True))


def _health(pct: float) -> str:
    return "action" if pct >= ACTION else "nearing" if pct >= NEARING else "ok"


SUGGESTED = {"ok": "on_track", "nearing": "at_risk", "action": "off_track"}


def compute(conn: psycopg.Connection, eng: dict, start: date, end: date) -> dict:
    """The part of a report that comes from the engagement's records, for the period from start to end."""
    eid = eng["id"]
    to_date = {tid: float(h) for tid, h in conn.execute(
        """SELECT task_id, sum(hours) FROM engagement_time WHERE engagement_id = %s AND voided_at IS NULL
              AND work_date <= %s GROUP BY task_id""", (eid, end))}
    in_period = {tid: float(h) for tid, h in conn.execute(
        """SELECT task_id, sum(hours) FROM engagement_time WHERE engagement_id = %s AND voided_at IS NULL
              AND work_date BETWEEN %s AND %s GROUP BY task_id""", (eid, start, end))}
    phases: list[dict] = []
    tasks: list[dict] = []
    for number, (tid, phase_id, phase, start_week, weeks, name, deliverable, hours, status, changed_at) in enumerate(
            conn.execute("""SELECT id, phase_id, phase, phase_start_week, phase_weeks, name, deliverable, allocated_hours,
                                   status, status_changed_at
                              FROM engagement_tasks WHERE engagement_id = %s ORDER BY position""", (eid,)), start=1):
        if not phases or phases[-1]["id"] != phase_id:
            first, last = _dates(eng["start_date"], start_week, weeks)
            phases.append({"id": phase_id, "name": phase, "start": first, "end": last, "allocated_hours": 0.0,
                           "used_to_date": 0.0, "used_in_period": 0.0, "tasks": []})
        ph = phases[-1]
        task = {"number": number, "name": name, "deliverable": deliverable, "status": status,
                "allocated_hours": float(hours), "used_to_date": round(to_date.get(tid, 0.0), 2),
                "used_in_period": round(in_period.get(tid, 0.0), 2),
                "done_on": changed_at.date().isoformat() if status == "done" and changed_at else None}
        ph["tasks"].append(task)
        tasks.append(task | {"phase": phase, "due": ph["end"]})
        for key in ("allocated_hours", "used_to_date", "used_in_period"):
            ph[key] = round(ph[key] + task[key], 2)
    allocated = round(sum(t["allocated_hours"] for t in tasks), 2)
    used = round(sum(t["used_to_date"] for t in tasks), 2)
    pct = round(used / allocated * 100) if allocated else 0
    first_day, last_day = start.isoformat(), end.isoformat()
    completed = [{k: t[k] for k in ("number", "name", "deliverable", "done_on")}
                 for t in tasks if t["done_on"] and first_day <= t["done_on"] <= last_day]
    coming = [{k: t[k] for k in ("number", "name", "deliverable", "phase", "due", "status")}
              for t in tasks if t["status"] != "done"][:COMING_NEXT]
    updates = [{"body": body, "author_name": name, "created_at": at.isoformat()} for body, name, at in conn.execute(
        """SELECT c.body, u.name, c.created_at FROM engagement_client_updates c JOIN users u ON u.id = c.author
            WHERE c.engagement_id = %s AND c.withdrawn_at IS NULL AND c.created_at >= %s AND c.created_at < %s
            ORDER BY c.created_at, c.id""", (eid, start, end + timedelta(days=1)))]
    team: dict[str, list[str]] = {}
    for role_name, user_name in conn.execute(
            """SELECT m.role_name, u.name FROM engagement_team m JOIN users u ON u.id = m.user_id
                WHERE m.engagement_id = %s ORDER BY m.allocated_hours DESC, m.role_code""", (eid,)):
        team.setdefault(user_name, []).append(role_name)
    return {
        "client_name": eng["client_name"],
        "engagement": {"id": eid, "title": eng["title"], "sow_number": None if eng["sample"] else eng["sow_number"],
                       "sample": eng["sample"], "status": eng["status"], "start_date": _iso(eng["start_date"]),
                       "end_date": phases[-1]["end"] if phases else None},
        "period": {"start": first_day, "end": last_day},
        "hours": {"allocated": allocated, "used_to_date": used,
                  "used_in_period": round(sum(t["used_in_period"] for t in tasks), 2),
                  "remaining": round(max(0.0, allocated - used), 2), "over": round(max(0.0, used - allocated), 2),
                  "pct": pct, "health": _health(pct)},
        "progress": {"tasks": len(tasks), "done": sum(t["status"] == "done" for t in tasks),
                     "in_progress": sum(t["status"] == "in_progress" for t in tasks), "done_in_period": len(completed)},
        "phases": phases, "completed": completed, "coming_next": coming, "updates": updates,
        "team": [{"name": n, "roles": r} for n, r in team.items()],
    }


# --- reports, as PQP writes and sends them ----------------------------------------------------------------------

REPORT_SQL = """
SELECT r.id, r.engagement_id, r.number, r.period_start, r.period_end, r.overall, r.summary, r.next_steps, r.risks,
       r.client_actions, r.content, r.content_sha256, r.created_by, cu.name, cu.title, r.created_at, ch.name,
       r.changed_at, su.name, r.sent_at, wu.name, r.withdrawn_at, r.withdraw_reason
  FROM engagement_reports r JOIN users cu ON cu.id = r.created_by
  LEFT JOIN users ch ON ch.id = r.changed_by LEFT JOIN users su ON su.id = r.sent_by
  LEFT JOIN users wu ON wu.id = r.withdrawn_by
"""
REPORT_KEYS = ("id", "engagement_id", "number", "period_start", "period_end", "overall", "summary", "next_steps",
               "risks", "client_actions", "content", "content_sha256", "created_by", "created_by_name",
               "created_by_title", "created_at", "changed_by_name", "changed_at", "sent_by_name", "sent_at",
               "withdrawn_by_name", "withdrawn_at", "withdraw_reason")


def _report(row: tuple) -> dict:
    r = dict(zip(REPORT_KEYS, row, strict=True))
    for key in ("period_start", "period_end", "created_at", "changed_at", "sent_at", "withdrawn_at"):
        r[key] = _iso(r[key])
    r["status"] = "withdrawn" if r["withdrawn_at"] else "sent" if r["sent_at"] else "draft"
    return r


def _recipients(conn: psycopg.Connection, report_ids: list[int]) -> dict[int, list[dict]]:
    out: dict[int, list[dict]] = {}
    for rid, cid, name, email, title, opened, acknowledged, comment in conn.execute(
            """SELECT x.report_id, c.id, c.name, c.email, c.job_title, x.first_opened_at, x.acknowledged_at, x.comment
                 FROM engagement_report_recipients x JOIN client_contacts c ON c.id = x.contact_id
                WHERE x.report_id = ANY (%s) ORDER BY c.name""", (report_ids,)):
        out.setdefault(rid, []).append({"contact_id": cid, "name": name, "email": email, "job_title": title,
                                        "opened_at": _iso(opened), "acknowledged_at": _iso(acknowledged),
                                        "comment": comment})
    return out


SUMMARY_KEYS = ("id", "engagement_id", "number", "status", "period_start", "period_end", "overall", "created_by_name",
                "created_at", "changed_at", "sent_by_name", "sent_at", "withdrawn_at", "withdraw_reason")


def listing(conn: psycopg.Connection, engagement_ids: list[int], limit: int | None = None) -> list[dict]:
    """Reports of one or more engagements, the open draft first, then the newest sent, with each recipient's
    receipt (PQP's view)."""
    if not engagement_ids:
        return []
    rows = [_report(r) for r in conn.execute(
        REPORT_SQL + " WHERE r.engagement_id = ANY (%s) ORDER BY r.sent_at IS NOT NULL, r.sent_at DESC, r.id DESC"
        + (" LIMIT %s" if limit else ""), (engagement_ids, limit) if limit else (engagement_ids,))]
    recipients = _recipients(conn, [r["id"] for r in rows])
    return [{k: r[k] for k in SUMMARY_KEYS} | {"recipients": recipients.get(r["id"], [])} for r in rows]


def _texts(r: dict) -> dict:
    return {k: r[k] for k in TEXTS} | {"overall": r["overall"]}


def _draft_content(conn: psycopg.Connection, eng: dict, r: dict) -> dict:
    return compute(conn, eng, date.fromisoformat(r["period_start"]), date.fromisoformat(r["period_end"])) | _texts(r) | {
        "number": None, "prepared_by": {"name": r["created_by_name"], "title": _short(r["created_by_title"])},
        "sent_at": None, "sent_by": None, "recipients": []}


def get(conn: psycopg.Connection, persona_id: str, engagement_id: int, report_id: int) -> dict | None:
    """One report as PQP sees it: a draft built afresh from the records, or a sent one exactly as it was sent,
    with each recipient's receipt and, for a draft, the contacts it can go to."""
    p = _staff(conn, persona_id)
    eng = _engagement(conn, p, engagement_id)
    row = conn.execute(REPORT_SQL + " WHERE r.id = %s AND r.engagement_id = %s", (report_id, engagement_id)).fetchone()
    if row is None:
        return None
    r = _report(row)
    can_edit = drafting.may_draft(p) and may_run(conn, p, eng["client_id"])
    draft = r["status"] == "draft"
    content = _draft_content(conn, eng, r) if draft else r["content"]
    contacts = [{"id": i, "name": n, "email": e, "job_title": t} for i, n, e, t in conn.execute(
        """SELECT id, name, email, job_title FROM client_contacts
            WHERE tenant_id = %s AND client_id = %s AND deactivated_at IS NULL ORDER BY name""",
        (p.tenant_id, eng["client_id"]))] if draft and can_edit else []
    return {k: v for k, v in r.items() if k not in ("content", "created_by_title")} | {
        "content": content, "recipients": _recipients(conn, [report_id]).get(report_id, []), "contacts": contacts,
        "can_edit": can_edit, "suggested_overall": SUGGESTED[content["hours"]["health"]],
        "engagement": {"id": eng["id"], "title": eng["title"], "client": eng["client_id"],
                       "client_name": eng["client_name"], "status": eng["status"], "sample": eng["sample"]}}


def create(conn: psycopg.Connection, persona_id: str, engagement_id: int, today: date | None = None) -> dict:
    """Start a draft for the next period, or open the draft already started. The period runs from the day after the
    last report sent (or the engagement's start) to today. Caller commits."""
    p = _runner(conn, persona_id)
    eng = _engagement(conn, p, engagement_id, run=True, lock=True)
    existing = conn.execute("SELECT id FROM engagement_reports WHERE engagement_id = %s AND sent_at IS NULL",
                            (engagement_id,)).fetchone()
    if existing:
        return {"id": existing[0], "existing": True}
    end = today or date.today()
    last = conn.execute("""SELECT max(period_end) FROM engagement_reports
                            WHERE engagement_id = %s AND sent_at IS NOT NULL AND withdrawn_at IS NULL""",
                        (engagement_id,)).fetchone()[0]
    if last:
        start = last + timedelta(days=1)
    else:
        first_time = conn.execute("SELECT min(work_date) FROM engagement_time WHERE engagement_id = %s AND voided_at IS NULL",
                                  (engagement_id,)).fetchone()[0]
        start = min(d for d in (eng["start_date"], first_time, end) if d)
    start = min(start, end)
    overall = SUGGESTED[compute(conn, eng, start, end)["hours"]["health"]]
    rid = conn.execute("""INSERT INTO engagement_reports (engagement_id, period_start, period_end, overall, created_by)
                          VALUES (%s, %s, %s, %s, %s) RETURNING id""",
                       (engagement_id, start, end, overall, p.id)).fetchone()[0]
    return {"id": rid, "existing": False}


def _draft_for_update(conn: psycopg.Connection, engagement_id: int, report_id: int) -> tuple:
    row = conn.execute("""SELECT period_start, period_end, sent_at FROM engagement_reports
                           WHERE id = %s AND engagement_id = %s FOR UPDATE""", (report_id, engagement_id)).fetchone()
    if row is None:
        raise EngagementRefused(404, "This engagement has no such report.")
    if row[2] is not None:
        raise EngagementRefused(409, "This report has been sent, so it can no longer change. To correct it, withdraw it "
                                     "and send a new one.")
    return row


def update(conn: psycopg.Connection, persona_id: str, engagement_id: int, report_id: int, changes: dict,
           today: date | None = None) -> dict:
    """Change a draft's period, overall status or text: only the fields given. Caller commits."""
    p = _runner(conn, persona_id)
    _engagement(conn, p, engagement_id, run=True)
    start, end, _ = _draft_for_update(conn, engagement_id, report_id)
    sets: dict = {}
    for key, value in changes.items():
        if key in TEXTS:
            text = (value or "").strip()
            if len(text) > TEXTS[key]:
                raise EngagementRefused(422, f"{TEXT_LABEL[key]} is too long: keep it under {TEXTS[key]} characters.")
            sets[key] = text
        elif key == "overall":
            if value not in OVERALL:
                raise EngagementRefused(422, "Choose on track, at risk or off track.")
            sets[key] = value
        elif key in ("period_start", "period_end"):
            if not isinstance(value, date):
                raise EngagementRefused(422, "Give both dates of the period.")
            sets[key] = value
        else:
            raise EngagementRefused(422, f"A report has no field called {key}.")
    start, end = sets.get("period_start", start), sets.get("period_end", end)
    if end < start:
        raise EngagementRefused(422, "The period ends before it starts.")
    if end > (today or date.today()):
        raise EngagementRefused(422, "The period cannot end after today.")
    if sets:
        columns = ", ".join(f"{k} = %s" for k in sets)
        conn.execute(f"UPDATE engagement_reports SET {columns}, changed_by = %s, changed_at = now() WHERE id = %s",
                     (*sets.values(), p.id, report_id))
    return {"id": report_id, "changed": sorted(sets)}


def _digest(content: dict) -> str:
    return hashlib.sha256(json.dumps(content, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def send(conn: psycopg.Connection, persona_id: str, engagement_id: int, report_id: int, contact_ids: list[int]) -> dict:
    """Number the draft, freeze it as the client receives it and deliver it to the contacts chosen. Recorded in the
    audit trail with the SHA-256 of what was sent. Caller commits."""
    p = _runner(conn, persona_id)
    eng = _engagement(conn, p, engagement_id, run=True, lock=True)
    _draft_for_update(conn, engagement_id, report_id)
    r = _report(conn.execute(REPORT_SQL + " WHERE r.id = %s", (report_id,)).fetchone())
    if not r["summary"].strip():
        raise EngagementRefused(422, "Write the summary first: it is what the client reads first.")
    ids = sorted({int(i) for i in contact_ids})
    if not ids:
        raise EngagementRefused(422, "Choose at least one contact to send the report to.")
    chosen = conn.execute("""SELECT id, name, email, job_title FROM client_contacts
                              WHERE id = ANY (%s) AND tenant_id = %s AND client_id = %s AND deactivated_at IS NULL
                              ORDER BY name""", (ids, p.tenant_id, eng["client_id"])).fetchall()
    if len(chosen) != len(ids):
        raise EngagementRefused(422, "A report goes only to this client's active contacts.")
    number = conn.execute("SELECT coalesce(max(number), 0) + 1 FROM engagement_reports WHERE engagement_id = %s",
                          (engagement_id,)).fetchone()[0]
    sent_at = datetime.now(UTC)
    content = _draft_content(conn, eng, r) | {
        "number": number, "sent_at": sent_at.isoformat(), "sent_by": {"name": p.name, "title": _short(p.title)},
        "recipients": [{"name": n, "job_title": t} for _, n, _, t in chosen]}
    digest = _digest(content)
    conn.execute("""UPDATE engagement_reports SET number = %s, content = %s, content_sha256 = %s, sent_by = %s, sent_at = %s
                     WHERE id = %s""", (number, Jsonb(content), digest, p.id, sent_at, report_id))
    for cid, *_ in chosen:
        conn.execute("INSERT INTO engagement_report_recipients (report_id, contact_id) VALUES (%s, %s)", (report_id, cid))
    out = {"id": report_id, "number": number, "content_sha256": digest,
           "recipients": [{"contact_id": cid, "name": n, "email": e} for cid, n, e, _ in chosen]}
    if eng["sample"]:   # a sample: nothing in it happened, so nothing is recorded
        return out
    recorded = append_event(conn, f"user:{p.id}", "engagement_report_sent", {
        "engagement_id": engagement_id, "report_id": report_id, "number": number, "client": eng["client_id"],
        "period": content["period"], "overall": r["overall"], "recipients": out["recipients"], "content_sha256": digest})
    return out | {"receipt": _receipt(recorded)}


def withdraw(conn: psycopg.Connection, persona_id: str, engagement_id: int, report_id: int, reason: str) -> dict:
    """Withdraw a sent report: it stays on record and in the client area, marked withdrawn with the reason.
    Caller commits."""
    p = _runner(conn, persona_id)
    eng = _engagement(conn, p, engagement_id, run=True)
    reason = " ".join((reason or "").split())[:REASON_MAX]
    if not reason:
        raise EngagementRefused(422, "Say why the report is withdrawn: the client sees the reason.")
    row = conn.execute("""SELECT sent_at, withdrawn_at, number FROM engagement_reports
                           WHERE id = %s AND engagement_id = %s FOR UPDATE""", (report_id, engagement_id)).fetchone()
    if row is None:
        raise EngagementRefused(404, "This engagement has no such report.")
    if row[0] is None:
        raise EngagementRefused(409, "This report is a draft: discard it instead.")
    if row[1] is not None:
        raise EngagementRefused(409, "This report is already withdrawn.")
    conn.execute("""UPDATE engagement_reports SET withdrawn_by = %s, withdrawn_at = now(), withdraw_reason = %s
                     WHERE id = %s""", (p.id, reason, report_id))
    out = {"id": report_id, "withdrawn": True}
    if eng["sample"]:
        return out
    recorded = append_event(conn, f"user:{p.id}", "engagement_report_withdrawn", {
        "engagement_id": engagement_id, "report_id": report_id, "number": row[2], "reason": reason})
    return out | {"receipt": _receipt(recorded)}


def discard(conn: psycopg.Connection, persona_id: str, engagement_id: int, report_id: int) -> dict:
    """Throw away a draft that was never sent. Caller commits."""
    p = _runner(conn, persona_id)
    _engagement(conn, p, engagement_id, run=True)
    row = conn.execute("SELECT sent_at FROM engagement_reports WHERE id = %s AND engagement_id = %s FOR UPDATE",
                       (report_id, engagement_id)).fetchone()
    if row is None:
        raise EngagementRefused(404, "This engagement has no such report.")
    if row[0] is not None:
        raise EngagementRefused(409, "A sent report stays on record: withdraw it instead.")
    conn.execute("DELETE FROM engagement_reports WHERE id = %s", (report_id,))
    return {"id": report_id, "discarded": True}


# --- reports, as the client's contacts receive them -------------------------------------------------------------

CLIENT_SQL = """
SELECT r.id, r.engagement_id, e.title, r.number, r.period_start, r.period_end, r.overall, r.sent_at, r.withdrawn_at,
       r.withdraw_reason, x.contact_id IS NOT NULL, x.first_opened_at, x.acknowledged_at, e.sample
  FROM engagement_reports r JOIN engagements e ON e.id = r.engagement_id JOIN users u ON u.id = e.created_by
  LEFT JOIN engagement_report_recipients x ON x.report_id = r.id AND x.contact_id = %(c)s
 WHERE e.tenant_id = %(t)s AND e.client_id = %(client)s AND NOT u.is_test AND r.sent_at IS NOT NULL
"""


def _client_params(c: Contact, **more) -> dict:
    return {"c": c.id, "t": c.tenant_id, "client": c.client_id} | more


def _client_summary(row: tuple) -> dict:
    rid, eid, title, number, start, end, overall, sent_at, withdrawn_at, reason, to_me, opened, acknowledged, _ = row
    return {"id": rid, "engagement_id": eid, "engagement_title": title, "number": number, "period_start": _iso(start),
            "period_end": _iso(end), "overall": overall, "sent_at": _iso(sent_at), "withdrawn_at": _iso(withdrawn_at),
            "withdraw_reason": reason, "to_me": to_me, "opened_at": _iso(opened), "acknowledged_at": _iso(acknowledged),
            "new": bool(to_me and opened is None and withdrawn_at is None)}


def for_contact(conn: psycopg.Connection, c: Contact, engagement_id: int | None = None) -> list[dict]:
    """Every report sent about the contact's client (or one engagement), newest first, marked new when it was sent to
    them and they have not opened it."""
    sql = CLIENT_SQL + (" AND r.engagement_id = %(e)s" if engagement_id else "") + " ORDER BY r.sent_at DESC, r.id DESC"
    return [_client_summary(r) for r in conn.execute(sql, _client_params(c, e=engagement_id))]


def unread(conn: psycopg.Connection, c: Contact) -> int:
    return sum(r["new"] for r in for_contact(conn, c))


def for_client(conn: psycopg.Connection, c: Contact, report_id: int) -> dict | None:
    """One report as the contact receives it. The first time a recipient opens it is recorded. Caller commits."""
    row = conn.execute(CLIENT_SQL + " AND r.id = %(r)s", _client_params(c, r=report_id)).fetchone()
    if row is None:
        return None
    out = _client_summary(row)
    if out["to_me"] and out["opened_at"] is None:
        opened = conn.execute("""UPDATE engagement_report_recipients SET first_opened_at = now()
                                  WHERE report_id = %s AND contact_id = %s AND first_opened_at IS NULL
                                  RETURNING first_opened_at""", (report_id, c.id)).fetchone()
        if opened:
            out["opened_at"] = _iso(opened[0])
            if not row[13]:
                append_event(conn, c.actor, "engagement_report_opened", {
                    "engagement_id": out["engagement_id"], "report_id": report_id, "number": out["number"],
                    "contact_id": c.id, "contact": c.name})
    content, comment = conn.execute("""SELECT r.content, x.comment FROM engagement_reports r
                                       LEFT JOIN engagement_report_recipients x ON x.report_id = r.id AND x.contact_id = %s
                                       WHERE r.id = %s""", (c.id, report_id)).fetchone()
    recipients = [{"name": x["name"], "job_title": x["job_title"], "acknowledged_at": x["acknowledged_at"], "me": x["contact_id"] == c.id}
                  for x in _recipients(conn, [report_id]).get(report_id, [])]
    return out | {"content": content, "comment": comment, "recipients": recipients}


def acknowledge(conn: psycopg.Connection, c: Contact, report_id: int, comment: str | None) -> dict:
    """A recipient confirms they have received and read the report, with a comment for PQP if they wish. Recorded in
    the audit trail. Caller commits."""
    row = conn.execute(
        """SELECT r.withdrawn_at, x.contact_id, x.acknowledged_at, e.sample, r.engagement_id, r.number
             FROM engagement_reports r JOIN engagements e ON e.id = r.engagement_id JOIN users u ON u.id = e.created_by
             LEFT JOIN engagement_report_recipients x ON x.report_id = r.id AND x.contact_id = %s
            WHERE r.id = %s AND e.tenant_id = %s AND e.client_id = %s AND NOT u.is_test AND r.sent_at IS NOT NULL
              FOR UPDATE OF r""", (c.id, report_id, c.tenant_id, c.client_id)).fetchone()
    if row is None:
        raise EngagementRefused(404, "There is no such report.")
    withdrawn_at, recipient, acknowledged_at, sample, engagement_id, number = row
    if recipient is None:
        raise EngagementRefused(403, "Only the people PQP sent this report to can acknowledge it.")
    if withdrawn_at is not None:
        raise EngagementRefused(409, "PQP has withdrawn this report.")
    if acknowledged_at is not None:
        raise EngagementRefused(409, "You have already acknowledged this report.")
    text = (comment or "").strip()[:COMMENT_MAX] or None
    conn.execute("""UPDATE engagement_report_recipients
                       SET acknowledged_at = now(), comment = %s, first_opened_at = coalesce(first_opened_at, now())
                     WHERE report_id = %s AND contact_id = %s""", (text, report_id, c.id))
    out = {"id": report_id, "acknowledged": True}
    if sample:
        return out
    recorded = append_event(conn, c.actor, "engagement_report_acknowledged", {
        "engagement_id": engagement_id, "report_id": report_id, "number": number, "contact_id": c.id,
        "contact": c.name, "comment": text})
    return out | {"receipt": _receipt(recorded)}


# --- the report as a Word document --------------------------------------------------------------------------------

def filename(content: dict) -> str:
    title = re.sub(r"[^A-Za-z0-9 ,.()-]+", "", content["engagement"]["title"]).strip()[:80]
    label = f"status report {content['number']}" if content.get("number") else "status report draft"
    return f"PQP {label} - {title}.docx"


def _day(iso: str | None) -> str:
    if not iso:
        return "Not set"
    d = date.fromisoformat(iso[:10])
    return f"{d.day} {d:%B %Y}"


def word(content: dict) -> bytes:
    """The report as a Word document, laid out as on screen: the same sections in the same order."""
    from docx import Document
    from docx.enum.table import WD_TABLE_ALIGNMENT
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Mm, Pt, RGBColor

    ink, muted, brand = RGBColor(0x0B, 0x1B, 0x3F), RGBColor(0x5B, 0x6E, 0x91), RGBColor(0x01, 0x75, 0xD4)
    doc = Document()
    section = doc.sections[0]
    section.page_width, section.page_height = Mm(210), Mm(297)
    section.left_margin = section.right_margin = Mm(20)
    section.top_margin, section.bottom_margin = Mm(20), Mm(18)
    normal = doc.styles["Normal"]
    normal.font.name, normal.font.size, normal.font.color.rgb = "Arial", Pt(10), ink
    normal.paragraph_format.space_after = Pt(4)

    def para(text: str = "", *, size: float = 10, bold: bool = False, colour: RGBColor = ink, after: float = 4):
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(after)
        if text:
            run = p.add_run(text)
            run.font.size, run.bold, run.font.color.rgb = Pt(size), bold, colour
        return p

    def heading(text: str):
        p = para(text, size=12.5, bold=True, colour=ink, after=3)
        p.paragraph_format.space_before = Pt(12)
        p.paragraph_format.keep_with_next = True

    def shade(cell, fill: str):
        pr = cell._tc.get_or_add_tcPr()
        el = OxmlElement("w:shd")
        el.set(qn("w:val"), "clear")
        el.set(qn("w:color"), "auto")
        el.set(qn("w:fill"), fill)
        pr.append(el)

    def table(header: list[str] | None, rows: list[list[str]], widths: list[float], right: set[int] = frozenset(),
              label_column: bool = False):
        t = doc.add_table(rows=0, cols=len(widths))
        t.style = "Table Grid"
        t.alignment = WD_TABLE_ALIGNMENT.LEFT
        for values, is_header in ([(header, True)] if header else []) + [(r, False) for r in rows]:
            cells = t.add_row().cells
            group = not is_header and not any(values[1:])   # a phase's own row in the task table
            for i, text in enumerate(values):
                cells[i].text = ""
                run = cells[i].paragraphs[0].add_run(text)
                run.font.size = Pt(8.5 if is_header else 9)
                run.bold = is_header or group or (label_column and i == 0)
                if is_header or group or (label_column and i == 0):
                    shade(cells[i], "EEF3FA")
                if i in right:
                    cells[i].paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.RIGHT
        for row in t.rows:
            for i, w in enumerate(widths):
                row.cells[i].width = Mm(w)
        para(after=2)

    def hours(n: float) -> str:
        return f"{round(n, 1):g} h"

    e, h, prog = content["engagement"], content["hours"], content["progress"]
    number = content.get("number")
    para("PQP Group", size=9, bold=True, colour=brand, after=2)
    para(f"Status report {number}" if number else "Status report (draft)", size=20, bold=True, after=2)
    para(e["title"], size=12, colour=muted, after=10)
    meta = [("Client", content["client_name"]), ("Statement of work", e["sow_number"] or "Sample engagement"),
            ("Period", f"{_day(content['period']['start'])} to {_day(content['period']['end'])}"),
            ("Overall status", OVERALL[content["overall"]])]
    if content.get("sent_at"):
        sender = content["sent_by"]
        meta += [("Sent", _day(content["sent_at"])), ("Sent by", f"{sender['name']}, {sender['title']}" if sender["title"] else sender["name"])]
        if content.get("recipients"):
            meta.append(("Sent to", ", ".join(r["name"] for r in content["recipients"])))
    table(None, [[k, v] for k, v in meta], [45, 125], label_column=True)

    heading("Summary")
    for line in (content["summary"] or "No summary written.").split("\n"):
        para(line)

    heading("Hours")
    para(f"{hours(h['used_to_date'])} used of the {hours(h['allocated'])} agreed ({h['pct']}%), "
         f"{hours(h['used_in_period'])} of them in this period. "
         + (f"{hours(h['over'])} over the hours agreed." if h["over"] else f"{hours(h['remaining'])} remain."))
    para(f"{prog['done']} of {prog['tasks']} tasks done, {prog['in_progress']} in progress; "
         f"{prog['done_in_period']} finished in this period.", colour=muted)

    heading("Progress by task")
    rows = []
    for ph in content["phases"]:
        rows.append([ph["name"], "", "", "", ""])
        for t in ph["tasks"]:
            name = f"{t['number']}. {t['name']}" + (f"\nDeliverable: {t['deliverable']}" if t["deliverable"] else "")
            rows.append([name, TASK_LABEL.get(t["status"], t["status"]), hours(t["used_in_period"]),
                         hours(t["used_to_date"]), hours(t["allocated_hours"])])
    table(["Task", "Status", "This period", "To date", "Agreed"], rows, [86, 24, 20, 20, 20], right={2, 3, 4})

    if content["completed"]:
        heading("Finished in this period")
        for t in content["completed"]:
            para(f"{t['name']}" + (f": {t['deliverable']}" if t["deliverable"] else "") + f" ({_day(t['done_on'])})")
    heading("Coming next")
    if content["next_steps"]:
        for line in content["next_steps"].split("\n"):
            para(line)
    for t in content["coming_next"]:
        para(f"{t['deliverable'] or t['name']}" + (f", due by {_day(t['due'])}" if t["due"] else ""), colour=muted)
    if content["risks"]:
        heading("Risks and issues")
        for line in content["risks"].split("\n"):
            para(line)
    if content["client_actions"]:
        heading("What we need from you")
        for line in content["client_actions"].split("\n"):
            para(line)
    if content["updates"]:
        heading("Updates in this period")
        for u in content["updates"]:
            para(f"{_day(u['created_at'])}, {u['author_name']}", size=8.5, colour=muted, after=1)
            para(u["body"])
    if content["team"]:
        heading("Your PQP team")
        for m in content["team"]:
            para(f"{m['name']}: {', '.join(m['roles'])}")
    footer = section.footer.paragraphs[0]
    run = footer.add_run(f"PQP Group · {content['client_name']} · "
                         + (f"Status report {number}" if number else "Draft status report"))
    run.font.size, run.font.color.rgb = Pt(8), muted
    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()
