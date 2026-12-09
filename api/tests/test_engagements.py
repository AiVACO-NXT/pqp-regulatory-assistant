"""The plan an engagement starts with, taken from a statement of work's estimate (no database)."""

from app import drafting, estimate
from app.engagements import PM_TASK, plan_from_estimate


def _estimate(template_id: str) -> dict:
    template = drafting.load_template(template_id)
    return estimate.compute(None, template, {})


def test_the_plan_adds_up_to_the_statement_of_works_hours():
    for template_id in ("project-sow", "audit-sow"):
        est = _estimate(template_id)
        tasks, roles = plan_from_estimate(est)
        assert tasks, template_id
        assert round(sum(t["allocated_hours"] for t in tasks), 2) == est["totals"]["hours"]
        assert round(sum(r["allocated_hours"] for r in roles), 2) == est["totals"]["hours"]


def test_each_phase_carries_its_project_management_as_a_task():
    est = _estimate("project-sow")
    tasks, _ = plan_from_estimate(est)
    for b in est["buckets"]:
        pm = [t for t in tasks if t["phase_id"] == b["id"] and t["name"] == PM_TASK]
        assert len(pm) == (1 if b["pm"]["hours"] else 0)
        if pm:
            assert pm[0]["allocated_hours"] == b["pm"]["hours"] and pm[0]["line_id"] is None


def test_optional_extras_and_lines_that_do_not_apply_are_left_out():
    est = _estimate("project-sow")
    est["buckets"][0]["lines"][0] |= {"optional": True}
    est["buckets"][0]["lines"][-1] |= {"active": False}
    tasks, _ = plan_from_estimate(est)
    ids = {t["line_id"] for t in tasks}
    assert est["buckets"][0]["lines"][0]["id"] not in ids
    assert est["buckets"][0]["lines"][-1]["id"] not in ids


def test_no_money_is_copied_into_the_plan():
    tasks, roles = plan_from_estimate(_estimate("project-sow"))
    for row in tasks + roles:
        assert not {"price", "cost", "rate", "margin", "day_rate"} & set(row)


def test_each_task_carries_the_roles_whose_effort_it_has():
    est = _estimate("project-sow")
    tasks, roles = plan_from_estimate(est)
    codes = {r["role_code"] for r in roles}
    for t in tasks:
        assert t["roles"] and set(t["roles"]) <= codes, t["name"]
        if t["name"] == PM_TASK:
            assert t["roles"] == [est["pm_role"]]
    kick_off = next(t for t in tasks if t["line_id"] == "kick-off")
    assert set(kick_off["roles"]) == {"C3", "C4"}
