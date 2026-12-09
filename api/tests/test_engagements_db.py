"""Engagements against the database: started from an approved statement of work only, once, with its plan,
team places and audit entry; who may start, read and staff one. Every test runs in a transaction that is rolled
back, so nothing is left behind.

    RUN_DB_TESTS=1 uv run pytest -q tests/test_engagements_db.py
"""

import os
from datetime import date

import pytest

from app import drafting
from app.db import connect
from app.engagements import (EngagementRefused, assign, detail, for_sow, list_engagements, set_status, set_task_status,
                             start)
from app.review import hash_password

pytestmark = pytest.mark.skipif(not os.environ.get("RUN_DB_TESTS"), reason="set RUN_DB_TESTS=1 to run")

TODAY = date(2026, 11, 22)
AUTHOR = "test-consultant-halcyra"
SIGNER, PASSWORD = "tmp-engagement-signer", "a-test-password-123"
INPUTS = {
    "client_ref": {"value": "BLF-AUD-0142"},
    "site": {"value": "Ashford Biomanufacturing, Inc."},
    "audit_start": {"value": "2027-03-02"},
    "audit_end": {"value": "2027-03-03"},
    "audit_mode": {"value": "Onsite"},
    "audit_scope": {"value": "Requalification of fill and finish for BLF-201"},
    "sign_by": {"value": "2027-02-01"},
}


@pytest.fixture
def conn():
    with connect() as c:
        try:
            yield c
        finally:
            c.rollback()


def _signer(conn):
    conn.execute("""INSERT INTO users (id, name, title, role, tenant_id, client_ids, can_sign, teams, is_test,
                                       signing_password_hash)
                    VALUES (%s, 'Temporary Signer', 'Test signer', 'qa_manager', 'pqp', '{halcyra}', true, '{}',
                            true, %s)""", (SIGNER, hash_password(PASSWORD)))


def _sow(conn, approve: bool = True) -> int:
    seq = drafting.generate(conn, AUTHOR, "audit-sow", "halcyra", INPUTS, TODAY)["seq"]
    if approve:
        _signer(conn)
        drafting.review_draft(conn, SIGNER, seq, "approve", PASSWORD, None)
    return seq


def test_an_approved_statement_of_work_starts_an_engagement_with_its_plan(conn):
    seq = _sow(conn)
    payload = conn.execute("SELECT payload FROM audit_log WHERE seq = %s", (seq,)).fetchone()[0]
    started = start(conn, AUTHOR, seq)
    eng = detail(conn, AUTHOR, started["id"])
    assert eng["sow_seq"] == seq and eng["sow_number"] == payload["number"] and eng["client"] == "halcyra"
    assert eng["title"] == "Requalification of fill and finish for BLF-201"
    assert eng["allocated_hours"] == payload["estimate"]["totals"]["hours"]
    assert sum(p["allocated_hours"] for p in eng["phases"]) == pytest.approx(eng["allocated_hours"])
    assert {m["role_code"] for m in eng["team"]} == {r["code"] for r in payload["estimate"]["by_role"]}
    assert all(m["user_id"] is None for m in eng["team"])
    assert eng["status"] == "active" and eng["can_edit"]
    entry = conn.execute("SELECT event_type, payload FROM audit_log WHERE seq = %s",
                         (started["receipt"]["audit_seq"],)).fetchone()
    assert entry[0] == "engagement_started" and entry[1]["engagement_id"] == started["id"]
    assert for_sow(conn, AUTHOR, seq)["id"] == started["id"]
    assert started["id"] in {e["id"] for e in list_engagements(conn, AUTHOR)}


def test_the_start_date_moves_every_phase(conn):
    seq = _sow(conn)
    eng = detail(conn, AUTHOR, start(conn, AUTHOR, seq, date(2027, 4, 5))["id"])
    assert eng["start_date"] == "2027-04-05"
    assert eng["phases"][0]["start"] == "2027-04-05"


def test_only_an_approved_statement_of_work_starts_one_and_only_once(conn):
    pending = _sow(conn, approve=False)
    with pytest.raises(EngagementRefused) as e:
        start(conn, AUTHOR, pending)
    assert e.value.status == 422
    seq = _sow(conn)
    start(conn, AUTHOR, seq)
    with pytest.raises(EngagementRefused) as e:
        start(conn, AUTHOR, seq)
    assert e.value.status == 409


def test_auditors_read_engagements_but_do_not_start_or_staff_them(conn):
    seq = _sow(conn)
    with pytest.raises(EngagementRefused) as e:
        start(conn, "pqp-auditor", seq)
    assert e.value.status == 403
    eid = start(conn, AUTHOR, seq)["id"]
    role = detail(conn, AUTHOR, eid)["team"][0]["role_code"]
    with pytest.raises(EngagementRefused):
        assign(conn, "pqp-auditor", eid, role, "consultant-halcyra")


def test_naming_the_team_is_recorded_and_only_pqp_people_qualify(conn):
    eid = start(conn, AUTHOR, _sow(conn))["id"]
    role = detail(conn, AUTHOR, eid)["team"][0]["role_code"]
    done = assign(conn, AUTHOR, eid, role, "consultant-halcyra")
    assert done["changed"]
    entry = conn.execute("SELECT event_type, payload FROM audit_log WHERE seq = %s",
                         (done["receipt"]["audit_seq"],)).fetchone()
    assert entry[0] == "engagement_team_assigned" and entry[1]["to"] == "consultant-halcyra"
    member = next(m for m in detail(conn, AUTHOR, eid)["team"] if m["role_code"] == role)
    assert member["user_name"] and member["user_id"] == "consultant-halcyra"
    assert not assign(conn, AUTHOR, eid, role, "consultant-halcyra")["changed"]
    for nobody in ("pqp-auditor", "no-such-person"):
        with pytest.raises(EngagementRefused):
            assign(conn, AUTHOR, eid, role, nobody)
    with pytest.raises(EngagementRefused) as e:
        assign(conn, AUTHOR, eid, "NOPE", "consultant-halcyra")
    assert e.value.status == 404
    assert assign(conn, AUTHOR, eid, role, None)["changed"]


def _member_of_sample_clients(conn):
    """The test author joins the sample clients' workspaces, as the samples are started by PQP's own people."""
    for client in ("halcyra", "ferrowmoor"):
        conn.execute("""INSERT INTO engagement_workspace_members (tenant_id, client_id, user_id, added_by)
                        VALUES ('pqp', %s, %s, %s) ON CONFLICT DO NOTHING""", (client, AUTHOR, AUTHOR))


def test_sample_engagements_are_marked_have_no_statement_of_work_and_come_out_again(conn):
    from app import demo_engagements
    ids = demo_engagements.add(conn)
    _member_of_sample_clients(conn)
    listed = {e["id"]: e for e in list_engagements(conn, AUTHOR)}
    assert set(ids) <= set(listed)
    for eid in ids:
        assert listed[eid]["sample"] and listed[eid]["sow_seq"] is None
    assert {listed[eid]["status"] for eid in ids} == {"active", "on_hold", "completed"}
    done = detail(conn, AUTHOR, ids[2])   # the completed one
    assert all(t["status"] == "done" for p in done["phases"] for t in p["tasks"])
    assert not conn.execute("SELECT 1 FROM audit_log WHERE event_type LIKE 'engagement_%%' AND (payload ->> 'engagement_id')::bigint = ANY (%s)",
                            (ids,)).fetchone()
    assert demo_engagements.remove(conn) == len(ids)
    assert not {e["id"] for e in list_engagements(conn, AUTHOR)} & set(ids)


def test_changing_a_sample_teams_is_not_recorded(conn):
    from app import demo_engagements
    eid = demo_engagements.add(conn)[0]
    _member_of_sample_clients(conn)
    role = detail(conn, AUTHOR, eid)["team"][-1]["role_code"]
    before = conn.execute("SELECT max(seq) FROM audit_log").fetchone()[0]
    assert assign(conn, AUTHOR, eid, role, "consultant-halcyra")["changed"]
    assert conn.execute("SELECT max(seq) FROM audit_log").fetchone()[0] == before


def _task(conn, eid, n=0):
    return [t for p in detail(conn, AUTHOR, eid)["phases"] for t in p["tasks"]][n]


def test_a_task_moves_through_its_statuses_and_each_move_is_recorded(conn):
    eid = start(conn, AUTHOR, _sow(conn))["id"]
    task = _task(conn, eid)
    done = set_task_status(conn, AUTHOR, eid, task["id"], "in_progress")
    entry = conn.execute("SELECT event_type, payload FROM audit_log WHERE seq = %s",
                         (done["receipt"]["audit_seq"],)).fetchone()
    assert entry[0] == "engagement_task_status_changed"
    assert entry[1]["from"] == "not_started" and entry[1]["to"] == "in_progress" and entry[1]["task"] == task["name"]
    assert not set_task_status(conn, AUTHOR, eid, task["id"], "in_progress")["changed"]
    set_task_status(conn, AUTHOR, eid, task["id"], "done")
    after = _task(conn, eid)
    assert after["status"] == "done" and after["status_changed_by_name"] and after["status_changed_at"]
    eng = detail(conn, AUTHOR, eid)
    assert eng["tasks_done"] == 1 and eng["done_hours"] == pytest.approx(task["allocated_hours"])
    for bad in ("finished", ""):
        with pytest.raises(EngagementRefused) as e:
            set_task_status(conn, AUTHOR, eid, task["id"], bad)
        assert e.value.status == 422
    with pytest.raises(EngagementRefused) as e:
        set_task_status(conn, AUTHOR, eid, 0, "done")
    assert e.value.status == 404
    with pytest.raises(EngagementRefused) as e:
        set_task_status(conn, "pqp-auditor", eid, task["id"], "not_started")
    assert e.value.status == 403


def test_holding_completing_and_reopening_need_a_reason_and_freeze_the_tasks(conn):
    eid = start(conn, AUTHOR, _sow(conn))["id"]
    task = _task(conn, eid)
    with pytest.raises(EngagementRefused) as e:
        set_status(conn, AUTHOR, eid, "on_hold", "  ")
    assert e.value.status == 422
    held = set_status(conn, AUTHOR, eid, "on_hold", "Waiting for the client's batch records")
    entry = conn.execute("SELECT event_type, payload FROM audit_log WHERE seq = %s",
                         (held["receipt"]["audit_seq"],)).fetchone()
    assert entry[0] == "engagement_status_changed" and entry[1]["to"] == "on_hold"
    assert entry[1]["open_tasks"] == detail(conn, AUTHOR, eid)["tasks"]
    eng = detail(conn, AUTHOR, eid)
    assert eng["status"] == "on_hold" and eng["status_reason"].startswith("Waiting") and eng["status_changed_by_name"]
    with pytest.raises(EngagementRefused) as e:
        set_task_status(conn, AUTHOR, eid, task["id"], "done")
    assert "resume" in e.value.message
    assert set_status(conn, AUTHOR, eid, "active", None)["changed"]   # resuming needs no reason
    assert detail(conn, AUTHOR, eid)["status_reason"] is None
    with pytest.raises(EngagementRefused):
        set_status(conn, AUTHOR, eid, "completed", None)
    set_status(conn, AUTHOR, eid, "completed", "Report delivered and accepted")
    with pytest.raises(EngagementRefused) as e:
        set_task_status(conn, AUTHOR, eid, task["id"], "done")
    assert "reopen" in e.value.message
    with pytest.raises(EngagementRefused):
        set_status(conn, AUTHOR, eid, "active", "")
    assert set_status(conn, AUTHOR, eid, "active", "The client asked for a follow-up visit")["changed"]
    assert not set_status(conn, AUTHOR, eid, "active", None)["changed"]
    with pytest.raises(EngagementRefused):
        set_status(conn, AUTHOR, eid, "archived", "x")
    with pytest.raises(EngagementRefused) as e:
        set_status(conn, "pqp-auditor", eid, "on_hold", "x")
    assert e.value.status == 403


def test_status_changes_on_a_sample_are_not_recorded(conn):
    from app import demo_engagements
    eid = demo_engagements.add(conn)[0]
    _member_of_sample_clients(conn)
    before = conn.execute("SELECT max(seq) FROM audit_log").fetchone()[0]
    task = next(t for p in detail(conn, AUTHOR, eid)["phases"] for t in p["tasks"] if t["status"] == "not_started")
    assert set_task_status(conn, AUTHOR, eid, task["id"], "in_progress")["changed"]
    assert set_status(conn, AUTHOR, eid, "on_hold", "Demonstration")["changed"]
    assert conn.execute("SELECT max(seq) FROM audit_log").fetchone()[0] == before
