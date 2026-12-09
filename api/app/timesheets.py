"""Time spent on an engagement: logged in the app, or imported from a timesheet.

Each entry is one PQP person's hours on one task on one day. Entries are never edited or deleted: a mistake is
voided with a reason and logged again, so what was claimed stays on record. Logging time against a task that
has not started moves it to in progress; finishing a task is always someone's own decision.

A timesheet is a CSV file or an Excel workbook with a header row naming, in any order and with the usual
wordings, the date, the person, the task, the hours and (optionally) a note. It is checked first and nothing is
recorded until the person confirms; then every row goes in, or none does. The same file is not imported twice.
"""

import csv
import hashlib
import io
import re
from datetime import date, datetime, timedelta

import psycopg

from app import drafting
from app.audit import append_event
from app.engagements import (EngagementRefused, _check_runs, _engagement_for_update, _hidden_test, _receipt, _runner,
                             _staff, may_see)
from app.xlsx import Sheet, XlsxUnreadable, read_cells, workbook

MAX_ROWS = 2000
NOTE_MAX = 500
MAX_FILE_BYTES = 8 * 1024 * 1024

# Header wordings people use for each column, compared without case, spaces or punctuation.
HEADERS = {
    "date": ("date", "day", "workdate", "dateworked", "entrydate"),
    "person": ("person", "name", "consultant", "employee", "staff", "who", "user", "resource", "teammember"),
    "task": ("task", "activity", "workitem", "tasknumber", "taskno", "taskname"),
    "hours": ("hours", "hrs", "hour", "time", "duration", "hoursworked"),
    "note": ("note", "notes", "description", "comment", "comments", "details", "narrative"),
}


# --- the engagement's tasks and the people who may book time --------------------------------------------

def _tasks(conn: psycopg.Connection, engagement_id: int) -> list[dict]:
    """The plan's tasks in order, numbered from 1 as the engagement page numbers them."""
    return [{"number": i + 1, "id": tid, "name": name, "phase": phase, "status": status}
            for i, (tid, name, phase, status) in enumerate(conn.execute(
                "SELECT id, name, phase, status FROM engagement_tasks WHERE engagement_id = %s ORDER BY position",
                (engagement_id,)))]


def _people(conn: psycopg.Connection, viewer: drafting.Persona, engagement_id: int | None = None) -> list[dict]:
    """PQP people who may have time booked to them: not auditors, and not other people's test accounts. Someone
    who holds two roles has an account for each; their time goes to the one on the engagement's team (or the
    viewer's own), so each person is listed once, first."""
    rows = conn.execute(
        """SELECT u.id, u.name FROM users u
            WHERE u.tenant_id = %s AND u.role <> 'auditor' AND (NOT u.is_test OR u.id = %s)
            ORDER BY u.name,
                     NOT EXISTS (SELECT 1 FROM engagement_team m WHERE m.engagement_id = %s AND m.user_id = u.id),
                     u.id <> %s, u.id""", (viewer.tenant_id, viewer.id, engagement_id, viewer.id)).fetchall()
    return [{"id": uid, "name": name} for uid, name in rows]


def _one_per_person(people: list[dict]) -> list[dict]:
    seen: set[str] = set()
    return [x for x in people if not (x["name"].lower() in seen or seen.add(x["name"].lower()))]


def _open_for_time(conn: psycopg.Connection, p: drafting.Persona, engagement_id: int) -> bool:
    """Lock the engagement and check time may be booked to it now. Returns whether it is a sample."""
    status, _, sample = _engagement_for_update(conn, p, engagement_id)
    if status != "active":
        raise EngagementRefused(422, "This engagement is on hold: resume it to book time." if status == "on_hold"
                                else "This engagement is completed: reopen it to book time.")
    return sample


def _start_tasks(conn: psycopg.Connection, p: drafting.Persona, task_ids: set[int]) -> list[int]:
    """Move tasks that have not started to in progress, now that time is booked to them."""
    if not task_ids:
        return []
    return [r[0] for r in conn.execute(
        """UPDATE engagement_tasks SET status = 'in_progress', status_changed_by = %s, status_changed_at = now()
            WHERE id = ANY (%s) AND status = 'not_started' RETURNING id""", (p.id, sorted(task_ids)))]


def _day_totals(conn: psycopg.Connection, user_days: set[tuple[str, date]]) -> dict[tuple[str, date], float]:
    """Hours already booked per person per day, across every engagement."""
    if not user_days:
        return {}
    users = sorted({u for u, _ in user_days})
    days = sorted({d for _, d in user_days})
    return {(u, d): float(h) for u, d, h in conn.execute(
        """SELECT user_id, work_date, sum(hours) FROM engagement_time
            WHERE voided_at IS NULL AND user_id = ANY (%s) AND work_date = ANY (%s) GROUP BY user_id, work_date""",
        (users, days))}


# --- logging and voiding one entry ----------------------------------------------------------------------

def log(conn: psycopg.Connection, persona_id: str, engagement_id: int, task_id: int, user_id: str, work_date: date,
        hours: float, note: str | None, today: date | None = None, subtask_id: int | None = None) -> dict:
    """Book one person's hours on one task (or one of its subtasks) on one day. Hours on a subtask count towards
    its task. Caller commits."""
    p = _runner(conn, persona_id)
    today = today or date.today()
    sample = _open_for_time(conn, p, engagement_id)
    task = next((t for t in _tasks(conn, engagement_id) if t["id"] == task_id), None)
    if task is None:
        raise EngagementRefused(404, "This engagement has no such task.")
    subtask = None
    if subtask_id is not None:
        subtask = conn.execute("""SELECT title, status FROM engagement_subtasks
                                   WHERE id = %s AND task_id = %s AND removed_at IS NULL FOR UPDATE""",
                               (subtask_id, task_id)).fetchone()
        if subtask is None:
            raise EngagementRefused(404, "This task has no such subtask.")
    if user_id not in {x["id"] for x in _people(conn, p)}:
        raise EngagementRefused(422, "Choose someone on PQP's team.")
    hours = round(float(hours), 2)
    if not 0 < hours <= 24:
        raise EngagementRefused(422, "Hours are more than 0 and at most 24.")
    if work_date > today:
        raise EngagementRefused(422, "Time can't be booked to a day that hasn't happened yet.")
    booked = _day_totals(conn, {(user_id, work_date)}).get((user_id, work_date), 0.0)
    if booked + hours > 24:
        raise EngagementRefused(422, f"That would make {booked + hours:g} hours on {work_date:%d %b %Y} for one person.")
    note = (note or "").strip()[:NOTE_MAX] or None
    eid = conn.execute(
        """INSERT INTO engagement_time (engagement_id, task_id, subtask_id, user_id, work_date, hours, note, created_by)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s) RETURNING id""",
        (engagement_id, task_id, subtask_id, user_id, work_date, hours, note, p.id)).fetchone()[0]
    started = _start_tasks(conn, p, {task_id})
    if subtask is not None and subtask[1] == "not_started":
        conn.execute("""UPDATE engagement_subtasks SET status = 'in_progress', changed_by = %s, changed_at = now()
                         WHERE id = %s""", (p.id, subtask_id))
    out = {"id": eid, "engagement_id": engagement_id, "task_started": bool(started)}
    if sample:   # a sample: nothing in it happened, so nothing is recorded
        return out
    recorded = append_event(conn, f"user:{p.id}", "engagement_time_logged", {
        "engagement_id": engagement_id, "entry_id": eid, "task_id": task_id, "task": task["name"],
        **({"subtask_id": subtask_id, "subtask": subtask[0]} if subtask else {}), "user": user_id,
        "date": work_date.isoformat(), "hours": hours, "note": note, "task_started": bool(started)})
    return out | {"receipt": _receipt(recorded)}


def void(conn: psycopg.Connection, persona_id: str, engagement_id: int, entry_id: int, reason: str | None) -> dict:
    """Void a time entry booked by mistake. It stays on record, marked void, with the reason. Caller commits."""
    p = _runner(conn, persona_id)
    reason = (reason or "").strip()[:NOTE_MAX]
    if not reason:
        raise EngagementRefused(422, "Say why the entry is void: it is kept with the entry and in the audit trail.")
    sample = _open_for_time(conn, p, engagement_id)
    row = conn.execute("""SELECT voided_at, user_id, work_date, hours FROM engagement_time
                           WHERE id = %s AND engagement_id = %s FOR UPDATE""", (entry_id, engagement_id)).fetchone()
    if row is None:
        raise EngagementRefused(404, "This engagement has no such time entry.")
    if row[0] is not None:
        raise EngagementRefused(409, "This entry is already void.")
    conn.execute("UPDATE engagement_time SET voided_at = now(), voided_by = %s, void_reason = %s WHERE id = %s",
                 (p.id, reason, entry_id))
    out = {"id": entry_id, "engagement_id": engagement_id, "voided": True}
    if sample:
        return out
    recorded = append_event(conn, f"user:{p.id}", "engagement_time_voided", {
        "engagement_id": engagement_id, "entry_id": entry_id, "user": row[1], "date": row[2].isoformat(),
        "hours": float(row[3]), "reason": reason})
    return out | {"receipt": _receipt(recorded)}


# --- reading a timesheet file -----------------------------------------------------------------------------

def _key(text: object) -> str:
    return re.sub(r"[^a-z]", "", str(text or "").lower())


def _rows(content: bytes, filename: str) -> list[list[object]]:
    """The file's rows as lists of cell values, CSV or Excel."""
    if content[:2] == b"PK" or filename.lower().endswith((".xlsx", ".xlsm")):
        try:
            cells = read_cells(content)
        except XlsxUnreadable as e:
            raise EngagementRefused(422, str(e)) from e
        if not cells:
            return []
        width = max(c for _, c in cells)
        return [[cells.get((r, c)) for c in range(1, width + 1)] for r in range(1, max(r for r, _ in cells) + 1)]
    for encoding in ("utf-8-sig", "cp1252"):
        try:
            text = content.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise EngagementRefused(422, "The file could not be read as text or as an Excel workbook.")
    # the separator is whichever of comma, semicolon (European Excel) and tab the opening lines use most
    head = "\n".join(text.splitlines()[:20])
    delimiter = max(",;\t", key=head.count)
    return [list(r) for r in csv.reader(io.StringIO(text), delimiter=delimiter)]


def _columns(rows: list[list[object]]) -> tuple[int, dict[str, int]]:
    """The header row (index) and which column holds what. The date, person, task and hours are required."""
    for i, row in enumerate(rows[:20]):
        found: dict[str, int] = {}
        for c, value in enumerate(row):
            k = _key(value)
            for field, words in HEADERS.items():
                if field not in found and k in words:
                    found[field] = c
        if {"date", "hours"} <= found.keys() and ("person" in found or "task" in found):
            missing = [f for f in ("person", "task") if f not in found]
            if missing:
                raise EngagementRefused(422, f"The timesheet has no {' or '.join(missing)} column. Its header row needs "
                                             "Date, Person, Task and Hours (and Note if you like).")
            return i, found
    raise EngagementRefused(422, "No header row found. The timesheet needs columns headed Date, Person, Task and Hours "
                                 "(and Note if you like): download the template to start from.")


def _date(value: object) -> date | None:
    if isinstance(value, float) and 20000 < value < 80000:      # an Excel date serial number
        return date(1899, 12, 30) + timedelta(days=int(value))
    if isinstance(value, (date, datetime)):
        return value if isinstance(value, date) and not isinstance(value, datetime) else value.date()
    text = str(value or "").strip()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d/%m/%y", "%d-%m-%Y", "%d.%m.%Y", "%d %b %Y", "%d %B %Y", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def _hours(value: object) -> float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value or "").strip().lower().replace(",", ".").removesuffix("h").removesuffix("hrs").strip()
    if m := re.fullmatch(r"(\d{1,2}):([0-5]\d)", text):     # 1:30 is an hour and a half
        return int(m.group(1)) + int(m.group(2)) / 60
    try:
        return float(text)
    except ValueError:
        return None


def _task(value: object, tasks: list[dict]) -> tuple[dict | None, str | None]:
    """A task by its number (3, Task 3, "Task 3 · Kick-off meeting") or its exact name, if only one has it."""
    if isinstance(value, float) and value.is_integer():
        value = str(int(value))
    text = " ".join(str(value or "").split())
    if not text:
        return None, "No task"
    if m := re.match(r"^(?:task\s*)?(\d+)\b", text, re.IGNORECASE):
        n = int(m.group(1))
        found = next((t for t in tasks if t["number"] == n), None)
        return (found, None) if found else (None, f"There is no task {n}: the plan has {len(tasks)}")
    named = [t for t in tasks if t["name"].lower() == text.lower()]
    if len(named) == 1:
        return named[0], None
    if named:
        return None, f"{len(named)} tasks are called “{text}”: give its number instead, e.g. Task {named[0]['number']}"
    return None, f"No task called “{text}”"


def _person(value: object, people: list[dict]) -> tuple[dict | None, str | None]:
    text = " ".join(str(value or "").split())
    if not text:
        return None, "No person"
    found = [x for x in people if text.lower() in (x["id"].lower(), x["name"].lower())]
    if found and len({x["name"].lower() for x in found}) == 1:
        return found[0], None       # one person (with an account per role): the preferred account comes first
    if found:
        return None, f"More than one person is called “{text}”: use their user id"
    return None, f"“{text}” is not on PQP's team"


def check(conn: psycopg.Connection, persona_id: str, engagement_id: int, content: bytes, filename: str,
          today: date | None = None) -> dict:
    """Read a timesheet and say what importing it would book, row by row. Records nothing."""
    p = _runner(conn, persona_id)
    today = today or date.today()
    if len(content) > MAX_FILE_BYTES:
        raise EngagementRefused(413, "The timesheet must be 8 MB or smaller.")
    found = conn.execute("SELECT status, created_by FROM engagements WHERE id = %s AND tenant_id = %s",
                         (engagement_id, p.tenant_id)).fetchone()
    if found is None or _hidden_test(conn, p, found[1]):
        raise EngagementRefused(404, "No engagement with this number is visible to you.")
    _check_runs(conn, p, engagement_id)
    rows = _rows(content, filename)
    head, cols = _columns(rows)
    tasks, people = _tasks(conn, engagement_id), _people(conn, p, engagement_id)
    cell = lambda row, field: row[cols[field]] if field in cols and cols[field] < len(row) else None

    out: list[dict] = []
    for n, row in enumerate(rows[head + 1:], start=head + 2):
        raw_date, raw_hours = cell(row, "date"), cell(row, "hours")
        if not str(raw_date or "").strip() and not str(raw_hours or "").strip():
            continue        # a blank row, or a template row nobody filled in
        problems: list[str] = []
        day = _date(raw_date)
        if day is None:
            problems.append(f"“{raw_date or ''}” is not a date")
        elif day > today:
            problems.append("The date is in the future")
        hours = _hours(raw_hours)
        if hours is None:
            problems.append(f"“{raw_hours or ''}” is not a number of hours")
        elif not 0 < hours <= 24:
            problems.append("Hours are more than 0 and at most 24")
        task, problem = _task(cell(row, "task"), tasks)
        if problem:
            problems.append(problem)
        person, problem = _person(cell(row, "person"), people)
        if problem:
            problems.append(problem)
        note = " ".join(str(cell(row, "note") or "").split())[:NOTE_MAX] or None
        out.append({"line": n, "date": day.isoformat() if day else None, "person_id": person and person["id"],
                    "person": person["name"] if person else str(cell(row, "person") or ""),
                    "task_id": task and task["id"], "task_number": task and task["number"],
                    "task": task["name"] if task else str(cell(row, "task") or ""),
                    "hours": round(hours, 2) if hours is not None else None, "note": note, "problems": problems,
                    "duplicate": False})
        if len(out) > MAX_ROWS:
            raise EngagementRefused(422, f"A timesheet can hold at most {MAX_ROWS} entries: split it into smaller files.")

    good = [r for r in out if not r["problems"]]
    # no one works more than 24 hours a day, counting what is already booked on any engagement
    booked = _day_totals(conn, {(r["person_id"], date.fromisoformat(r["date"])) for r in good})
    running: dict[tuple[str, str], float] = {}
    for r in good:
        k = (r["person_id"], r["date"])
        running[k] = running.get(k, booked.get((k[0], date.fromisoformat(k[1])), 0.0)) + r["hours"]
        if running[k] > 24:
            r["problems"].append(f"More than 24 hours on {r['date']} for {r['person']}")
    # the same person, task, day and hours already booked here: probably imported or logged before
    existing = {(u, t, d.isoformat(), float(h)) for u, t, d, h in conn.execute(
        """SELECT user_id, task_id, work_date, hours FROM engagement_time
            WHERE engagement_id = %s AND voided_at IS NULL""", (engagement_id,))}
    for r in out:
        r["duplicate"] = not r["problems"] and (r["person_id"], r["task_id"], r["date"], r["hours"]) in existing

    sha = hashlib.sha256(content).hexdigest()
    imported = conn.execute("""SELECT i.created_at, u.name FROM engagement_timesheet_imports i JOIN users u ON u.id = i.created_by
                                WHERE i.engagement_id = %s AND i.sha256 = %s""", (engagement_id, sha)).fetchone()
    valid = [r for r in out if not r["problems"]]
    return {"filename": filename[:200], "sha256": sha, "rows": out, "entries": len(valid),
            "hours": round(sum(r["hours"] for r in valid), 2), "problems": sum(1 for r in out if r["problems"]),
            "duplicates": sum(1 for r in out if r["duplicate"]),
            "already_imported": {"at": imported[0].isoformat(), "by": imported[1]} if imported else None,
            "engagement_status": found[0]}


def import_timesheet(conn: psycopg.Connection, persona_id: str, engagement_id: int, content: bytes, filename: str,
                     today: date | None = None) -> dict:
    """Book every row of a timesheet, or none: refused while any row has a problem. Caller commits."""
    p = _runner(conn, persona_id)
    sample = _open_for_time(conn, p, engagement_id)
    result = check(conn, persona_id, engagement_id, content, filename, today)
    if result["already_imported"]:
        raise EngagementRefused(409, "This timesheet has already been imported to this engagement.")
    if result["problems"]:
        raise EngagementRefused(422, f"{result['problems']} row{'s' if result['problems'] != 1 else ''} need fixing "
                                     "first. Nothing was imported.")
    if not result["entries"]:
        raise EngagementRefused(422, "The timesheet has no entries to import.")
    import_id = conn.execute(
        """INSERT INTO engagement_timesheet_imports (engagement_id, filename, sha256, entries, hours, created_by)
           VALUES (%s, %s, %s, %s, %s, %s) RETURNING id""",
        (engagement_id, result["filename"], result["sha256"], result["entries"], result["hours"], p.id)).fetchone()[0]
    with conn.cursor() as cur:
        cur.executemany(
            """INSERT INTO engagement_time (engagement_id, task_id, user_id, work_date, hours, note, import_id, created_by)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""",
            [(engagement_id, r["task_id"], r["person_id"], r["date"], r["hours"], r["note"], import_id, p.id)
             for r in result["rows"]])
    started = _start_tasks(conn, p, {r["task_id"] for r in result["rows"]})
    out = {"import_id": import_id, "engagement_id": engagement_id, "entries": result["entries"], "hours": result["hours"],
           "tasks_started": len(started)}
    if sample:
        return out
    days = sorted(r["date"] for r in result["rows"])
    recorded = append_event(conn, f"user:{p.id}", "engagement_timesheet_imported", {
        "engagement_id": engagement_id, "import_id": import_id, "filename": result["filename"],
        "sha256": result["sha256"], "entries": result["entries"], "hours": result["hours"],
        "from": days[0], "to": days[-1], "people": sorted({r["person_id"] for r in result["rows"]}),
        "tasks_started": started})
    return out | {"receipt": _receipt(recorded)}


# --- the template, and reading what is booked -----------------------------------------------------------

def template(conn: psycopg.Connection, persona_id: str, engagement_id: int) -> tuple[bytes, str]:
    """A timesheet workbook to fill in: one row per task to copy as needed, and the tasks and people for reference."""
    viewer = _staff(conn, persona_id)
    found = conn.execute("SELECT title, created_by, client_id FROM engagements WHERE id = %s AND tenant_id = %s",
                         (engagement_id, viewer.tenant_id)).fetchone()
    if found is None or _hidden_test(conn, viewer, found[1]) or not may_see(conn, viewer, found[2]):
        raise EngagementRefused(404, "No engagement with this number is visible to you.")
    tasks = _tasks(conn, engagement_id)
    sheet = Sheet("Timesheet", widths={1: 13, 2: 24, 3: 52, 4: 9, 5: 48}, freeze="A2")
    for c, h in enumerate(("Date", "Person", "Task", "Hours", "Note"), 1):
        sheet.put(1, c, h, "header")
    for i, t in enumerate(tasks):
        sheet.put(2 + i, 1, "", "input_text")
        sheet.put(2 + i, 2, "", "input_text")
        sheet.put(2 + i, 3, f"Task {t['number']} · {t['name']}", "text")
        sheet.put(2 + i, 4, "", "input_text")
        sheet.put(2 + i, 5, "", "input_text")
    ref = Sheet("Tasks and people", widths={1: 8, 2: 30, 3: 46, 5: 28, 6: 28})
    ref.put(1, 1, "Fill in Date (e.g. 2026-12-04), Person, Hours and Note on the Timesheet sheet; copy a row for more "
                  "days. Rows left without a date and hours are skipped.", "note")
    for c, h in ((1, "Task"), (2, "Phase"), (3, "Name"), (5, "Person"), (6, "User id")):
        ref.put(3, c, h, "header")
    for i, t in enumerate(tasks):
        ref.put(4 + i, 1, t["number"], "text")
        ref.put(4 + i, 2, t["phase"], "text")
        ref.put(4 + i, 3, t["name"], "text")
    for i, x in enumerate(_one_per_person(_people(conn, viewer, engagement_id))):
        ref.put(4 + i, 5, x["name"], "text")
        ref.put(4 + i, 6, x["id"], "text")
    content = workbook([sheet, ref], title=f"Timesheet: {found[0]}", author="PQP Group")
    return content, f"timesheet-engagement-{engagement_id}.xlsx"


def entries(conn: psycopg.Connection, engagement_id: int) -> list[dict]:
    """Every time entry of an engagement, newest day first, void ones included and marked."""
    return [{"id": i, "task_id": t, "subtask_id": st, "user_id": u, "user_name": un, "date": d.isoformat(),
             "hours": float(h), "note": n, "imported": imp is not None, "created_by_name": cn, "created_at": ca.isoformat(),
             "voided": va is not None, "void_reason": vr, "voided_by_name": vn}
            for i, t, st, u, un, d, h, n, imp, cn, ca, va, vr, vn in conn.execute(
                """SELECT e.id, e.task_id, e.subtask_id, e.user_id, u.name, e.work_date, e.hours, e.note, e.import_id,
                          c.name, e.created_at, e.voided_at, e.void_reason, v.name
                     FROM engagement_time e JOIN users u ON u.id = e.user_id JOIN users c ON c.id = e.created_by
                     LEFT JOIN users v ON v.id = e.voided_by
                    WHERE e.engagement_id = %s ORDER BY e.work_date DESC, e.id DESC""", (engagement_id,))]


def imports(conn: psycopg.Connection, engagement_id: int) -> list[dict]:
    return [{"id": i, "filename": f, "entries": n, "hours": float(h), "created_by_name": c, "created_at": a.isoformat()}
            for i, f, n, h, c, a in conn.execute(
                """SELECT i.id, i.filename, i.entries, i.hours, u.name, i.created_at FROM engagement_timesheet_imports i
                     JOIN users u ON u.id = i.created_by WHERE i.engagement_id = %s ORDER BY i.created_at DESC""",
                (engagement_id,))]
