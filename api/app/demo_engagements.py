"""Sample engagements for demonstrations, built from the statement of work templates' own estimates.

They are marked as samples, have no signed statement of work behind them and are never written to the audit
trail, because nothing in them happened. The clients are the demo's fictional ones; the team is PQP's own.

    uv run python -m app.demo_engagements            # add the samples (replaces earlier ones)
    uv run python -m app.demo_engagements --remove   # take them out again
"""

import sys
from datetime import date

import psycopg

from app import drafting, estimate
from app.db import connect
from app.engagements import plan_from_estimate

# Each sample: the template whose estimate it follows, the client, its title and start, its status, who does
# the roles (in order of hours, most first; None leaves a role to name) and how far the work has got
# (tasks done, then tasks in progress, counted in plan order).
SAMPLES = [
    {"template": "project-sow", "client": "halcyra", "by": "consultant-halcyra",
     "title": "Quality system remediation for BLF-201 clinical supply", "start": date(2026, 10, 5), "status": "active",
     "team": ["consultant-halcyra", "consultant-halcyra-2", "pqp-team", "consultant-halcyra", None, "qp-reviewer"],
     "done": 5, "in_progress": 2},
    {"template": "audit-sow", "client": "ferrowmoor", "by": "consultant-ferrowmoor",
     "title": "Supplier audit of the sterile fill and finish site", "start": date(2026, 11, 16), "status": "active",
     "team": ["consultant-ferrowmoor", None, "consultant-ferrowmoor-2"], "done": 1, "in_progress": 1},
    {"template": "audit-sow", "client": "halcyra", "by": "consultant-halcyra-2",
     "title": "Requalification audit of the secondary packaging site", "start": date(2026, 6, 1), "status": "completed",
     "team": ["consultant-halcyra-2", "qp-reviewer", "consultant-halcyra"], "done": 99, "in_progress": 0},
    {"template": "project-sow", "client": "ferrowmoor", "by": "consultant-ferrowmoor-2",
     "title": "Data integrity gap assessment for the QC laboratory", "start": date(2027, 1, 11), "status": "on_hold",
     "team": ["consultant-ferrowmoor-2", "consultant-ferrowmoor"], "done": 0, "in_progress": 0},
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
                                                 line_id, name, deliverable, allocated_hours, status)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                [(eid, i, t["phase_id"], t["phase"], t["phase_start_week"], t["phase_weeks"], t["line_id"], t["name"],
                  t["deliverable"], t["allocated_hours"],
                  "done" if i < spec["done"] else "in_progress" if i < spec["done"] + spec["in_progress"] else "not_started")
                 for i, t in enumerate(tasks)])
            people = spec["team"] + [None] * len(roles)
            ordered = sorted(roles, key=lambda r: -r["allocated_hours"])
            cur.executemany(
                """INSERT INTO engagement_team (engagement_id, role_code, role_name, allocated_hours, user_id)
                   VALUES (%s, %s, %s, %s, %s)""",
                [(eid, r["role_code"], r["role_name"], r["allocated_hours"], people[i]) for i, r in enumerate(ordered)])
        ids.append(eid)
    return ids


def main() -> None:
    with connect() as conn:
        if "--remove" in sys.argv[1:]:
            print(f"removed {remove(conn)} sample engagement(s)")
        else:
            print(f"added sample engagements {add(conn)}")
        conn.commit()


if __name__ == "__main__":
    main()
