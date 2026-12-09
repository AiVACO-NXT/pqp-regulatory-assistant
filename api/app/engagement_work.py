"""The work inside an engagement and a client's workspace: subtasks, the team's notes, each person's own work,
and who belongs to the workspace.

A subtask is work under one of the statement of work's tasks: a title, a person, a due date and a status. Its
hours count towards its task, so the estimate stays the budget. Anyone on the client's workspace who runs
engagements may add one, give it to someone and change it; a subtask with no time booked to it can be removed,
and one with time stays (void the time first). Notes are the team's own: they are never shown to the client.

Every change is recorded in the audit trail, except in a sample, where nothing happened.
"""

from datetime import date

import psycopg

from app import drafting
from app.audit import append_event
from app.engagements import (TASK_STATUSES, EngagementRefused, _engagement_for_update, _hidden_test, _receipt,
                             _runner, _staff, member_ids, members_by_client, may_run, may_see, sees_all,
                             visible_clients)

TITLE_MAX = 200
NOTE_MAX = 2000


# --- reading ------------------------------------------------------------------------------------------------

def subtasks(conn: psycopg.Connection, engagement_id: int) -> list[dict]:
    return [{"id": i, "task_id": t, "title": title, "assignee": a, "assignee_name": an,
             "due_date": d.isoformat() if d else None, "status": st, "created_by_name": cn,
             "created_at": ca.isoformat(), "changed_by_name": chn, "changed_at": cha.isoformat() if cha else None}
            for i, t, title, a, an, d, st, cn, ca, chn, cha in conn.execute(
                """SELECT s.id, s.task_id, s.title, s.assignee, a.name, s.due_date, s.status, c.name, s.created_at,
                          ch.name, s.changed_at
                     FROM engagement_subtasks s JOIN users c ON c.id = s.created_by
                     LEFT JOIN users a ON a.id = s.assignee LEFT JOIN users ch ON ch.id = s.changed_by
                    WHERE s.engagement_id = %s AND s.removed_at IS NULL ORDER BY s.task_id, s.id""", (engagement_id,))]


def notes(conn: psycopg.Connection, engagement_id: int) -> list[dict]:
    return [{"id": i, "task_id": t, "subtask_id": st, "author": a, "author_name": an, "body": b,
             "created_at": ca.isoformat()}
            for i, t, st, a, an, b, ca in conn.execute(
                """SELECT n.id, n.task_id, n.subtask_id, n.author, u.name, n.body, n.created_at
                     FROM engagement_notes n JOIN users u ON u.id = n.author
                    WHERE n.engagement_id = %s ORDER BY n.created_at DESC, n.id DESC""", (engagement_id,))]


# --- subtasks -----------------------------------------------------------------------------------------------

def _open_for_work(conn: psycopg.Connection, p: drafting.Persona, engagement_id: int) -> bool:
    """Lock the engagement and check its work may change now. Returns whether it is a sample."""
    status, _, sample = _engagement_for_update(conn, p, engagement_id)
    if status != "active":
        raise EngagementRefused(422, "This engagement is on hold: resume it to change its work." if status == "on_hold"
                                else "This engagement is completed: reopen it to change its work.")
    return sample


def _assignee(conn: psycopg.Connection, p: drafting.Persona, user_id: str | None) -> str | None:
    if not user_id:
        return None
    person = conn.execute("SELECT tenant_id, role, is_test FROM users WHERE id = %s", (user_id,)).fetchone()
    if person is None or person[0] != p.tenant_id or person[1] == "auditor" or (person[2] and user_id != p.id):
        raise EngagementRefused(422, "Choose someone on PQP's team.")
    return user_id


def _title(text: str | None) -> str:
    title = " ".join((text or "").split())[:TITLE_MAX]
    if not title:
        raise EngagementRefused(422, "Give the subtask a title.")
    return title


def _start_parent(conn: psycopg.Connection, p: drafting.Persona, task_id: int) -> None:
    conn.execute("""UPDATE engagement_tasks SET status = 'in_progress', status_changed_by = %s, status_changed_at = now()
                     WHERE id = %s AND status = 'not_started'""", (p.id, task_id))


def add_subtask(conn: psycopg.Connection, persona_id: str, engagement_id: int, task_id: int, title: str,
                assignee: str | None = None, due_date: date | None = None) -> dict:
    """Add work under one task, optionally for someone and by a date. Caller commits."""
    p = _runner(conn, persona_id)
    sample = _open_for_work(conn, p, engagement_id)
    task = conn.execute("SELECT name FROM engagement_tasks WHERE id = %s AND engagement_id = %s",
                        (task_id, engagement_id)).fetchone()
    if task is None:
        raise EngagementRefused(404, "This engagement has no such task.")
    title, assignee = _title(title), _assignee(conn, p, assignee)
    sid = conn.execute(
        """INSERT INTO engagement_subtasks (engagement_id, task_id, title, assignee, due_date, created_by)
           VALUES (%s, %s, %s, %s, %s, %s) RETURNING id""",
        (engagement_id, task_id, title, assignee, due_date, p.id)).fetchone()[0]
    out = {"id": sid, "engagement_id": engagement_id, "task_id": task_id}
    if sample:
        return out
    recorded = append_event(conn, f"user:{p.id}", "engagement_subtask_added", {
        "engagement_id": engagement_id, "subtask_id": sid, "task_id": task_id, "task": task[0], "title": title,
        "assignee": assignee, "due_date": due_date.isoformat() if due_date else None})
    return out | {"receipt": _receipt(recorded)}


CHANGEABLE = ("title", "assignee", "due_date", "status")


def change_subtask(conn: psycopg.Connection, persona_id: str, engagement_id: int, subtask_id: int,
                   changes: dict) -> dict:
    """Change a subtask's title, person, due date or status: only the fields given. Starting a subtask starts
    its task; finishing every subtask does not finish the task, which stays someone's decision. Caller commits."""
    p = _runner(conn, persona_id)
    changes = {k: v for k, v in changes.items() if k in CHANGEABLE}
    if not changes:
        raise EngagementRefused(422, "Nothing to change.")
    sample = _open_for_work(conn, p, engagement_id)
    row = conn.execute(
        """SELECT task_id, title, assignee, due_date, status FROM engagement_subtasks
            WHERE id = %s AND engagement_id = %s AND removed_at IS NULL FOR UPDATE""",
        (subtask_id, engagement_id)).fetchone()
    if row is None:
        raise EngagementRefused(404, "This engagement has no such subtask.")
    before = dict(zip(("title", "assignee", "due_date", "status"), row[1:], strict=True))
    after = dict(before)
    if "title" in changes:
        after["title"] = _title(changes["title"])
    if "assignee" in changes:
        after["assignee"] = _assignee(conn, p, changes["assignee"])
    if "due_date" in changes:
        d = changes["due_date"]
        after["due_date"] = date.fromisoformat(d) if isinstance(d, str) and d else d or None
    if "status" in changes:
        if changes["status"] not in TASK_STATUSES:
            raise EngagementRefused(422, "A subtask is not started, in progress or done.")
        after["status"] = changes["status"]
    diff = {k: {"from": before[k].isoformat() if isinstance(before[k], date) else before[k],
                "to": after[k].isoformat() if isinstance(after[k], date) else after[k]}
            for k in CHANGEABLE if before[k] != after[k]}
    out = {"id": subtask_id, "engagement_id": engagement_id, "changed": bool(diff)}
    if not diff:
        return out
    conn.execute("""UPDATE engagement_subtasks SET title = %s, assignee = %s, due_date = %s, status = %s,
                                                   changed_by = %s, changed_at = now() WHERE id = %s""",
                 (after["title"], after["assignee"], after["due_date"], after["status"], p.id, subtask_id))
    if after["status"] != "not_started":
        _start_parent(conn, p, row[0])
    if sample:
        return out
    recorded = append_event(conn, f"user:{p.id}", "engagement_subtask_changed", {
        "engagement_id": engagement_id, "subtask_id": subtask_id, "task_id": row[0], "title": after["title"],
        "changes": diff})
    return out | {"receipt": _receipt(recorded)}


def remove_subtask(conn: psycopg.Connection, persona_id: str, engagement_id: int, subtask_id: int) -> dict:
    """Remove a subtask added by mistake. Only while no live time is booked to it. Caller commits."""
    p = _runner(conn, persona_id)
    sample = _open_for_work(conn, p, engagement_id)
    row = conn.execute("""SELECT task_id, title FROM engagement_subtasks
                           WHERE id = %s AND engagement_id = %s AND removed_at IS NULL FOR UPDATE""",
                       (subtask_id, engagement_id)).fetchone()
    if row is None:
        raise EngagementRefused(404, "This engagement has no such subtask.")
    booked = conn.execute("""SELECT coalesce(sum(hours), 0) FROM engagement_time
                              WHERE subtask_id = %s AND voided_at IS NULL""", (subtask_id,)).fetchone()[0]
    if booked:
        raise EngagementRefused(422, f"{float(booked):g} hours are booked to this subtask: void them first, or mark it done.")
    conn.execute("UPDATE engagement_subtasks SET removed_by = %s, removed_at = now() WHERE id = %s", (p.id, subtask_id))
    out = {"id": subtask_id, "engagement_id": engagement_id, "removed": True}
    if sample:
        return out
    recorded = append_event(conn, f"user:{p.id}", "engagement_subtask_removed", {
        "engagement_id": engagement_id, "subtask_id": subtask_id, "task_id": row[0], "title": row[1]})
    return out | {"receipt": _receipt(recorded)}


# --- notes --------------------------------------------------------------------------------------------------

def add_note(conn: psycopg.Connection, persona_id: str, engagement_id: int, task_id: int, body: str,
             subtask_id: int | None = None) -> dict:
    """The team's note on a task or subtask: progress, a question, a blocker. Never shown to the client.
    Allowed whatever the engagement's status. Caller commits."""
    p = _runner(conn, persona_id)
    body = (body or "").strip()[:NOTE_MAX]
    if not body:
        raise EngagementRefused(422, "Write the note first.")
    _, _, sample = _engagement_for_update(conn, p, engagement_id)
    task = conn.execute("SELECT name FROM engagement_tasks WHERE id = %s AND engagement_id = %s",
                        (task_id, engagement_id)).fetchone()
    if task is None:
        raise EngagementRefused(404, "This engagement has no such task.")
    if subtask_id is not None and not conn.execute(
            "SELECT 1 FROM engagement_subtasks WHERE id = %s AND task_id = %s AND removed_at IS NULL",
            (subtask_id, task_id)).fetchone():
        raise EngagementRefused(404, "This task has no such subtask.")
    nid = conn.execute("""INSERT INTO engagement_notes (engagement_id, task_id, subtask_id, author, body)
                          VALUES (%s, %s, %s, %s, %s) RETURNING id""",
                       (engagement_id, task_id, subtask_id, p.id, body)).fetchone()[0]
    out = {"id": nid, "engagement_id": engagement_id}
    if sample:
        return out
    recorded = append_event(conn, f"user:{p.id}", "engagement_note_added", {
        "engagement_id": engagement_id, "note_id": nid, "task_id": task_id, "task": task[0], "subtask_id": subtask_id})
    return out | {"receipt": _receipt(recorded)}


# --- my work ------------------------------------------------------------------------------------------------

def my_work(conn: psycopg.Connection, persona_id: str) -> dict:
    """The viewer's own work across every client: the tasks the statement of work gives their roles, and the
    subtasks given to them, in active engagements of the workspaces they see."""
    viewer = _staff(conn, persona_id)
    clients = visible_clients(conn, viewer)
    engagements: dict[int, dict] = {}
    for eid, client, client_name, title, number, sample, created_by in conn.execute(
            """SELECT id, client_id, client_name, title, sow_number, sample, created_by FROM engagements
                WHERE tenant_id = %s AND status = 'active' ORDER BY client_name, created_at""", (viewer.tenant_id,)):
        if (clients is None or client in clients) and not _hidden_test(conn, viewer, created_by):
            engagements[eid] = {"id": eid, "client": client, "client_name": client_name, "title": title,
                                "sow_number": number, "sample": sample, "tasks": [], "subtasks": []}
    if not engagements:
        return {"engagements": [], "can_edit": drafting.may_draft(viewer)}
    ids = list(engagements)
    numbers = {tid: n for tid, n in conn.execute(
        """SELECT id, row_number() OVER (PARTITION BY engagement_id ORDER BY position)
             FROM engagement_tasks WHERE engagement_id = ANY (%s)""", (ids,))}
    used = {tid: float(h) for tid, h in conn.execute(
        """SELECT task_id, sum(hours) FROM engagement_time WHERE engagement_id = ANY (%s) AND voided_at IS NULL
            GROUP BY task_id""", (ids,))}
    sub_used = {sid: float(h) for sid, h in conn.execute(
        """SELECT subtask_id, sum(hours) FROM engagement_time
            WHERE engagement_id = ANY (%s) AND voided_at IS NULL AND subtask_id IS NOT NULL GROUP BY subtask_id""",
        (ids,))}
    for tid, eid, name, phase, hours, status, deliverable, role_name in conn.execute(
            """SELECT DISTINCT ON (t.id) t.id, t.engagement_id, t.name, t.phase, t.allocated_hours, t.status,
                      t.deliverable, m.role_name
                 FROM engagement_tasks t
                 JOIN engagement_team m ON m.engagement_id = t.engagement_id AND m.role_code = ANY (t.roles)
                WHERE t.engagement_id = ANY (%s) AND m.user_id = %s ORDER BY t.id""", (ids, viewer.id)):
        engagements[eid]["tasks"].append({
            "id": tid, "number": numbers[tid], "name": name, "phase": phase, "allocated_hours": float(hours),
            "used_hours": round(used.get(tid, 0.0), 2), "status": status, "deliverable": deliverable,
            "as_role": role_name})
    for sid, eid, tid, title, due, status, task_name in conn.execute(
            """SELECT s.id, s.engagement_id, s.task_id, s.title, s.due_date, s.status, t.name
                 FROM engagement_subtasks s JOIN engagement_tasks t ON t.id = s.task_id
                WHERE s.engagement_id = ANY (%s) AND s.assignee = %s AND s.removed_at IS NULL
                ORDER BY s.due_date NULLS LAST, s.id""", (ids, viewer.id)):
        engagements[eid]["subtasks"].append({
            "id": sid, "task_id": tid, "task_number": numbers[tid], "task_name": task_name, "title": title,
            "due_date": due.isoformat() if due else None, "status": status,
            "used_hours": round(sub_used.get(sid, 0.0), 2)})
    for e in engagements.values():
        e["tasks"].sort(key=lambda t: t["number"])
    return {"engagements": [e for e in engagements.values() if e["tasks"] or e["subtasks"]],
            "can_edit": drafting.may_draft(viewer)}


# --- client workspaces --------------------------------------------------------------------------------------

def workspaces(conn: psycopg.Connection, persona_id: str) -> list[dict]:
    """One workspace per client the viewer sees, with its engagements' figures and its members."""
    from app.engagements import list_engagements
    viewer = _staff(conn, persona_id)
    out: dict[str, dict] = {}
    for e in list_engagements(conn, persona_id):
        w = out.setdefault(e["client"], {"client": e["client"], "client_name": e["client_name"], "engagements": []})
        w["engagements"].append(e)
    names = dict(conn.execute("SELECT id, name FROM users WHERE tenant_id = %s", (viewer.tenant_id,)).fetchall())
    every = members_by_client(conn, viewer.tenant_id, list(out))   # one query for every workspace
    for w in out.values():
        members = every.get(w["client"], {})
        # someone who holds two roles has an account for each: they are listed once
        once = {names.get(u, u).lower(): {"user_id": u, "user_name": names.get(u, u)} for u in sorted(members)}
        w["members"] = sorted(once.values(), key=lambda m: m["user_name"])
        w["is_member"] = viewer.id in members
    return sorted(out.values(), key=lambda w: w["client_name"].lower())


def workspace(conn: psycopg.Connection, persona_id: str, client_id: str) -> dict | None:
    """A client's workspace: its engagements, its members and why each is one, who may be added, the client's
    contacts in the client area and the status reports lately written or sent."""
    from app import client_area, client_portal, reports
    from app.engagements import list_engagements
    viewer = _staff(conn, persona_id)
    if not may_see(conn, viewer, client_id):
        return None
    listed = list_engagements(conn, persona_id, client_id)
    if not listed:
        return None
    members = member_ids(conn, viewer.tenant_id, client_id)
    people = {uid: (name, title, role) for uid, name, title, role in conn.execute(
        """SELECT id, name, title, role FROM users WHERE tenant_id = %s AND (NOT is_test OR id = %s) ORDER BY name""",
        (viewer.tenant_id, viewer.id))}
    roles: dict[str, list[str]] = {}
    for uid, role_name, title in conn.execute(
            """SELECT m.user_id, m.role_name, e.title FROM engagement_team m JOIN engagements e ON e.id = m.engagement_id
                WHERE e.tenant_id = %s AND e.client_id = %s AND m.user_id IS NOT NULL ORDER BY e.created_at""",
            (viewer.tenant_id, client_id)):
        roles.setdefault(uid, []).append(f"{role_name}, {title}")
    # someone who holds two roles has an account for each: they are listed once, with what both accounts do
    by_name: dict[str, dict] = {}
    for u, why in sorted(members.items()):
        name = people.get(u, (u, "", ""))[0]
        m = by_name.setdefault(name.lower(), {"user_id": u, "user_name": name, "title": people.get(u, ("", "", ""))[1],
                                              "added": False, "on_team": False, "started": False, "roles": []})
        if "added" in why:   # the account added by hand is the one to take off
            m["user_id"] = u
        m["added"] |= "added" in why
        m["on_team"] |= "team" in why
        m["started"] |= "started" in why
        m["roles"] += roles.get(u, [])
    member_list = sorted(by_name.values(), key=lambda m: m["user_name"])
    names_in = set(by_name)
    can_edit = may_run(conn, viewer, client_id)
    return {"client": client_id, "client_name": listed[0]["client_name"], "engagements": listed,
            "members": member_list, "can_edit": can_edit, "sees_all": sees_all(viewer),
            "addable": list({n.lower(): {"id": uid, "name": n, "title": t} for uid, (n, t, r) in people.items()
                             if n.lower() not in names_in and r != "auditor"}.values()) if can_edit else [],
            "contacts": client_area.contacts(conn, viewer.tenant_id, client_id),
            "reports": reports.listing(conn, [e["id"] for e in listed], limit=8),
            "client_updates": client_portal.workspace_updates(conn, [e["id"] for e in listed])}


def _workspace_runner(conn: psycopg.Connection, persona_id: str, client_id: str) -> drafting.Persona:
    p = _runner(conn, persona_id)
    if not conn.execute("SELECT 1 FROM engagements WHERE tenant_id = %s AND client_id = %s LIMIT 1",
                        (p.tenant_id, client_id)).fetchone() or not may_see(conn, p, client_id):
        raise EngagementRefused(404, "No workspace for this client is visible to you.")
    if not may_run(conn, p, client_id):
        raise EngagementRefused(403, "Only members of this client's workspace can change it.")
    return p


def add_member(conn: psycopg.Connection, persona_id: str, client_id: str, user_id: str) -> dict:
    """Add a PQP person to a client's workspace. Caller commits."""
    p = _workspace_runner(conn, persona_id, client_id)
    _assignee(conn, p, user_id)
    if not user_id:
        raise EngagementRefused(422, "Choose someone on PQP's team.")
    added = conn.execute(
        """INSERT INTO engagement_workspace_members (tenant_id, client_id, user_id, added_by) VALUES (%s, %s, %s, %s)
           ON CONFLICT DO NOTHING RETURNING user_id""", (p.tenant_id, client_id, user_id, p.id)).fetchone()
    out = {"client": client_id, "user_id": user_id, "changed": bool(added)}
    if not added:
        return out
    recorded = append_event(conn, f"user:{p.id}", "engagement_workspace_member_added",
                            {"client": client_id, "user": user_id})
    return out | {"receipt": _receipt(recorded)}


def remove_member(conn: psycopg.Connection, persona_id: str, client_id: str, user_id: str) -> dict:
    """Take someone added by hand off a client's workspace. People named on a team stay members while they are
    named; whoever started an engagement stays one. Caller commits."""
    p = _workspace_runner(conn, persona_id, client_id)
    removed = conn.execute(
        """DELETE FROM engagement_workspace_members WHERE tenant_id = %s AND client_id = %s AND user_id = %s
           RETURNING user_id""", (p.tenant_id, client_id, user_id)).fetchone()
    if not removed:
        raise EngagementRefused(404, "This person was not added to the workspace by hand.")
    still = member_ids(conn, p.tenant_id, client_id).get(user_id, set())
    recorded = append_event(conn, f"user:{p.id}", "engagement_workspace_member_removed",
                            {"client": client_id, "user": user_id, "still_member_as": sorted(still)})
    return {"client": client_id, "user_id": user_id, "changed": True, "still_member": bool(still),
            "receipt": _receipt(recorded)}

