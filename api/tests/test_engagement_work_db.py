"""Client workspaces against the database: who sees and runs a client's engagements, subtasks and their hours,
the team's notes, each person's own work, the updates PQP publishes and the client's view from its link. Every
test runs in a transaction that is rolled back, so nothing is left behind.

    RUN_DB_TESTS=1 uv run pytest -q tests/test_engagement_work_db.py
"""

import json
from datetime import date

import pytest

from app import client_portal, engagement_work, timesheets
from app.engagements import EngagementRefused, assign, detail, list_engagements, set_task_status, start
from tests.test_engagements_db import AUTHOR, _sow, conn, pytestmark  # noqa: F401  (fixture and skip marker)

TODAY = date(2026, 12, 4)
LEAD = "consultant-halcyra"          # a PQP consultant on the client's workspace
OUTSIDER = "tmp-outsider"            # a PQP consultant made for the test, on no halcyra engagement
MANAGER = "qp-reviewer"
AUDITOR = "pqp-auditor"


def _engagement(conn) -> int:
    """An engagement in the halcyra workspace, started by the lead (the test author's work is hidden from others),
    and an outsider: a PQP consultant on none of the client's engagements, whatever the database holds (rolled
    back with the test)."""
    conn.execute("""INSERT INTO users (id, name, title, role, tenant_id, client_ids, can_sign, teams, is_test)
                    VALUES (%s, 'Temporary Outsider', 'Test consultant', 'qa_analyst', 'pqp', '{}', false, '{}', false)
                    ON CONFLICT DO NOTHING""", (OUTSIDER,))
    eid = start(conn, AUTHOR, _sow(conn))["id"]
    conn.execute("UPDATE engagements SET created_by = %s WHERE id = %s", (LEAD, eid))
    return eid


def _tasks(conn, eid, who=LEAD):
    return [t for p in detail(conn, who, eid)["phases"] for t in p["tasks"]]


def _events(conn, kind, eid):
    return conn.execute("SELECT payload FROM audit_log WHERE event_type = %s AND (payload ->> 'engagement_id')::bigint = %s "
                        "ORDER BY seq", (kind, eid)).fetchall()


def _keys(value) -> set[str]:
    if isinstance(value, dict):
        return set(value) | {k for v in value.values() for k in _keys(v)}
    if isinstance(value, list):
        return {k for v in value for k in _keys(v)}
    return set()


def test_only_the_clients_workspace_members_managers_and_auditors_see_its_engagements(conn):
    eid = _engagement(conn)
    assert detail(conn, OUTSIDER, eid) is None
    assert eid not in {e["id"] for e in list_engagements(conn, OUTSIDER)}
    with pytest.raises(EngagementRefused) as e:
        set_task_status(conn, OUTSIDER, eid, _tasks(conn, eid)[0]["id"], "in_progress")
    assert e.value.status == 404
    assert detail(conn, MANAGER, eid)["can_edit"]
    assert detail(conn, AUDITOR, eid)["can_edit"] is False
    assert detail(conn, LEAD, eid)["can_edit"]


def test_adding_someone_to_a_workspace_lets_them_in_and_naming_them_on_a_team_keeps_them_in(conn):
    eid = _engagement(conn)
    engagement_work.add_member(conn, LEAD, "halcyra", OUTSIDER)
    assert detail(conn, OUTSIDER, eid)["can_edit"]
    ws = engagement_work.workspace(conn, OUTSIDER, "halcyra")
    assert next(m for m in ws["members"] if m["user_id"] == OUTSIDER)["added"]
    engagement_work.remove_member(conn, LEAD, "halcyra", OUTSIDER)
    assert detail(conn, OUTSIDER, eid) is None
    role = detail(conn, LEAD, eid)["team"][0]["role_code"]
    assign(conn, LEAD, eid, role, OUTSIDER)
    assert detail(conn, OUTSIDER, eid) is not None
    assert "halcyra" in {w["client"] for w in engagement_work.workspaces(conn, OUTSIDER)}


def test_each_task_lists_the_people_the_team_names_for_its_roles(conn):
    eid = _engagement(conn)
    task = _tasks(conn, eid)[0]
    assert task["roles"] and task["people"] and all(p["user_id"] is None for p in task["people"])
    assign(conn, LEAD, eid, task["roles"][0], LEAD)
    assert LEAD in {p["user_id"] for p in _tasks(conn, eid)[0]["people"]}


def test_subtasks_are_added_changed_and_their_hours_count_towards_their_task(conn):
    eid = _engagement(conn)
    task = _tasks(conn, eid)[0]
    sid = engagement_work.add_subtask(conn, LEAD, eid, task["id"], "  Draft   the agenda ", LEAD, date(2026, 12, 9))["id"]
    sub = _tasks(conn, eid)[0]["subtasks"][0]
    assert (sub["id"], sub["title"], sub["assignee"], sub["due_date"], sub["status"]) == (
        sid, "Draft the agenda", LEAD, "2026-12-09", "not_started")
    assert engagement_work.change_subtask(conn, LEAD, eid, sid, {"status": "in_progress"})["changed"]
    assert _tasks(conn, eid)[0]["status"] == "in_progress"   # starting a subtask starts its task
    assert not engagement_work.change_subtask(conn, LEAD, eid, sid, {"status": "in_progress"})["changed"]
    engagement_work.change_subtask(conn, LEAD, eid, sid, {"assignee": None, "due_date": None})
    assert _tasks(conn, eid)[0]["subtasks"][0]["assignee"] is None
    entry = timesheets.log(conn, LEAD, eid, task["id"], LEAD, date(2026, 12, 2), 3, None, today=TODAY, subtask_id=sid)
    timesheets.log(conn, LEAD, eid, task["id"], LEAD, date(2026, 12, 3), 1.5, None, today=TODAY)
    after = _tasks(conn, eid)[0]
    assert after["used_hours"] == 4.5 and after["subtasks"][0]["used_hours"] == 3
    with pytest.raises(EngagementRefused) as e:
        engagement_work.remove_subtask(conn, LEAD, eid, sid)
    assert e.value.status == 422
    timesheets.void(conn, LEAD, eid, entry["id"], "Booked to the wrong subtask")
    engagement_work.remove_subtask(conn, LEAD, eid, sid)
    assert _tasks(conn, eid)[0]["subtasks"] == []
    kinds = [k for (k,) in conn.execute(
        """SELECT event_type FROM audit_log WHERE event_type LIKE 'engagement_subtask_%%'
            AND (payload ->> 'engagement_id')::bigint = %s ORDER BY seq""", (eid,))]
    assert kinds == ["engagement_subtask_added", "engagement_subtask_changed", "engagement_subtask_changed",
                     "engagement_subtask_removed"]
    assert _events(conn, "engagement_time_logged", eid)[0][0]["subtask_id"] == sid


def test_a_subtask_belongs_to_its_task_and_outsiders_cannot_add_one(conn):
    eid = _engagement(conn)
    first, second = _tasks(conn, eid)[:2]
    sid = engagement_work.add_subtask(conn, LEAD, eid, first["id"], "Agenda")["id"]
    with pytest.raises(EngagementRefused):
        timesheets.log(conn, LEAD, eid, second["id"], LEAD, date(2026, 12, 2), 1, None, today=TODAY, subtask_id=sid)
    with pytest.raises(EngagementRefused) as e:
        engagement_work.add_subtask(conn, OUTSIDER, eid, first["id"], "Not mine")
    assert e.value.status == 404
    with pytest.raises(EngagementRefused):
        engagement_work.add_subtask(conn, LEAD, eid, first["id"], "   ")


def test_my_work_lists_the_tasks_of_my_roles_and_the_subtasks_given_to_me(conn):
    eid = _engagement(conn)
    task = _tasks(conn, eid)[0]
    assign(conn, LEAD, eid, task["roles"][0], LEAD)
    other = next(t for t in _tasks(conn, eid) if task["roles"][0] not in t["roles"])
    engagement_work.add_subtask(conn, LEAD, eid, other["id"], "Check the references", LEAD, date(2026, 12, 11))
    mine = next(e for e in engagement_work.my_work(conn, LEAD)["engagements"] if e["id"] == eid)
    assert task["id"] in {t["id"] for t in mine["tasks"]}
    assert other["id"] not in {t["id"] for t in mine["tasks"]}
    assert [s["title"] for s in mine["subtasks"]] == ["Check the references"]
    assert eid not in {e["id"] for e in engagement_work.my_work(conn, OUTSIDER)["engagements"]}


def test_notes_stay_with_the_team(conn):
    eid = _engagement(conn)
    task = _tasks(conn, eid)[0]
    engagement_work.add_note(conn, LEAD, eid, task["id"], "Client is late with the user list again")
    assert _tasks(conn, eid)[0]["notes"][0]["body"] == "Client is late with the user list again"
    assert "late with the user list" not in json.dumps(client_portal.preview(conn, LEAD, "halcyra"))


def test_updates_publish_to_the_client_view_and_withdrawn_ones_leave_it(conn):
    eid = _engagement(conn)
    uid = client_portal.publish(conn, LEAD, eid, "The validation plan is with your QA team for review.")["id"]
    assert _events(conn, "engagement_client_update_published", eid)
    view = next(e for e in client_portal.preview(conn, LEAD, "halcyra")["engagements"] if e["id"] == eid)
    assert [u["body"] for u in view["updates"]] == ["The validation plan is with your QA team for review."]
    client_portal.withdraw(conn, LEAD, eid, uid)
    view = next(e for e in client_portal.preview(conn, LEAD, "halcyra")["engagements"] if e["id"] == eid)
    assert view["updates"] == []
    assert detail(conn, LEAD, eid)["client_updates"][0]["withdrawn_at"]
    with pytest.raises(EngagementRefused):
        client_portal.publish(conn, OUTSIDER, eid, "Not my client")


def test_a_client_contact_sees_hours_per_task_and_nothing_internal(conn):
    from app import client_area
    eid = _engagement(conn)
    task = _tasks(conn, eid)[0]
    sid = engagement_work.add_subtask(conn, LEAD, eid, task["id"], "Internal subtask title")["id"]
    timesheets.log(conn, LEAD, eid, task["id"], LEAD, date(2026, 12, 2), 2, "internal time note", today=TODAY,
                   subtask_id=sid)
    cid = client_area.add_contact(conn, LEAD, "halcyra", "Grace Okafor", "grace@example.com", None)["id"]
    link = client_area.create_link(conn, LEAD, "halcyra", cid)
    assert len(link["token"]) > 30
    stored = conn.execute("SELECT token_sha256 FROM client_portal_links WHERE id = %s", (link["id"],)).fetchone()[0]
    assert link["token"] not in stored
    view = client_area.home(conn, client_area.viewer(conn, None, link["token"]))
    assert view["contact"]["name"] == "Grace Okafor"
    e = next(x for x in view["engagements"] if x["id"] == eid)
    shown = next(t for p in e["phases"] for t in p["tasks"] if t["id"] == task["id"])
    assert shown["used_hours"] == 2 and shown["allocated_hours"] == task["allocated_hours"]
    assert e["used_hours"] == 2
    text = json.dumps(view)
    for hidden in ("Internal subtask title", "internal time note"):
        assert hidden not in text, hidden
    assert not _keys(view) & {"price", "cost", "rate", "day_rate", "margin", "user_id", "subtasks", "notes", "time",
                               "time_by_person"}
    with pytest.raises(EngagementRefused):
        client_area.create_link(conn, OUTSIDER, "halcyra", cid)


def test_work_on_a_sample_is_not_recorded(conn):
    from app import demo_engagements
    eid = demo_engagements.add(conn)[0]
    before = conn.execute("SELECT max(seq) FROM audit_log").fetchone()[0]
    task = _tasks(conn, eid)[0]
    assert task["subtasks"] or any(t["subtasks"] for t in _tasks(conn, eid))
    sid = engagement_work.add_subtask(conn, LEAD, eid, task["id"], "Demonstration")["id"]
    engagement_work.change_subtask(conn, LEAD, eid, sid, {"status": "done"})
    engagement_work.add_note(conn, LEAD, eid, task["id"], "Demonstration")
    client_portal.publish(conn, LEAD, eid, "Demonstration")
    assert conn.execute("SELECT max(seq) FROM audit_log").fetchone()[0] == before
