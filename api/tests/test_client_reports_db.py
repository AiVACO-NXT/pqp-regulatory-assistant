"""The client area and status reports against the database: the client's contacts and their sign-in links, what a
contact sees, and a report from its draft to the client's acknowledgement. Every test runs in a transaction that is
rolled back, so nothing is left behind.

    RUN_DB_TESTS=1 uv run pytest -q tests/test_client_reports_db.py
"""

import json
from datetime import date, timedelta

import pytest

from app import client_area, reports, timesheets
from app.engagements import EngagementRefused
from tests.test_engagement_work_db import AUDITOR, LEAD, MANAGER, OUTSIDER, _engagement, _events, _keys, _tasks
from tests.test_engagements_db import conn, pytestmark  # noqa: F401  (fixture and skip marker)

TODAY = date(2026, 12, 4)
START = date(2026, 11, 2)
# never in anything a client sees: money, the team's own work, or who booked which hours
INTERNAL = {"rate", "rates", "price", "fee", "fees", "margin", "cost", "subtasks", "notes", "time", "user_id",
            "time_by_person", "imports", "people"}


def _setup(conn, contacts: int = 1) -> tuple[int, list[int]]:
    """A halcyra engagement starting on START, and that many contacts at halcyra."""
    eid = _engagement(conn)
    conn.execute("UPDATE engagements SET start_date = %s WHERE id = %s", (START, eid))
    ids = [client_area.add_contact(conn, LEAD, "halcyra", f"Test Contact {n}", f"test.contact{n}@bluefield.example",
                                   "Quality lead")["id"] for n in range(contacts)]
    return eid, ids


def _contact(conn, cid: int) -> client_area.Contact:
    return client_area.contact_by_persona(conn, f"client:{cid}")


def _refused(status: int, fn, *args, **kwargs) -> str:
    with pytest.raises(EngagementRefused) as e:
        fn(*args, **kwargs)
    assert e.value.status == status, e.value.message
    return e.value.message


def _sent(conn, eid: int, to: list[int], summary: str = "Fieldwork finished on time.") -> int:
    rid = reports.create(conn, LEAD, eid, today=TODAY)["id"]
    reports.update(conn, LEAD, eid, rid, {"summary": summary}, today=TODAY)
    reports.send(conn, LEAD, eid, rid, to)
    return rid


# --- contacts and sign-in ---------------------------------------------------------------------------------------

def test_workspace_members_add_contacts_and_the_switcher_lists_them(conn):
    eid, [cid] = _setup(conn)
    listed = next(c for c in client_area.contacts(conn, "pqp", "halcyra") if c["id"] == cid)
    assert listed["active"] and listed["link"] is None and listed["job_title"] == "Quality lead"
    assert f"client:{cid}" in {p["id"] for p in client_area.personas(conn) if p["role"] == "client"}
    assert _events(conn, "client_contact_added", eid) == []    # about the client, not an engagement
    _refused(409, client_area.add_contact, conn, LEAD, "halcyra", "Again", "TEST.CONTACT0@bluefield.example", None)
    _refused(422, client_area.add_contact, conn, LEAD, "halcyra", "Someone", "not-an-email", None)
    _refused(422, client_area.add_contact, conn, LEAD, "halcyra", "   ", None, None)
    _refused(404, client_area.add_contact, conn, OUTSIDER, "halcyra", "Someone", None, None)
    _refused(403, client_area.add_contact, conn, AUDITOR, "halcyra", "Someone", None, None)


def test_a_sign_in_link_works_until_it_is_replaced_revoked_or_its_contact_deactivated(conn):
    _, [cid] = _setup(conn)
    first = client_area.create_link(conn, LEAD, "halcyra", cid)
    assert client_area.viewer(conn, None, first["token"]).id == cid
    assert client_area.link_state(conn, first["token"])["state"] == "open"
    second = client_area.create_link(conn, LEAD, "halcyra", cid)      # replaces the first
    assert client_area.link_state(conn, first["token"])["state"] == "revoked"
    _refused(401, client_area.viewer, conn, None, first["token"])
    assert client_area.viewer(conn, None, second["token"]).id == cid
    listed = next(c for c in client_area.contacts(conn, "pqp", "halcyra") if c["id"] == cid)
    assert listed["link"]["id"] == second["id"] and listed["link"]["state"] == "open"
    client_area.revoke_link(conn, LEAD, "halcyra", second["id"])
    _refused(401, client_area.viewer, conn, None, second["token"])
    third = client_area.create_link(conn, LEAD, "halcyra", cid)
    client_area.deactivate_contact(conn, LEAD, "halcyra", cid)
    _refused(401, client_area.viewer, conn, None, third["token"])
    _refused(401, client_area.viewer, conn, f"client:{cid}", None)
    assert client_area.link_state(conn, third["token"])["state"] == "revoked"
    assert f"client:{cid}" not in {p["id"] for p in client_area.personas(conn)}
    _refused(409, client_area.create_link, conn, LEAD, "halcyra", cid)
    assert client_area.link_state(conn, "not-a-real-token")["state"] == "invalid"
    _refused(401, client_area.viewer, conn, None, None)
    _refused(401, client_area.viewer, conn, "consultant-halcyra", None)   # PQP's people are not client contacts


def test_an_expired_link_signs_no_one_in(conn):
    _, [cid] = _setup(conn)
    link = client_area.create_link(conn, LEAD, "halcyra", cid)
    conn.execute("UPDATE client_portal_links SET expires_at = now() - interval '1 minute' WHERE id = %s", (link["id"],))
    assert client_area.link_state(conn, link["token"])["state"] == "expired"
    _refused(401, client_area.viewer, conn, None, link["token"])


def test_a_contact_sees_only_their_own_client_and_nothing_internal(conn):
    eid, [cid] = _setup(conn)
    c = _contact(conn, cid)
    task = _tasks(conn, eid)[0]
    timesheets.log(conn, LEAD, eid, task["id"], LEAD, date(2026, 12, 1), 2.5, "Private note", today=TODAY)
    home = client_area.home(conn, c)
    mine = next(e for e in home["engagements"] if e["id"] == eid)
    assert mine["used_hours"] == 2.5 and home["contact"]["name"] == "Test Contact 0"
    assert not _keys(home) & INTERNAL and "Private note" not in json.dumps(home)
    assert client_area.engagement(conn, c, eid)["id"] == eid
    assert eid in {e["id"] for e in client_area.me(conn, c)["engagements"]}
    other = client_area.add_contact(conn, MANAGER, "ferrowmoor", "Other Client", None, None)["id"]
    assert client_area.engagement(conn, _contact(conn, other), eid) is None
    assert eid not in {e["id"] for e in client_area.me(conn, _contact(conn, other))["engagements"]}


# --- reports ------------------------------------------------------------------------------------------------------

def test_a_draft_is_built_from_the_records_for_its_period(conn):
    eid, _ = _setup(conn)
    first, second = _tasks(conn, eid)[:2]
    timesheets.log(conn, LEAD, eid, first["id"], LEAD, date(2026, 11, 10), 4, None, today=TODAY)
    timesheets.log(conn, LEAD, eid, second["id"], LEAD, date(2026, 12, 2), 3, None, today=TODAY)
    started = reports.create(conn, LEAD, eid, today=TODAY)
    assert reports.create(conn, LEAD, eid, today=TODAY) == {"id": started["id"], "existing": True}
    r = reports.get(conn, LEAD, eid, started["id"])
    assert (r["status"], r["period_start"], r["period_end"]) == ("draft", START.isoformat(), TODAY.isoformat())
    assert r["content"]["hours"]["used_in_period"] == 7 and r["content"]["number"] is None
    reports.update(conn, LEAD, eid, started["id"], {"period_start": date(2026, 12, 1)}, today=TODAY)
    h = reports.get(conn, LEAD, eid, started["id"])["content"]["hours"]
    assert (h["used_in_period"], h["used_to_date"]) == (3, 7)
    _refused(422, reports.update, conn, LEAD, eid, started["id"], {"period_end": date(2026, 11, 30)}, today=TODAY)
    _refused(422, reports.update, conn, LEAD, eid, started["id"], {"period_end": TODAY + timedelta(days=1)}, today=TODAY)
    _refused(422, reports.update, conn, LEAD, eid, started["id"], {"overall": "fine"}, today=TODAY)
    _refused(422, reports.update, conn, LEAD, eid, started["id"], {"price": 1}, today=TODAY)
    _refused(422, reports.update, conn, LEAD, eid, started["id"], {"summary": "x" * 6001}, today=TODAY)


def test_sending_freezes_numbers_and_delivers_the_report_to_the_contacts_chosen(conn):
    eid, [a, b] = _setup(conn, contacts=2)
    task = _tasks(conn, eid)[0]
    timesheets.log(conn, LEAD, eid, task["id"], LEAD, date(2026, 11, 20), 5, None, today=TODAY)
    rid = reports.create(conn, LEAD, eid, today=TODAY)["id"]
    _refused(422, reports.send, conn, LEAD, eid, rid, [a])            # no summary yet
    reports.update(conn, LEAD, eid, rid, {"summary": "Audit fieldwork complete.", "risks": "None open."}, today=TODAY)
    _refused(422, reports.send, conn, LEAD, eid, rid, [])
    other = client_area.add_contact(conn, MANAGER, "ferrowmoor", "Other Client", None, None)["id"]
    _refused(422, reports.send, conn, LEAD, eid, rid, [a, other])
    sent = reports.send(conn, LEAD, eid, rid, [a])
    assert sent["number"] == 1 and [x["contact_id"] for x in sent["recipients"]] == [a]
    [event] = _events(conn, "engagement_report_sent", eid)
    stored = reports.get(conn, LEAD, eid, rid)
    assert event[0]["content_sha256"] == stored["content_sha256"] == reports._digest(stored["content"])
    assert stored["content"]["recipients"][0]["name"] == "Test Contact 0" and stored["content"]["risks"] == "None open."
    # later time changes nothing in what was sent
    timesheets.log(conn, LEAD, eid, task["id"], LEAD, date(2026, 12, 3), 2, None, today=TODAY)
    assert reports.get(conn, LEAD, eid, rid)["content"]["hours"]["used_to_date"] == 5
    _refused(409, reports.update, conn, LEAD, eid, rid, {"summary": "Changed"}, today=TODAY)
    _refused(409, reports.send, conn, LEAD, eid, rid, [a])
    _refused(409, reports.discard, conn, LEAD, eid, rid)
    # the next report picks up the day after the last one ended, but never after today
    nxt = reports.create(conn, LEAD, eid, today=TODAY + timedelta(days=7))["id"]
    assert reports.get(conn, LEAD, eid, nxt)["period_start"] == (TODAY + timedelta(days=1)).isoformat()
    reports.update(conn, LEAD, eid, nxt, {"summary": "Second period."}, today=TODAY + timedelta(days=7))
    assert reports.send(conn, LEAD, eid, nxt, [b])["number"] == 2
    assert [r["number"] for r in reports.listing(conn, [eid])] == [2, 1]


def test_the_client_opens_and_acknowledges_a_report_and_pqp_sees_it(conn):
    eid, [a, b] = _setup(conn, contacts=2)
    rid = _sent(conn, eid, [a])
    ca, cb = _contact(conn, a), _contact(conn, b)
    [mine] = [r for r in reports.for_contact(conn, ca) if r["id"] == rid]
    assert mine["new"] and mine["to_me"] and reports.unread(conn, ca) >= 1
    opened = reports.for_client(conn, ca, rid)
    assert opened["opened_at"] and opened["content"]["summary"] == "Fieldwork finished on time."
    assert not _keys(opened) & INTERNAL
    assert len(_events(conn, "engagement_report_opened", eid)) == 1
    reports.for_client(conn, ca, rid)                                   # only the first opening is recorded
    assert len(_events(conn, "engagement_report_opened", eid)) == 1
    assert rid not in {r["id"] for r in reports.for_contact(conn, ca) if r["new"]}
    reports.acknowledge(conn, ca, rid, "Thank you, agreed.")
    [ack] = _events(conn, "engagement_report_acknowledged", eid)
    assert ack[0]["comment"] == "Thank you, agreed." and ack[0]["contact_id"] == a
    _refused(409, reports.acknowledge, conn, ca, rid, None)
    # a colleague at the client sees it, but only recipients acknowledge
    seen = next(r for r in reports.for_contact(conn, cb) if r["id"] == rid)
    assert not seen["to_me"] and not seen["new"]
    _refused(403, reports.acknowledge, conn, cb, rid, None)
    [receipt] = reports.get(conn, LEAD, eid, rid)["recipients"]
    assert receipt["opened_at"] and receipt["acknowledged_at"] and receipt["comment"] == "Thank you, agreed."
    # a draft never reaches the client, and another client never sees it
    draft = reports.create(conn, LEAD, eid, today=TODAY)["id"]
    assert draft not in {r["id"] for r in reports.for_contact(conn, ca)}
    assert reports.for_client(conn, ca, draft) is None
    other = _contact(conn, client_area.add_contact(conn, MANAGER, "ferrowmoor", "Other Client", None, None)["id"])
    assert reports.for_client(conn, other, rid) is None
    _refused(404, reports.acknowledge, conn, other, rid, None)


def test_a_withdrawn_report_stays_on_record_with_its_reason(conn):
    eid, [a] = _setup(conn)
    rid = _sent(conn, eid, [a])
    _refused(422, reports.withdraw, conn, LEAD, eid, rid, "  ")
    reports.withdraw(conn, LEAD, eid, rid, "The hours for November were booked twice.")
    _refused(409, reports.withdraw, conn, LEAD, eid, rid, "Again")
    c = _contact(conn, a)
    listed = next(r for r in reports.for_contact(conn, c) if r["id"] == rid)
    assert listed["withdrawn_at"] and listed["withdraw_reason"].startswith("The hours") and not listed["new"]
    _refused(409, reports.acknowledge, conn, c, rid, None)
    assert len(_events(conn, "engagement_report_withdrawn", eid)) == 1
    draft = reports.create(conn, LEAD, eid, today=TODAY)["id"]
    _refused(409, reports.withdraw, conn, LEAD, eid, draft, "A draft")
    reports.discard(conn, LEAD, eid, draft)
    assert reports.get(conn, LEAD, eid, draft) is None


def test_only_people_who_run_the_engagement_write_reports_and_auditors_read_them(conn):
    eid, [a] = _setup(conn)
    _refused(404, reports.create, conn, OUTSIDER, eid, today=TODAY)
    _refused(403, reports.create, conn, AUDITOR, eid, today=TODAY)
    rid = reports.create(conn, MANAGER, eid, today=TODAY)["id"]
    assert reports.get(conn, AUDITOR, eid, rid)["can_edit"] is False
    assert reports.get(conn, AUDITOR, eid, rid)["contacts"] == []
    _refused(404, reports.get, conn, OUTSIDER, eid, rid)
    _refused(403, reports.update, conn, AUDITOR, eid, rid, {"summary": "No"}, today=TODAY)
    _refused(404, reports.send, conn, OUTSIDER, eid, rid, [a])


def test_a_report_on_a_sample_is_not_recorded(conn):
    eid, [a] = _setup(conn)
    conn.execute("UPDATE engagements SET sample = true WHERE id = %s", (eid,))
    rid = _sent(conn, eid, [a])
    c = _contact(conn, a)
    reports.for_client(conn, c, rid)
    reports.acknowledge(conn, c, rid, None)
    for kind in ("engagement_report_sent", "engagement_report_opened", "engagement_report_acknowledged"):
        assert _events(conn, kind, eid) == []


def test_the_report_holds_no_money_and_downloads_as_word(conn):
    eid, [a] = _setup(conn)
    rid = _sent(conn, eid, [a])
    content = reports.get(conn, LEAD, eid, rid)["content"]
    assert not _keys(content) & INTERNAL
    document = reports.word(content)
    assert document[:2] == b"PK" and len(document) > 5000
    assert reports.filename(content).startswith("PQP status report 1 - ")
