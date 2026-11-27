"""SOPs for any client: the client library, SOPs in progress, invitations, and the rules that keep one
client's answers out of another client's SOP. Every test runs in a transaction that is rolled back.

    RUN_DB_TESTS=1 uv run pytest -q tests/test_sop_workspace.py
"""

import os

import psycopg
import pytest

from app import drafting
from app.db import connect
from app.sop import engine, workspace
from app.sop.pack import load_pack, load_profiles

pytestmark = pytest.mark.skipif(not os.environ.get("RUN_DB_TESTS"), reason="set RUN_DB_TESTS=1 to run")

CREATOR, COLLEAGUE, AUDITOR = "test-consultant-halcyra", "test-consultant-ferrowmoor", "pqp-auditor"


@pytest.fixture
def conn():
    with connect() as c:
        try:
            yield c
        finally:
            c.rollback()


def _new(conn, legal="Northwind Biologics Ltd", short="Northwind"):
    return workspace.create_client(conn, CREATOR, legal, short)


def _profile_answers(source: str = "halcyra") -> dict:
    """Answers to the profile questions, as a consultant would type them for a new client."""
    profile = load_profiles()["profiles"][source]
    out = {}
    for q in load_pack("QS-03")["questions"]:
        value = profile
        for part in (q.get("profile") or "").split("."):
            value = value.get(part) if isinstance(value, dict) else None
        if q.get("profile") and value is not None:
            out[q["id"]] = {"value": value, "by": "consultant"}
    return out


def _value(view: dict, qid: str):
    return next(q for q in view["questions"] if q["id"] == qid)["value"]


def test_a_new_client_joins_the_library_pending_and_only_once(conn):
    client = _new(conn)
    assert client["status"] == "pending" and client["source"] == "library"
    listed = {c["id"]: c for c in workspace.library(conn, drafting.persona(conn, COLLEAGUE))}
    assert listed[client["id"]]["can_confirm"] and "halcyra" in listed   # the demo clients stay listed
    assert not {c["id"]: c for c in workspace.library(conn, drafting.persona(conn, CREATOR))}[client["id"]]["can_confirm"]
    with pytest.raises(drafting.DraftRefused) as e:
        _new(conn, "NORTHWIND  biologics ltd", "NW")
    assert e.value.code == "exists"
    with pytest.raises(drafting.DraftRefused) as e:
        workspace.create_client(conn, AUDITOR, "Other Co", "Other")
    assert e.value.code == "not_allowed"


def test_anyone_at_pqp_may_prepare_an_sop_for_any_client(conn):
    # the Kingsley consultant prepares one for Bluefield, whose engagement they are not on
    sid = workspace.start_session(conn, COLLEAGUE, "QS-03", "halcyra")
    view = workspace.session_view(conn, COLLEAGUE, sid)
    assert view["client_record"]["short_name"] == "Bluefield" and view["session"]["can_edit"]


def test_an_answer_is_refused_unless_it_is_for_the_sessions_client(conn):
    a = workspace.start_session(conn, CREATOR, "QS-03", "halcyra")
    b = workspace.start_session(conn, CREATOR, "QS-03", "ferrowmoor")
    scale = [{"rating": 1, "label": "Low", "description": "Bluefield's own wording"}]
    with pytest.raises(drafting.DraftRefused) as e:   # the screen shows Kingsley, the session is Bluefield's
        workspace.save_answers(conn, CREATOR, a, "ferrowmoor", {"severity_scale": {"value": scale}})
    assert e.value.code == "wrong_client" and "Bluefield" in str(e.value)
    assert workspace.session_view(conn, CREATOR, a)["session"]["answers"] == {}
    workspace.save_answers(conn, CREATOR, a, "halcyra", {"review_interval": {"value": 5, "by": "client"}})
    assert _value(workspace.session_view(conn, CREATOR, a), "review_interval") == 5
    assert _value(workspace.session_view(conn, CREATOR, b), "review_interval") == 3   # Kingsley's own profile
    with pytest.raises(drafting.DraftRefused):
        workspace.save_answers(conn, CREATOR, a, "halcyra", {"not_a_question": {"value": 1}})


def test_a_session_never_changes_client(conn):
    sid = workspace.start_session(conn, CREATOR, "QS-03", "halcyra")
    with pytest.raises(psycopg.errors.RaiseException):
        conn.execute("UPDATE sop_sessions SET client_id = 'ferrowmoor' WHERE id = %s", (sid,))


def test_the_client_answers_only_what_was_sent_and_then_sees_that_pqp_prepares_the_sop(conn):
    client = _new(conn)
    sid = workspace.start_session(conn, CREATOR, "QS-03", client["id"])
    with pytest.raises(drafting.DraftRefused):
        workspace.invite(conn, CREATOR, sid, client["id"], ["no_such_question"])
    link = workspace.invite(conn, CREATOR, sid, client["id"], ["owner_department", "review_interval"])
    view = workspace.invitation_view(conn, link["token"])
    assert view["status"] == "open" and view["client"] == "Northwind"
    assert [q["id"] for q in view["questions"]] == ["owner_department", "review_interval"]
    with pytest.raises(drafting.DraftRefused):   # not sent: refused
        workspace.answer_invitation(conn, link["token"], {"sites": {"value": "Everywhere"}})
    workspace.answer_invitation(conn, link["token"], {"owner_department": {"value": "Quality", "by": "consultant"}})
    with pytest.raises(drafting.DraftRefused) as e:   # still a question to answer
        workspace.submit_invitation(conn, link["token"])
    assert e.value.code == "not_ready"
    workspace.answer_invitation(conn, link["token"], {"review_interval": {"value": 2}})
    assert workspace.submit_invitation(conn, link["token"]) == {"status": "submitted"}
    after = workspace.invitation_view(conn, link["token"])
    assert after["status"] == "submitted" and after["questions"] == []
    with pytest.raises(drafting.DraftRefused) as e:
        workspace.answer_invitation(conn, link["token"], {"review_interval": {"value": 9}})
    assert e.value.code == "closed"
    answers = workspace.session_view(conn, CREATOR, sid)["session"]["answers"]
    assert answers["owner_department"]["by"] == "client" and answers["owner_department"]["note"] == workspace.CLIENT_NOTE
    entry = conn.execute("SELECT payload FROM audit_log WHERE event_type = 'sop_client_answers' ORDER BY seq DESC LIMIT 1").fetchone()[0]
    assert entry["session"] == sid and entry["answers"]["review_interval"] == 2
    with pytest.raises(drafting.DraftRefused):
        workspace.invitation_view(conn, "x" * 43)


def test_a_link_stops_working_after_24_hours_and_a_new_link_replaces_the_old(conn):
    sid = workspace.start_session(conn, CREATOR, "QS-03", "halcyra")
    first = workspace.invite(conn, CREATOR, sid, "halcyra", ["sites"])
    second = workspace.invite(conn, CREATOR, sid, "halcyra", ["sites"])
    assert workspace.invitation_view(conn, first["token"])["status"] == "expired"
    conn.execute("UPDATE sop_invitations SET expires_at = now() - interval '1 minute' WHERE session_id = %s", (sid,))
    assert workspace.invitation_view(conn, second["token"])["status"] == "expired"
    with pytest.raises(drafting.DraftRefused) as e:
        workspace.answer_invitation(conn, second["token"], {"sites": {"value": "Head office"}})
    assert e.value.code == "closed"


def test_a_new_client_is_confirmed_by_someone_else_before_an_sop_is_generated(conn):
    client = _new(conn)
    sid = workspace.start_session(conn, CREATOR, "QS-03", client["id"])
    with pytest.raises(drafting.DraftRefused) as e:   # not by the person who added it
        workspace.confirm_client(conn, CREATOR, client["id"], sid)
    assert e.value.code == "not_allowed"
    with pytest.raises(drafting.DraftRefused) as e:   # nor before the profile is complete
        workspace.confirm_client(conn, COLLEAGUE, client["id"], sid)
    assert e.value.code == "not_ready"
    with pytest.raises(drafting.DraftRefused) as e:   # and no SOP can be generated meanwhile
        engine.generate(conn, CREATOR, "QS-03", client["id"], {}, None)
    assert e.value.code == "not_ready" and "confirm" in str(e.value)
    assert any(i["code"] == "C-01" for i in workspace.session_view(conn, CREATOR, sid)["issues"])
    workspace.save_answers(conn, CREATOR, sid, client["id"], _profile_answers())
    confirmed = workspace.confirm_client(conn, COLLEAGUE, client["id"], sid)
    assert confirmed["status"] == "confirmed" and confirmed["profile"]["roles"]["R-DM"] == "Director of Quality Assurance"
    # the next SOP for this client starts from its confirmed profile, given by the client
    later = workspace.session_view(conn, COLLEAGUE, workspace.start_session(conn, COLLEAGUE, "QS-03", client["id"]))
    owner = next(q for q in later["questions"] if q["id"] == "owner_department")
    assert owner["value"] == "Quality Assurance" and owner["source"] == "register"
