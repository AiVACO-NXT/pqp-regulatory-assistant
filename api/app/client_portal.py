"""What a client sees of its engagements, and the updates PQP publishes to it.

The client's view is read-only and shows, for each engagement, what PQP's client portal showed (hours used
against the hours agreed, its health, the milestone track and the team) together with the hours on each of the
statement of work's tasks, the deliverables to come and the updates PQP has published. It never shows money, the
team's subtasks, notes or time entries, or who booked which hours. Contacts see it in the client area
(client_area); PQP's people preview it from the client's workspace.

An update is what PQP tells the client about an engagement, in its own words. Withdrawing one takes it off the
client's view but keeps it on record.
"""

from collections import defaultdict
from datetime import date

import psycopg

from app.audit import append_event
from app.engagements import EngagementRefused, _check_runs, _dates, _hidden_test, _receipt, _runner, _staff, visible_clients

UPDATE_MAX = 4000


# --- updates ------------------------------------------------------------------------------------------------

UPDATES_SQL = """
SELECT c.id, c.engagement_id, c.body, c.author, u.name, u.title, c.created_at, c.withdrawn_at, w.name
  FROM engagement_client_updates c JOIN users u ON u.id = c.author LEFT JOIN users w ON w.id = c.withdrawn_by
 WHERE c.engagement_id = ANY (%s) {published} ORDER BY c.created_at DESC, c.id DESC
"""


def _update(row: tuple) -> dict:
    uid, eid, body, author, name, title, at, withdrawn_at, withdrawn_by = row
    return {"id": uid, "engagement_id": eid, "body": body, "author": author, "author_name": name,
            "author_title": title, "created_at": at.isoformat(),
            "withdrawn_at": withdrawn_at.isoformat() if withdrawn_at else None, "withdrawn_by_name": withdrawn_by}


def updates(conn: psycopg.Connection, engagement_id: int) -> list[dict]:
    """Every update of an engagement, newest first, withdrawn ones included and marked (PQP's view)."""
    return [_update(r) for r in conn.execute(UPDATES_SQL.format(published=""), ([engagement_id],))]


def workspace_updates(conn: psycopg.Connection, engagement_ids: list[int], limit: int = 5) -> list[dict]:
    """The latest published updates across a workspace's engagements."""
    if not engagement_ids:
        return []
    rows = conn.execute(UPDATES_SQL.format(published="AND c.withdrawn_at IS NULL") + " LIMIT %s",
                        (engagement_ids, limit))
    return [_update(r) for r in rows]


def publish(conn: psycopg.Connection, persona_id: str, engagement_id: int, body: str) -> dict:
    """Publish an update to the client. It shows on the client's view at once. Caller commits."""
    p = _runner(conn, persona_id)
    body = (body or "").strip()[:UPDATE_MAX]
    if not body:
        raise EngagementRefused(422, "Write the update first.")
    found = conn.execute("SELECT created_by, sample, client_id FROM engagements WHERE id = %s AND tenant_id = %s FOR UPDATE",
                         (engagement_id, p.tenant_id)).fetchone()
    if found is None or _hidden_test(conn, p, found[0]):
        raise EngagementRefused(404, "No engagement with this number is visible to you.")
    _check_runs(conn, p, engagement_id)
    uid = conn.execute("""INSERT INTO engagement_client_updates (engagement_id, body, author) VALUES (%s, %s, %s)
                          RETURNING id""", (engagement_id, body, p.id)).fetchone()[0]
    out = {"id": uid, "engagement_id": engagement_id}
    if found[1]:   # a sample: nothing in it happened, so nothing is recorded
        return out
    recorded = append_event(conn, f"user:{p.id}", "engagement_client_update_published", {
        "engagement_id": engagement_id, "update_id": uid, "client": found[2], "body": body})
    return out | {"receipt": _receipt(recorded)}


def withdraw(conn: psycopg.Connection, persona_id: str, engagement_id: int, update_id: int) -> dict:
    """Take an update off the client's view. It stays on record, marked withdrawn. Caller commits."""
    p = _runner(conn, persona_id)
    found = conn.execute("SELECT created_by, sample FROM engagements WHERE id = %s AND tenant_id = %s",
                         (engagement_id, p.tenant_id)).fetchone()
    if found is None or _hidden_test(conn, p, found[0]):
        raise EngagementRefused(404, "No engagement with this number is visible to you.")
    _check_runs(conn, p, engagement_id)
    row = conn.execute("""SELECT withdrawn_at FROM engagement_client_updates WHERE id = %s AND engagement_id = %s
                          FOR UPDATE""", (update_id, engagement_id)).fetchone()
    if row is None:
        raise EngagementRefused(404, "This engagement has no such update.")
    if row[0] is not None:
        raise EngagementRefused(409, "This update is already withdrawn.")
    conn.execute("UPDATE engagement_client_updates SET withdrawn_by = %s, withdrawn_at = now() WHERE id = %s",
                 (p.id, update_id))
    out = {"id": update_id, "engagement_id": engagement_id, "withdrawn": True}
    if found[1]:
        return out
    recorded = append_event(conn, f"user:{p.id}", "engagement_client_update_withdrawn",
                            {"engagement_id": engagement_id, "update_id": update_id})
    return out | {"receipt": _receipt(recorded)}


# --- the client's view --------------------------------------------------------------------------------------

UPDATES_SHOWN = 50   # the newest updates on each engagement


def engagement_views(conn: psycopg.Connection, rows: list[tuple]) -> list[dict]:
    """Engagements as the client sees them, each row (id, title, sow_number, start_date, status, sample).

    Four queries in all, however many engagements there are."""
    ids = [r[0] for r in rows]
    if not ids:
        return []
    used = {(eid, tid): float(h) for eid, tid, h in conn.execute(
        """SELECT engagement_id, task_id, sum(hours) FROM engagement_time
            WHERE engagement_id = ANY (%s) AND voided_at IS NULL GROUP BY engagement_id, task_id""", (ids,))}
    tasks_of: dict[int, list[tuple]] = defaultdict(list)
    for eid, *task in conn.execute(
            """SELECT engagement_id, id, phase_id, phase, phase_start_week, phase_weeks, name, deliverable,
                      allocated_hours, status
                 FROM engagement_tasks WHERE engagement_id = ANY (%s) ORDER BY engagement_id, position""", (ids,)):
        tasks_of[eid].append(tuple(task))
    team_of: dict[int, list[dict]] = defaultdict(list)
    for eid, role, name in conn.execute(
            """SELECT m.engagement_id, m.role_name, u.name FROM engagement_team m JOIN users u ON u.id = m.user_id
                WHERE m.engagement_id = ANY (%s) ORDER BY m.engagement_id, m.allocated_hours DESC, m.role_code""",
            (ids,)):
        team_of[eid].append({"role_name": role, "user_name": name})
    updates_of: dict[int, list[dict]] = defaultdict(list)
    for u in workspace_updates(conn, ids, limit=UPDATES_SHOWN * len(ids)):
        if len(updates_of[u["engagement_id"]]) < UPDATES_SHOWN:
            updates_of[u["engagement_id"]].append(
                {k: u[k] for k in ("id", "body", "author_name", "author_title", "created_at")})
    return [_view(row, tasks_of[row[0]], used, team_of[row[0]], updates_of[row[0]]) for row in rows]


def engagement_view(conn: psycopg.Connection, row: tuple) -> dict:
    """One engagement as the client sees it: (id, title, sow_number, start_date, status, sample)."""
    return engagement_views(conn, [row])[0]


def _view(row: tuple, task_rows: list[tuple], used: dict, team: list[dict], published: list[dict]) -> dict:
    eid, title, number, begins, status, sample = row
    phases: list[dict] = []
    for tid, phase_id, phase, start_week, weeks, name, deliverable, hours, task_status in task_rows:
        if not phases or phases[-1]["id"] != phase_id:
            first, last = _dates(begins, start_week, weeks)
            phases.append({"id": phase_id, "name": phase, "start": first, "end": last, "allocated_hours": 0.0,
                           "used_hours": 0.0, "tasks": []})
        ph = phases[-1]
        task_used = round(used.get((eid, tid), 0.0), 2)
        ph["tasks"].append({"id": tid, "name": name, "deliverable": deliverable, "status": task_status,
                            "allocated_hours": float(hours), "used_hours": task_used})
        ph["allocated_hours"] = round(ph["allocated_hours"] + float(hours), 2)
        ph["used_hours"] = round(ph["used_hours"] + task_used, 2)
    tasks = [t for ph in phases for t in ph["tasks"]]
    return {"id": eid, "title": title, "sow_number": None if sample else number, "sample": sample, "status": status,
            "start_date": begins.isoformat() if begins else None, "end_date": (phases and phases[-1]["end"]) or None,
            "allocated_hours": round(sum(t["allocated_hours"] for t in tasks), 2),
            "used_hours": round(sum(t["used_hours"] for t in tasks), 2),
            "done_hours": round(sum(t["allocated_hours"] for t in tasks if t["status"] == "done"), 2),
            "tasks": len(tasks), "tasks_done": sum(t["status"] == "done" for t in tasks),
            "tasks_in_progress": sum(t["status"] == "in_progress" for t in tasks),
            "phases": phases, "team": team, "updates": published}


def client_view(conn: psycopg.Connection, tenant_id: str, client_id: str) -> dict:
    """Every engagement of the client, live ones first, as the client sees them."""
    from app.client_area import client_name
    rows = conn.execute(
        """SELECT e.id, e.title, e.sow_number, e.start_date, e.status, e.sample FROM engagements e
             JOIN users u ON u.id = e.created_by
            WHERE e.tenant_id = %s AND e.client_id = %s AND NOT u.is_test
            ORDER BY e.status = 'completed', e.created_at DESC, e.id DESC""", (tenant_id, client_id)).fetchall()
    return {"client": client_id, "client_name": client_name(conn, tenant_id, client_id),
            "engagements": engagement_views(conn, rows)}


def preview(conn: psycopg.Connection, persona_id: str, client_id: str) -> dict | None:
    """The client's view as PQP's own people see it, to check what the client's contacts see."""
    viewer = _staff(conn, persona_id)
    clients = visible_clients(conn, viewer)
    if clients is not None and client_id not in clients:
        return None
    out = client_view(conn, viewer.tenant_id, client_id)
    if not out["engagements"]:
        return None
    return {"state": "preview", "contact": None, "today": date.today().isoformat()} | out
