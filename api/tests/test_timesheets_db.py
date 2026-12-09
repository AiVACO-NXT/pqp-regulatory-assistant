"""Time on an engagement against the database: logged, voided and imported, each recorded; hours used and the
tasks it starts; the checks that keep a timesheet honest. Every test runs in a transaction that is rolled back.

    RUN_DB_TESTS=1 uv run pytest -q tests/test_timesheets_db.py
"""

from datetime import date

import pytest

from app import timesheets
from app.engagements import EngagementRefused, detail, list_engagements, set_status, start
from tests.test_engagements_db import AUTHOR, _member_of_sample_clients, _sow, conn, pytestmark  # noqa: F401  (fixture and skip marker)

TODAY = date(2026, 12, 4)


def _engagement(conn):
    eid = start(conn, AUTHOR, _sow(conn))["id"]
    tasks = [t for p in detail(conn, AUTHOR, eid)["phases"] for t in p["tasks"]]
    return eid, tasks


def _audit(conn, receipt):
    return conn.execute("SELECT event_type, payload FROM audit_log WHERE seq = %s", (receipt["audit_seq"],)).fetchone()


def test_logging_time_books_it_starts_the_task_and_is_recorded(conn):
    eid, tasks = _engagement(conn)
    done = timesheets.log(conn, AUTHOR, eid, tasks[0]["id"], "consultant-halcyra", date(2026, 12, 2), 2.5, " Kick-off ",
                          today=TODAY)
    assert done["task_started"]
    kind, payload = _audit(conn, done["receipt"])
    assert kind == "engagement_time_logged" and payload["hours"] == 2.5 and payload["note"] == "Kick-off"
    eng = detail(conn, AUTHOR, eid)
    first = eng["phases"][0]["tasks"][0]
    assert first["status"] == "in_progress" and first["used_hours"] == 2.5
    assert eng["used_hours"] == 2.5 and eng["last_time_on"] == "2026-12-02"
    assert eng["time_by_person"] == [{"user_id": "consultant-halcyra", "user_name": eng["time"][0]["user_name"], "hours": 2.5}]
    assert next(e for e in list_engagements(conn, AUTHOR) if e["id"] == eid)["used_hours"] == 2.5


def test_logging_refuses_what_cannot_be_right(conn):
    eid, tasks = _engagement(conn)
    t = tasks[0]["id"]
    cases = [
        dict(task_id=0), dict(user_id="pqp-auditor"), dict(user_id="no-one"), dict(hours=0), dict(hours=25),
        dict(work_date=date(2026, 12, 5)),
    ]
    for case in cases:
        args = dict(task_id=t, user_id="consultant-halcyra", work_date=date(2026, 12, 3), hours=1.0) | case
        with pytest.raises(EngagementRefused):
            timesheets.log(conn, AUTHOR, eid, args["task_id"], args["user_id"], args["work_date"], args["hours"], None,
                           today=TODAY)
    timesheets.log(conn, AUTHOR, eid, t, "consultant-halcyra", date(2026, 12, 3), 20, None, today=TODAY)
    with pytest.raises(EngagementRefused) as e:   # more than a day's hours for one person
        timesheets.log(conn, AUTHOR, eid, tasks[1]["id"], "consultant-halcyra", date(2026, 12, 3), 5, None, today=TODAY)
    assert "25 hours" in e.value.message
    with pytest.raises(EngagementRefused) as e:
        timesheets.log(conn, "pqp-auditor", eid, t, "consultant-halcyra", date(2026, 12, 2), 1, None, today=TODAY)
    assert e.value.status == 403
    set_status(conn, AUTHOR, eid, "on_hold", "Waiting for the client")
    with pytest.raises(EngagementRefused) as e:
        timesheets.log(conn, AUTHOR, eid, t, "consultant-halcyra", date(2026, 12, 2), 1, None, today=TODAY)
    assert "resume" in e.value.message


def test_a_voided_entry_stays_on_record_but_no_longer_counts(conn):
    eid, tasks = _engagement(conn)
    entry = timesheets.log(conn, AUTHOR, eid, tasks[0]["id"], "consultant-halcyra", date(2026, 12, 1), 4, None, today=TODAY)["id"]
    with pytest.raises(EngagementRefused):
        timesheets.void(conn, AUTHOR, eid, entry, " ")
    done = timesheets.void(conn, AUTHOR, eid, entry, "Booked to the wrong engagement")
    kind, payload = _audit(conn, done["receipt"])
    assert kind == "engagement_time_voided" and payload["hours"] == 4
    eng = detail(conn, AUTHOR, eid)
    assert eng["used_hours"] == 0 and eng["time"][0]["voided"] and eng["time"][0]["void_reason"].startswith("Booked")
    with pytest.raises(EngagementRefused) as e:
        timesheets.void(conn, AUTHOR, eid, entry, "again")
    assert e.value.status == 409


SHEET = """Date,Person,Task,Hours,Note
2026-12-01,Andrew Lovell,Task 1,3,Kick-off
01/12/2026,consultant-halcyra,2,1:30,
,,Task 3,,
2026-12-02,Damian Larrington,Task 2,2,Review
"""


def test_a_timesheet_is_checked_then_imported_whole_and_not_twice(conn):
    eid, tasks = _engagement(conn)
    content = SHEET.encode()
    checked = timesheets.check(conn, AUTHOR, eid, content, "december.csv", today=TODAY)
    assert checked["entries"] == 3 and checked["hours"] == 6.5 and checked["problems"] == 0
    assert [r["line"] for r in checked["rows"]] == [2, 3, 5]      # the unfilled template row is skipped
    assert checked["rows"][1]["task_id"] == tasks[1]["id"] and checked["rows"][1]["hours"] == 1.5
    assert detail(conn, AUTHOR, eid)["used_hours"] == 0              # checking records nothing
    done = timesheets.import_timesheet(conn, AUTHOR, eid, content, "december.csv", today=TODAY)
    assert done["entries"] == 3 and done["tasks_started"] == 2
    kind, payload = _audit(conn, done["receipt"])
    assert kind == "engagement_timesheet_imported" and payload["hours"] == 6.5 and payload["from"] == "2026-12-01"
    eng = detail(conn, AUTHOR, eid)
    assert eng["used_hours"] == 6.5 and len(eng["imports"]) == 1 and all(t["imported"] for t in eng["time"])
    again = timesheets.check(conn, AUTHOR, eid, content, "december.csv", today=TODAY)
    assert again["already_imported"] and again["duplicates"] == 3
    with pytest.raises(EngagementRefused) as e:
        timesheets.import_timesheet(conn, AUTHOR, eid, content, "december.csv", today=TODAY)
    assert e.value.status == 409


def test_a_timesheet_with_any_bad_row_imports_nothing(conn):
    eid, _ = _engagement(conn)
    content = (SHEET + "2026-12-09,Andrew Lovell,Task 1,2,\nyesterday,Nobody,Task 99,lots,\n").encode()
    checked = timesheets.check(conn, AUTHOR, eid, content, "bad.csv", today=TODAY)
    assert checked["problems"] == 2
    bad = checked["rows"][-1]["problems"]
    assert len(bad) == 4 and any("not a date" in p for p in bad) and any("no task 99" in p for p in bad)
    assert "future" in checked["rows"][-2]["problems"][0]
    with pytest.raises(EngagementRefused) as e:
        timesheets.import_timesheet(conn, AUTHOR, eid, content, "bad.csv", today=TODAY)
    assert "Nothing was imported" in e.value.message
    assert detail(conn, AUTHOR, eid)["used_hours"] == 0


def test_the_template_lists_every_task_and_reads_back(conn):
    eid, tasks = _engagement(conn)
    content, name = timesheets.template(conn, AUTHOR, eid)
    assert name.endswith(".xlsx")
    rows = timesheets._rows(content, name)
    head, cols = timesheets._columns(rows)
    listed = [r[cols["task"]] for r in rows[head + 1:] if r[cols["task"]]]
    assert len(listed) == len(tasks) and listed[0].startswith("Task 1 · ")
    checked = timesheets.check(conn, AUTHOR, eid, content, name, today=TODAY)
    assert checked["entries"] == 0 and checked["problems"] == 0     # an unfilled template books nothing


def test_time_on_a_sample_is_not_recorded(conn):
    from app import demo_engagements
    eid = demo_engagements.add(conn)[0]
    _member_of_sample_clients(conn)
    task = next(t for p in detail(conn, AUTHOR, eid)["phases"] for t in p["tasks"])
    before = conn.execute("SELECT max(seq) FROM audit_log").fetchone()[0]
    entry = timesheets.log(conn, AUTHOR, eid, task["id"], "consultant-halcyra", date(2026, 12, 1), 1, None, today=TODAY)
    timesheets.void(conn, AUTHOR, eid, entry["id"], "Demonstration")
    assert conn.execute("SELECT max(seq) FROM audit_log").fetchone()[0] == before
