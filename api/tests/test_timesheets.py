"""Reading timesheets: the columns found by their usual headings, dates and hours as people write them, and
tasks by number or name."""

from datetime import date

import pytest

from app.engagements import EngagementRefused
from app.timesheets import _columns, _date, _hours, _person, _rows, _task
from app.xlsx import Sheet, workbook

TASKS = [{"number": 1, "id": 10, "name": "Kick-off meeting", "phase": "Mobilisation", "status": "not_started"},
         {"number": 2, "id": 11, "name": "Project management", "phase": "Mobilisation", "status": "not_started"},
         {"number": 3, "id": 12, "name": "Project management", "phase": "Audit", "status": "not_started"}]
PEOPLE = [{"id": "consultant-halcyra", "name": "Andrew Lovell"}, {"id": "qp-reviewer", "name": "Damian Larrington"}]


def test_columns_are_found_by_their_usual_headings_in_any_order():
    rows = _rows(b"Engagement timesheet\n\nHrs;Consultant;Work date;Activity;Comments\n2;Andrew Lovell;04/12/2026;1;x\n", "t.csv")
    head, cols = _columns(rows)
    assert head == 2 and cols == {"hours": 0, "person": 1, "date": 2, "task": 3, "note": 4}


def test_a_sheet_without_the_needed_columns_is_refused_with_what_to_do():
    with pytest.raises(EngagementRefused) as e:
        _columns(_rows(b"Name,Amount\nA,1\n", "t.csv"))
    assert "Date, Person, Task and Hours" in e.value.message
    with pytest.raises(EngagementRefused) as e:
        _columns(_rows(b"Date,Hours,Person\n", "t.csv"))
    assert "no task column" in e.value.message


def test_dates_as_people_and_excel_write_them():
    assert _date("2026-12-04") == _date("04/12/2026") == _date("4 Dec 2026") == date(2026, 12, 4)
    assert _date(46360.0) == date(2026, 12, 4)       # Excel's serial number for the same day
    assert _date("12/31/2026") is None              # month first is not read as a day


def test_hours_as_numbers_decimal_commas_and_hours_and_minutes():
    assert _hours("7.5") == _hours("7,5") == _hours("7:30") == _hours("7.5h") == _hours(7.5) == 7.5
    assert _hours("lots") is None and _hours(True) is None


def test_tasks_by_number_or_by_a_name_only_one_task_has():
    assert _task("Task 3 · Project management", TASKS)[0]["id"] == 12
    assert _task(2.0, TASKS)[0]["id"] == 11 and _task("1", TASKS)[0]["id"] == 10
    assert _task("kick-off meeting", TASKS)[0]["id"] == 10
    assert "give its number" in _task("Project management", TASKS)[1]
    assert "no task 9" in _task("Task 9", TASKS)[1]
    assert _person("andrew lovell", PEOPLE)[0]["id"] == "consultant-halcyra"
    assert _person("qp-reviewer", PEOPLE)[0]["name"] == "Damian Larrington"
    assert "not on PQP's team" in _person("Someone Else", PEOPLE)[1]


def test_an_excel_timesheet_reads_like_a_csv_one():
    sheet = Sheet("Hours")
    for c, h in enumerate(("Date", "Person", "Task", "Hours"), 1):
        sheet.put(1, c, h)
    for c, v in enumerate((46360, "Andrew Lovell", "Task 1 · Kick-off meeting", 3), 1):
        sheet.put(2, c, v)
    rows = _rows(workbook([sheet], title="t", author="t"), "hours.xlsx")
    head, cols = _columns(rows)
    assert _date(rows[1][cols["date"]]) == date(2026, 12, 4) and _hours(rows[1][cols["hours"]]) == 3


def test_one_person_with_an_account_per_role_is_one_person():
    people = [{"id": "pqp-team", "name": "Jack Kelly"}, {"id": "jack-pm", "name": "Jack Kelly"}] + PEOPLE
    assert _person("Jack Kelly", people)[0]["id"] == "pqp-team"     # the preferred account is listed first
    assert _person("jack-pm", people)[0]["id"] == "jack-pm"
    two = [{"id": "a", "name": "Sam Lee"}, {"id": "b", "name": "Sam  Lee "}]
    assert _person("Sam Lee", two)[0]["id"] == "a"
