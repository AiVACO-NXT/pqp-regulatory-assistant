"""Sample engagements for demonstrations, built from the statement of work templates' own estimates.

They are marked as samples, have no signed statement of work behind them and are never written to the audit
trail, because nothing in them happened. The clients are the demo's fictional ones; the team is PQP's own.

    uv run python -m app.demo_engagements            # add the samples (replaces earlier ones)
    uv run python -m app.demo_engagements --remove   # take them out again
"""

import sys
from datetime import date, timedelta

import psycopg

from app import drafting, estimate
from app.db import connect
from app.engagements import plan_from_estimate

# Each sample: the template whose estimate it follows, the client, its title and start, its status, who does
# the roles (in order of hours, most first; None leaves a role to name) and how far the work has got
# (tasks done, then tasks in progress, counted in plan order), and the share of the allocated hours already
# booked, spread over the started tasks as daily entries: enough to show each health label.
SAMPLES = [
    {"template": "project-sow", "client": "halcyra", "by": "consultant-halcyra",
     "title": "Quality system remediation for BLF-201 clinical supply", "start": date(2026, 10, 5), "status": "active",
     "team": ["consultant-halcyra", "consultant-halcyra-2", "pqp-team", "consultant-halcyra", None, "qp-reviewer"],
     "done": 5, "in_progress": 2, "used": 0.78},
    {"template": "audit-sow", "client": "ferrowmoor", "by": "consultant-ferrowmoor",
     "title": "Supplier audit of the sterile fill and finish site", "start": date(2026, 11, 16), "status": "active",
     "team": ["consultant-ferrowmoor", None, "consultant-ferrowmoor-2"], "done": 1, "in_progress": 1, "used": 0.93},
    {"template": "audit-sow", "client": "halcyra", "by": "consultant-halcyra-2",
     "title": "Requalification audit of the secondary packaging site", "start": date(2026, 6, 1), "status": "completed",
     "team": ["consultant-halcyra-2", "qp-reviewer", "consultant-halcyra"], "done": 99, "in_progress": 0, "used": 0.96},
    {"template": "project-sow", "client": "ferrowmoor", "by": "consultant-ferrowmoor-2",
     "title": "Data integrity gap assessment for the QC laboratory", "start": date(2027, 1, 11), "status": "on_hold",
     "team": ["consultant-ferrowmoor-2", "consultant-ferrowmoor"], "done": 0, "in_progress": 0, "used": 0},
]


def remove(conn: psycopg.Connection) -> int:
    return conn.execute("DELETE FROM engagements WHERE sample").rowcount


def add(conn: psycopg.Connection) -> list[int]:
    """Replace any earlier samples with a fresh set. Caller commits."""
    remove(conn)
    ids = []
    for spec in SAMPLES:
        template = drafting.load_template(spec["template"])
        tasks, roles = plan_from_estimate(estimate.compute(None, template, {}))
        eid = conn.execute(
            """INSERT INTO engagements (tenant_id, client_id, client_name, sow_seq, sow_number, sow_version, title,
                                        start_date, status, created_by, sample)
               VALUES ('pqp', %s, %s, NULL, 'Sample', 1, %s, %s, %s, %s, true) RETURNING id""",
            (spec["client"], drafting.client_name(spec["client"]), spec["title"], spec["start"], spec["status"],
             spec["by"]),
        ).fetchone()[0]
        with conn.cursor() as cur:
            cur.executemany(
                """INSERT INTO engagement_tasks (engagement_id, position, phase_id, phase, phase_start_week, phase_weeks,
                                                 line_id, name, deliverable, allocated_hours, roles, status)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                [(eid, i, t["phase_id"], t["phase"], t["phase_start_week"], t["phase_weeks"], t["line_id"], t["name"],
                  t["deliverable"], t["allocated_hours"], t["roles"],
                  "done" if i < spec["done"] else "in_progress" if i < spec["done"] + spec["in_progress"] else "not_started")
                 for i, t in enumerate(tasks)])
            people = spec["team"] + [None] * len(roles)
            ordered = sorted(roles, key=lambda r: -r["allocated_hours"])
            cur.executemany(
                """INSERT INTO engagement_team (engagement_id, role_code, role_name, allocated_hours, user_id)
                   VALUES (%s, %s, %s, %s, %s)""",
                [(eid, r["role_code"], r["role_name"], r["allocated_hours"], people[i]) for i, r in enumerate(ordered)])
            _book_time(cur, eid, spec, people[0] or spec["by"])
            _date_statuses(cur, eid, spec["by"])
            _add_work(cur, eid, spec)
        ids.append(eid)
    return ids


def _book_time(cur, eid: int, spec: dict, lead: str) -> None:
    """Daily entries of up to 7.5 hours on the started tasks, weekdays from each phase's start, none after today."""
    if not spec["used"]:
        return
    cur.execute("""SELECT t.id, t.allocated_hours, t.status, t.phase_start_week, e.start_date
                     FROM engagement_tasks t JOIN engagements e ON e.id = t.engagement_id
                    WHERE t.engagement_id = %s AND t.status <> 'not_started' ORDER BY t.position""", (eid,))
    started = cur.fetchall()
    cur.execute("SELECT user_id FROM engagement_team WHERE engagement_id = %s AND user_id IS NOT NULL "
                "ORDER BY allocated_hours DESC", (eid,))
    team = [r[0] for r in cur.fetchall()] or [lead]
    cur.execute("SELECT sum(allocated_hours) FROM engagement_tasks WHERE engagement_id = %s", (eid,))
    target = float(cur.fetchone()[0]) * spec["used"]
    weight = {tid: float(h) * (1 if status == "done" else 0.5) for tid, h, status, _, _ in started}
    rows, today = [], date.today()
    for i, (tid, _, _, week, begins) in enumerate(started):
        left = round(target * weight[tid] / sum(weight.values()), 2)
        day = begins + timedelta(weeks=week)
        while left > 0 and day <= today:
            if day.weekday() < 5:
                hours = min(7.5, left)
                rows.append((eid, tid, team[i % len(team)], day, hours, None, spec["by"]))
                left = round(left - hours, 2)
            day += timedelta(days=1)
    cur.executemany("""INSERT INTO engagement_time (engagement_id, task_id, user_id, work_date, hours, note, created_by)
                       VALUES (%s, %s, %s, %s, %s, %s, %s)""", rows)


def _date_statuses(cur, eid: int, by: str) -> None:
    """Date each started task's status as if it was set in the app: a finished task on the last day time was
    booked on it, one in progress on the first, so reports can say what was finished in their period."""
    cur.execute("""UPDATE engagement_tasks t
                      SET status_changed_by = %s,
                          status_changed_at = (SELECT CASE WHEN t.status = 'done' THEN max(m.work_date)
                                                           ELSE min(m.work_date) END
                                                 FROM engagement_time m WHERE m.task_id = t.id) + time '17:00'
                    WHERE t.engagement_id = %s AND t.status <> 'not_started'""", (by, eid))


# Subtasks under the first tasks still open, for whoever does the task's first role (else the lead), with notes
# and an update to the client, so the workspace shows work in flight. Only for samples under way.
SUBTASKS = [("Draft the first version", "in_progress", 3), ("Review with the client's process owner", "not_started", 10),
            ("Revise after review comments", "not_started", 17)]
NOTES = ["Draft is about half done; waiting on the last two SOPs from the client.",
         "Client asked to move the review to next Tuesday."]
UPDATES = {
    "Quality system remediation for BLF-201 clinical supply": [
        (21, "The gap assessment report has been delivered and walked through with your QA lead. We have started the "
             "SOP updates: the first four are drafted and with your process owners for review."),
        (6, "Remediation is under way. We are waiting on the deviation and change control SOP templates from your "
            "document control team; once they arrive we can finish the remaining six SOPs.")],
    "Supplier audit of the sterile fill and finish site": [
        (3, "The audit plan and agenda were agreed with the site. The onsite visit is scheduled; we will share the "
            "first observations at the closing meeting.")],
}


def _add_work(cur, eid: int, spec: dict) -> None:
    if spec["status"] != "active":
        return
    cur.execute("""SELECT t.id, t.roles FROM engagement_tasks t WHERE t.engagement_id = %s AND t.status <> 'done'
                    ORDER BY t.position LIMIT 2""", (eid,))
    open_tasks = cur.fetchall()
    cur.execute("SELECT role_code, user_id FROM engagement_team WHERE engagement_id = %s", (eid,))
    team = dict(cur.fetchall())
    today = date.today()
    for tid, roles in open_tasks:
        person = next((team[c] for c in roles if team.get(c)), spec["by"])
        for title, status, due_in in SUBTASKS:
            cur.execute("""INSERT INTO engagement_subtasks (engagement_id, task_id, title, assignee, due_date, status,
                                                            created_by) VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING id""",
                        (eid, tid, title, person, today + timedelta(days=due_in), status, spec["by"]))
        for i, body in enumerate(NOTES):
            cur.execute("""INSERT INTO engagement_notes (engagement_id, task_id, author, body, created_at)
                           VALUES (%s, %s, %s, %s, now() - make_interval(days => %s))""", (eid, tid, person, body, 2 - i))
    for days_ago, body in UPDATES.get(spec["title"], []):
        cur.execute("""INSERT INTO engagement_client_updates (engagement_id, body, author, created_at)
                       VALUES (%s, %s, %s, now() - make_interval(days => %s))""", (eid, body, spec["by"], days_ago))


def main() -> None:
    with connect() as conn:
        if "--remove" in sys.argv[1:]:
            print(f"removed {remove(conn)} sample engagement(s)")
        else:
            print(f"added sample engagements {add(conn)}")
        conn.commit()


if __name__ == "__main__":
    main()
