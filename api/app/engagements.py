"""Engagements: the work an approved statement of work commits PQP to, from approval to delivery.

An engagement is started from one approved statement of work and copies its plan: the estimate's lines become
tasks with their allocated hours, each phase's project management becomes a task, and the roles the estimate
uses become places on the team for named PQP people. No money is copied: rates, prices and margins stay in the
signed statement of work. Every change is recorded in the audit trail.

Each client's engagements make up its workspace. A workspace's members are the people named on one of its
engagement teams, whoever started one of them, and anyone added to it by hand; they see it and, if they draft
documents, run its engagements. PQP's managers see and run every workspace; auditors read every workspace.
"""

from dataclasses import dataclass
from datetime import date, timedelta

import psycopg

from app import drafting
from app.audit import append_event

PM_TASK = "Project management"
STATUSES = ("active", "on_hold", "completed")
TASK_STATUSES = ("not_started", "in_progress", "done")
REASON_MAX = 500


@dataclass
class EngagementRefused(Exception):
    status: int
    message: str

    def __str__(self) -> str:
        return self.message


# --- the plan, from the statement of work's estimate ------------------------------------------------------

def plan_from_estimate(est: dict) -> tuple[list[dict], list[dict]]:
    """The tasks and team roles an engagement starts with. Committed lines only: optional extras the client
    did not take and lines that do not apply are left out, so the hours add up to the estimate's total."""
    tasks: list[dict] = []
    pm_role = est.get("pm_role")
    for b in est.get("buckets", []):
        phase = {"phase_id": b["id"], "phase": b["name"], "phase_start_week": int(b.get("start_week", 0)),
                 "phase_weeks": max(1, int(b.get("weeks", 1)))}
        for line in b.get("lines", []):
            if not line.get("active", True) or line.get("optional") or not (line.get("hours") or line.get("fixed_price")):
                continue
            effort = line.get("effort_total") or line.get("effort") or {}
            tasks.append(phase | {"line_id": line["id"], "name": line["name"], "deliverable": line.get("deliverable") or None,
                                  "allocated_hours": float(line.get("hours") or 0),
                                  "roles": [c for c, h in effort.items() if h]})
        pm_hours = float((b.get("pm") or {}).get("hours") or 0)
        if pm_hours:
            tasks.append(phase | {"line_id": None, "name": PM_TASK, "deliverable": None, "allocated_hours": pm_hours,
                                  "roles": [pm_role] if pm_role else []})
    roles = [{"role_code": r["code"], "role_name": r["name"], "allocated_hours": float(r["hours"])}
             for r in est.get("by_role", [])]
    return tasks, roles


def _title(payload: dict) -> str:
    fields = {f["name"]: f.get("value") for f in payload.get("fields", [])}
    for name in ("project_title", "audit_scope"):
        if isinstance(fields.get(name), str) and fields[name].strip():
            return fields[name].strip()[:200]
    return drafting.load_template(payload["template"]["id"])["title"]


def _start_date(est: dict) -> date | None:
    timeline = est.get("timeline") or []
    try:
        return date.fromisoformat(timeline[0]["start"]) if timeline and timeline[0].get("start") else None
    except ValueError:
        return None


# --- who may do what ----------------------------------------------------------------------------------------

def _staff(conn: psycopg.Connection, persona_id: str) -> drafting.Persona:
    try:
        p = drafting.persona(conn, persona_id)
    except drafting.DraftRefused as e:
        raise EngagementRefused(403, "Unknown user.") from e
    if p.tenant_id != "pqp":
        raise EngagementRefused(403, "Engagements are PQP's own.")
    return p


def _runner(conn: psycopg.Connection, persona_id: str) -> drafting.Persona:
    p = _staff(conn, persona_id)
    if not drafting.may_draft(p):
        raise EngagementRefused(403, "Only PQP people who draft documents can run engagements; auditors can read them.")
    return p


MANAGERS = ("qa_manager",)     # see and run every client's workspace
READERS = ("auditor",)         # read every client's workspace

def member_ids(conn: psycopg.Connection, tenant_id: str, client_id: str) -> dict[str, set[str]]:
    """Who is a member of a client's workspace, and why: added by hand, named on a team, or started one."""
    return members_by_client(conn, tenant_id, [client_id]).get(client_id, {})


MEMBERS_BY_CLIENT_SQL = """
SELECT client_id, user_id, 'added' FROM engagement_workspace_members WHERE tenant_id = %(t)s AND client_id = ANY (%(c)s)
UNION ALL
SELECT e.client_id, m.user_id, 'team' FROM engagement_team m JOIN engagements e ON e.id = m.engagement_id
 WHERE e.tenant_id = %(t)s AND e.client_id = ANY (%(c)s) AND m.user_id IS NOT NULL
UNION ALL
SELECT client_id, created_by, 'started' FROM engagements WHERE tenant_id = %(t)s AND client_id = ANY (%(c)s)
"""


def members_by_client(conn: psycopg.Connection, tenant_id: str, client_ids: list[str]) -> dict[str, dict[str, set[str]]]:
    """The members of several clients' workspaces in one query: client, then person, then why."""
    out: dict[str, dict[str, set[str]]] = {}
    for client, uid, why in conn.execute(MEMBERS_BY_CLIENT_SQL, {"t": tenant_id, "c": list(client_ids)}):
        out.setdefault(client, {}).setdefault(uid, set()).add(why)
    return out


def sees_all(viewer: drafting.Persona) -> bool:
    return viewer.role in MANAGERS or viewer.role in READERS


def visible_clients(conn: psycopg.Connection, viewer: drafting.Persona) -> set[str] | None:
    """The clients whose workspaces the viewer sees; None for every client."""
    if sees_all(viewer):
        return None
    return {c for (c,) in conn.execute(
        """SELECT client_id FROM engagement_workspace_members WHERE tenant_id = %(t)s AND user_id = %(u)s
           UNION SELECT e.client_id FROM engagement_team m JOIN engagements e ON e.id = m.engagement_id
                  WHERE e.tenant_id = %(t)s AND m.user_id = %(u)s
           UNION SELECT client_id FROM engagements WHERE tenant_id = %(t)s AND created_by = %(u)s""",
        {"t": viewer.tenant_id, "u": viewer.id})}


def may_see(conn: psycopg.Connection, viewer: drafting.Persona, client_id: str) -> bool:
    clients = visible_clients(conn, viewer)
    return clients is None or client_id in clients


def may_run(conn: psycopg.Connection, viewer: drafting.Persona, client_id: str) -> bool:
    """Whether the viewer may change this client's engagements: a member who drafts documents, or a manager."""
    return drafting.may_draft(viewer) and (viewer.role in MANAGERS or may_see(conn, viewer, client_id))


def _test_accounts(conn: psycopg.Connection, ids: set[str]) -> set[str]:
    """Which of these accounts are test accounts."""
    if not ids:
        return set()
    return {u for (u,) in conn.execute("SELECT id FROM users WHERE id = ANY (%s) AND is_test", (sorted(ids),))}


def _hidden_test(conn: psycopg.Connection, viewer: drafting.Persona, created_by: str) -> bool:
    """Test accounts' engagements are hidden from everyone else, as their drafts are."""
    row = conn.execute("SELECT is_test FROM users WHERE id = %s", (created_by,)).fetchone()
    return bool(row and row[0]) and created_by != viewer.id


# --- starting one -------------------------------------------------------------------------------------------

def start(conn: psycopg.Connection, persona_id: str, sow_seq: int, start_date: date | None = None) -> dict:
    """Start the engagement an approved statement of work commits PQP to. Caller commits."""
    p = _runner(conn, persona_id)
    conn.execute("SELECT pg_advisory_xact_lock(hashtext('audit_log'))")
    row = drafting._draft_row(conn, sow_seq)
    if row is None or not drafting._visible(p, row[5]):
        raise EngagementRefused(404, "No statement of work with this number is visible to you.")
    payload, review = row[5], row[8]
    est = payload.get("estimate")
    if payload.get("kind") == "sop" or not est:
        raise EngagementRefused(422, "Only a statement of work with a work breakdown can start an engagement.")
    if not review or review.get("outcome") != "approved":
        raise EngagementRefused(422, "Only an approved statement of work can start an engagement.")
    existing = conn.execute("SELECT id FROM engagements WHERE sow_seq = %s", (sow_seq,)).fetchone()
    if existing:
        raise EngagementRefused(409, f"This statement of work already has an engagement (#{existing[0]}).")

    tasks, roles = plan_from_estimate(est)
    if not tasks:
        raise EngagementRefused(422, "The statement of work has no committed work to track.")
    begins = start_date or _start_date(est)
    title = _title(payload)
    client_name = drafting.client_name(payload["client"], payload)
    eid = conn.execute(
        """INSERT INTO engagements (tenant_id, client_id, client_name, sow_seq, sow_number, sow_version, title,
                                    start_date, created_by)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id""",
        (payload["tenant"], payload["client"], client_name, sow_seq, payload["number"], payload.get("version", 1),
         title, begins, p.id),
    ).fetchone()[0]
    with conn.cursor() as cur:
        cur.executemany(
            """INSERT INTO engagement_tasks (engagement_id, position, phase_id, phase, phase_start_week, phase_weeks,
                                             line_id, name, deliverable, allocated_hours, roles)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            [(eid, i, t["phase_id"], t["phase"], t["phase_start_week"], t["phase_weeks"], t["line_id"], t["name"],
              t["deliverable"], t["allocated_hours"], t["roles"]) for i, t in enumerate(tasks)])
        cur.executemany(
            "INSERT INTO engagement_team (engagement_id, role_code, role_name, allocated_hours) VALUES (%s, %s, %s, %s)",
            [(eid, r["role_code"], r["role_name"], r["allocated_hours"]) for r in roles])
    recorded = append_event(conn, f"user:{p.id}", "engagement_started", {
        "engagement_id": eid, "sow_seq": sow_seq, "sow_number": payload["number"], "sow_version": payload.get("version", 1),
        "client": payload["client"], "title": title, "start_date": begins.isoformat() if begins else None,
        "tasks": len(tasks), "allocated_hours": round(sum(t["allocated_hours"] for t in tasks), 2),
        "roles": [r["role_code"] for r in roles],
    })
    return {"id": eid, "receipt": {"audit_seq": recorded["seq"], "audit_hash": recorded["hash"]}}


# --- reading ------------------------------------------------------------------------------------------------

LIST_SQL = """
SELECT e.id, e.client_id, e.client_name, e.sow_seq, e.sow_number, e.sow_version, e.title, e.start_date, e.status,
       e.created_by, e.created_at, e.sample,
       (SELECT coalesce(sum(allocated_hours), 0) FROM engagement_tasks t WHERE t.engagement_id = e.id),
       (SELECT count(*) FROM engagement_team m WHERE m.engagement_id = e.id),
       (SELECT count(user_id) FROM engagement_team m WHERE m.engagement_id = e.id),
       t.done_hours, t.tasks, t.done, t.in_progress,
       (e.start_date + t.weeks * 7 - 1),
       (SELECT coalesce(sum(hours), 0) FROM engagement_time w WHERE w.engagement_id = e.id AND w.voided_at IS NULL),
       (SELECT max(work_date) FROM engagement_time w WHERE w.engagement_id = e.id AND w.voided_at IS NULL)
  FROM engagements e
  CROSS JOIN LATERAL (
      SELECT coalesce(sum(allocated_hours) FILTER (WHERE status = 'done'), 0) AS done_hours,
             count(*) AS tasks, count(*) FILTER (WHERE status = 'done') AS done,
             count(*) FILTER (WHERE status = 'in_progress') AS in_progress,
             coalesce(max(phase_start_week + phase_weeks), 0)::int AS weeks
        FROM engagement_tasks WHERE engagement_id = e.id) t
 WHERE e.tenant_id = %s
"""


def _summary(row: tuple) -> dict:
    (eid, client_id, client_name, sow_seq, number, version, title, begins, status, created_by, created_at, sample,
     allocated, roles, assigned, done_hours, tasks, done, in_progress, ends, used, last_day) = row
    return {"id": eid, "client": client_id, "client_name": client_name, "sow_seq": sow_seq, "sow_number": number,
            "sow_version": version, "title": title, "start_date": begins.isoformat() if begins else None,
            "status": status, "created_by": created_by, "created_at": created_at.isoformat(), "sample": sample,
            "allocated_hours": float(allocated), "roles": roles, "roles_assigned": assigned,
            # progress until time is logged: the hours of finished tasks, and how many tasks are where
            "done_hours": float(done_hours), "tasks": tasks, "tasks_done": done, "tasks_in_progress": in_progress,
            "end_date": ends.isoformat() if ends else None,
            # time booked (logged or imported), once there is any: progress and health then follow it
            "used_hours": float(used), "last_time_on": last_day.isoformat() if last_day else None}


def list_engagements(conn: psycopg.Connection, persona_id: str, client_id: str | None = None) -> list[dict]:
    """The engagements in the workspaces the viewer sees (or in one client's), live ones first."""
    viewer = _staff(conn, persona_id)
    clients = visible_clients(conn, viewer)
    sql, args = LIST_SQL, [viewer.tenant_id]
    if client_id is not None:
        sql, args = sql + " AND e.client_id = %s", args + [client_id]
    rows = conn.execute(sql + " ORDER BY e.status = 'completed', e.created_at DESC", args).fetchall()
    tests = _test_accounts(conn, {r[9] for r in rows}) - {viewer.id}   # one query, not one per engagement
    return [_summary(r) for r in rows if r[9] not in tests and (clients is None or r[1] in clients)]


def for_sow(conn: psycopg.Connection, persona_id: str, sow_seq: int) -> dict | None:
    """The engagement a statement of work started, if any (shown on the statement of work)."""
    viewer = _staff(conn, persona_id)
    row = conn.execute(LIST_SQL + " AND e.sow_seq = %s", (viewer.tenant_id, sow_seq)).fetchone()
    if row is None or _hidden_test(conn, viewer, row[9]) or not may_see(conn, viewer, row[1]):
        return None
    return _summary(row)


def _dates(begins: date | None, start_week: int, weeks: int) -> tuple[str | None, str | None]:
    if not begins:
        return None, None
    first = begins + timedelta(weeks=start_week)
    return first.isoformat(), (first + timedelta(weeks=weeks, days=-1)).isoformat()


def detail(conn: psycopg.Connection, persona_id: str, engagement_id: int) -> dict | None:
    viewer = _staff(conn, persona_id)
    row = conn.execute(LIST_SQL + " AND e.id = %s", (viewer.tenant_id, engagement_id)).fetchone()
    if row is None or _hidden_test(conn, viewer, row[9]) or not may_see(conn, viewer, row[1]):
        return None
    out = _summary(row)
    begins = date.fromisoformat(out["start_date"]) if out["start_date"] else None
    phases: list[dict] = []
    for (tid, phase_id, phase, start_week, weeks, line_id, name, deliverable, hours, status, changed_at,
         changed_by, roles) in conn.execute(
            """SELECT t.id, t.phase_id, t.phase, t.phase_start_week, t.phase_weeks, t.line_id, t.name, t.deliverable,
                      t.allocated_hours, t.status, t.status_changed_at, u.name, t.roles
                 FROM engagement_tasks t LEFT JOIN users u ON u.id = t.status_changed_by
                WHERE t.engagement_id = %s ORDER BY t.position""", (engagement_id,)):
        if not phases or phases[-1]["id"] != phase_id:
            first, last = _dates(begins, start_week, weeks)
            phases.append({"id": phase_id, "name": phase, "start": first, "end": last, "allocated_hours": 0.0, "tasks": []})
        phases[-1]["tasks"].append({"id": tid, "line_id": line_id, "name": name, "deliverable": deliverable,
                                    "allocated_hours": float(hours), "status": status, "roles": list(roles),
                                    "status_changed_at": changed_at.isoformat() if changed_at else None,
                                    "status_changed_by_name": changed_by})
        phases[-1]["allocated_hours"] = round(phases[-1]["allocated_hours"] + float(hours), 2)
    changed = conn.execute(
        """SELECT e.status_reason, e.status_changed_at, u.name FROM engagements e
             LEFT JOIN users u ON u.id = e.status_changed_by WHERE e.id = %s""", (engagement_id,)).fetchone()
    team = [{"role_code": code, "role_name": role, "allocated_hours": float(hours), "user_id": uid, "user_name": uname}
            for code, role, hours, uid, uname in conn.execute(
                """SELECT m.role_code, m.role_name, m.allocated_hours, m.user_id, u.name
                     FROM engagement_team m LEFT JOIN users u ON u.id = m.user_id
                    WHERE m.engagement_id = %s ORDER BY m.allocated_hours DESC, m.role_code""", (engagement_id,))]
    people = [{"id": uid, "name": name, "title": title} for uid, name, title in conn.execute(
        """SELECT id, name, title FROM users
            WHERE tenant_id = %s AND role <> 'auditor' AND (NOT is_test OR id = %s) ORDER BY name, id""",
        (viewer.tenant_id, viewer.id))]
    names = dict(conn.execute("SELECT id, name FROM users WHERE id = %s", (out["created_by"],)).fetchall())
    from app import timesheets   # here, as timesheets builds on this module
    time = timesheets.entries(conn, engagement_id)
    used: dict[int, float] = {}
    by_person: dict[str, dict] = {}
    for t in time:
        if t["voided"]:
            continue
        used[t["task_id"]] = used.get(t["task_id"], 0.0) + t["hours"]
        person = by_person.setdefault(t["user_id"], {"user_id": t["user_id"], "user_name": t["user_name"], "hours": 0.0})
        person["hours"] = round(person["hours"] + t["hours"], 2)
    from app import engagement_work   # here, as it builds on this module
    subtasks = engagement_work.subtasks(conn, engagement_id)
    notes = engagement_work.notes(conn, engagement_id)
    sub_used: dict[int, float] = {}
    for t in time:
        if not t["voided"] and t["subtask_id"]:
            sub_used[t["subtask_id"]] = sub_used.get(t["subtask_id"], 0.0) + t["hours"]
    by_role = {m["role_code"]: m for m in team}
    for ph in phases:
        for task in ph["tasks"]:
            task["used_hours"] = round(used.get(task["id"], 0.0), 2)
            # the people the statement of work puts on the task: whoever the team names for its roles
            task["people"] = [{"user_id": by_role[c]["user_id"], "user_name": by_role[c]["user_name"], "role_code": c,
                               "role_name": by_role[c]["role_name"]} for c in task["roles"] if c in by_role]
            task["subtasks"] = [s | {"used_hours": round(sub_used.get(s["id"], 0.0), 2)}
                                for s in subtasks if s["task_id"] == task["id"]]
            task["notes"] = [n for n in notes if n["task_id"] == task["id"]]
        ph["used_hours"] = round(sum(task["used_hours"] for task in ph["tasks"]), 2)
    # who time can be booked to: each person once, by the account on this team (or the viewer's own)
    time_people = timesheets._one_per_person(timesheets._people(conn, viewer, engagement_id))
    from app import client_portal, reports
    return out | {"phases": phases, "team": team, "people": people, "can_edit": may_run(conn, viewer, out["client"]),
                  "client_updates": client_portal.updates(conn, engagement_id),
                  "reports": reports.listing(conn, [engagement_id]),
                  "time_people": time_people,
                  "time": time, "imports": timesheets.imports(conn, engagement_id),
                  "time_by_person": sorted(by_person.values(), key=lambda x: -x["hours"]),
                  "status_reason": changed[0], "status_changed_at": changed[1].isoformat() if changed[1] else None,
                  "status_changed_by_name": changed[2],
                  "created_by_name": names.get(out["created_by"], out["created_by"])}


# --- the team -----------------------------------------------------------------------------------------------

def assign(conn: psycopg.Connection, persona_id: str, engagement_id: int, role_code: str, user_id: str | None) -> dict:
    """Name the PQP person who does a role of the engagement, or clear it. Caller commits."""
    p = _runner(conn, persona_id)
    found = conn.execute(
        """SELECT m.user_id, e.created_by, e.sample FROM engagement_team m JOIN engagements e ON e.id = m.engagement_id
            WHERE m.engagement_id = %s AND m.role_code = %s AND e.tenant_id = %s FOR UPDATE OF m""",
        (engagement_id, role_code, p.tenant_id)).fetchone()
    if found is None or _hidden_test(conn, p, found[1]):
        raise EngagementRefused(404, "This engagement has no such role.")
    _check_runs(conn, p, engagement_id)
    if user_id:
        person = conn.execute("SELECT tenant_id, role, is_test FROM users WHERE id = %s", (user_id,)).fetchone()
        if person is None or person[0] != p.tenant_id or person[1] == "auditor" or (person[2] and user_id != p.id):
            raise EngagementRefused(422, "Choose someone on PQP's team.")
    if found[0] == user_id:
        return {"engagement_id": engagement_id, "role_code": role_code, "user_id": user_id, "changed": False}
    conn.execute("UPDATE engagement_team SET user_id = %s WHERE engagement_id = %s AND role_code = %s",
                 (user_id, engagement_id, role_code))
    if found[2]:   # a sample: nothing in it happened, so nothing is recorded
        return {"engagement_id": engagement_id, "role_code": role_code, "user_id": user_id, "changed": True}
    recorded = append_event(conn, f"user:{p.id}", "engagement_team_assigned", {
        "engagement_id": engagement_id, "role": role_code, "from": found[0], "to": user_id})
    return {"engagement_id": engagement_id, "role_code": role_code, "user_id": user_id, "changed": True,
            "receipt": {"audit_seq": recorded["seq"], "audit_hash": recorded["hash"]}}


# --- status -------------------------------------------------------------------------------------------------

def _check_runs(conn: psycopg.Connection, p: drafting.Persona, engagement_id: int) -> str:
    """Refuse anyone who may not change this engagement: outside its client's workspace, it is not visible to
    them. Returns the client."""
    client = conn.execute("SELECT client_id FROM engagements WHERE id = %s", (engagement_id,)).fetchone()[0]
    if not may_see(conn, p, client):
        raise EngagementRefused(404, "No engagement with this number is visible to you.")
    if not may_run(conn, p, client):
        raise EngagementRefused(403, "Only members of this client's workspace can change its engagements.")
    return client


def _engagement_for_update(conn: psycopg.Connection, p: drafting.Persona, engagement_id: int) -> tuple:
    """Lock the engagement while its status or a task's changes: (status, created_by, sample)."""
    found = conn.execute("SELECT status, created_by, sample FROM engagements WHERE id = %s AND tenant_id = %s FOR UPDATE",
                         (engagement_id, p.tenant_id)).fetchone()
    if found is None or _hidden_test(conn, p, found[1]):
        raise EngagementRefused(404, "No engagement with this number is visible to you.")
    _check_runs(conn, p, engagement_id)
    return found


def _receipt(recorded: dict) -> dict:
    return {"audit_seq": recorded["seq"], "audit_hash": recorded["hash"]}


def set_task_status(conn: psycopg.Connection, persona_id: str, engagement_id: int, task_id: int, status: str) -> dict:
    """Move one task between not started, in progress and done. Only while the engagement is active. Caller commits."""
    p = _runner(conn, persona_id)
    if status not in TASK_STATUSES:
        raise EngagementRefused(422, "A task is not started, in progress or done.")
    current, _, sample = _engagement_for_update(conn, p, engagement_id)
    task = conn.execute("SELECT status, name FROM engagement_tasks WHERE id = %s AND engagement_id = %s FOR UPDATE",
                        (task_id, engagement_id)).fetchone()
    if task is None:
        raise EngagementRefused(404, "This engagement has no such task.")
    if current != "active":
        raise EngagementRefused(422, "This engagement is on hold: resume it to change its tasks." if current == "on_hold"
                                else "This engagement is completed: reopen it to change its tasks.")
    out = {"engagement_id": engagement_id, "task_id": task_id, "status": status, "changed": task[0] != status}
    if not out["changed"]:
        return out
    conn.execute("""UPDATE engagement_tasks SET status = %s, status_changed_by = %s, status_changed_at = now()
                     WHERE id = %s""", (status, p.id, task_id))
    if sample:   # a sample: nothing in it happened, so nothing is recorded
        return out
    recorded = append_event(conn, f"user:{p.id}", "engagement_task_status_changed", {
        "engagement_id": engagement_id, "task_id": task_id, "task": task[1], "from": task[0], "to": status})
    return out | {"receipt": _receipt(recorded)}


def needs_reason(before: str, after: str) -> bool:
    """Putting on hold, completing and reopening a completed engagement each need a reason; resuming does not."""
    return after in ("on_hold", "completed") or before == "completed"


def set_status(conn: psycopg.Connection, persona_id: str, engagement_id: int, status: str, reason: str | None) -> dict:
    """Put an engagement on hold, resume it, complete it or reopen it. Caller commits."""
    p = _runner(conn, persona_id)
    if status not in STATUSES:
        raise EngagementRefused(422, "An engagement is active, on hold or completed.")
    reason = (reason or "").strip()[:REASON_MAX] or None
    current, _, sample = _engagement_for_update(conn, p, engagement_id)
    out = {"engagement_id": engagement_id, "status": status, "changed": current != status}
    if not out["changed"]:
        return out
    if needs_reason(current, status) and not reason:
        raise EngagementRefused(422, "Give a reason: it is kept with the engagement and in the audit trail.")
    open_tasks = conn.execute("SELECT count(*) FROM engagement_tasks WHERE engagement_id = %s AND status <> 'done'",
                              (engagement_id,)).fetchone()[0]
    conn.execute("""UPDATE engagements SET status = %s, status_reason = %s, status_changed_by = %s,
                                           status_changed_at = now() WHERE id = %s""",
                 (status, reason, p.id, engagement_id))
    if sample:
        return out
    recorded = append_event(conn, f"user:{p.id}", "engagement_status_changed", {
        "engagement_id": engagement_id, "from": current, "to": status, "reason": reason, "open_tasks": open_tasks})
    return out | {"receipt": _receipt(recorded)}
