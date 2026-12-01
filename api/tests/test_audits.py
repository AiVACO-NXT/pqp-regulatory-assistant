"""Audit checklist, report, observation letter and CAPA response form. No database, no model.

    uv run pytest -q tests/test_audits.py
"""

import io
import zipfile
from datetime import date

import pytest
from docx import Document

from app.audits import checklist, report, scope
from app.sop import pack as packs
from app.sow_workbook import WorkbookRefused

TODAY = date(2026, 12, 1)
FIELDS = {"auditee": "Ashford Biomanufacturing, Inc.", "client": "Bluefield Therapeutics, Inc.", "start": "2026-11-17",
          "end": "2026-11-18", "lead": "Ruth Calder", "reference": "BLF-AUD-0142"}


@pytest.fixture(scope="module")
def sterile():
    return scope.build("sterile_cmo", ["GB", "EU"], qp_certification=True)


def _refs(content):
    return [r["ref"] for a in content["areas"] for t in a["topics"] for r in t["requirements"]]


def test_every_area_names_real_packs_once_and_every_site_type_real_areas():
    ids = set(packs.type_ids())
    listed = [p for a in scope.config()["areas"] for p in a["packs"]]
    assert set(listed) <= ids and len(listed) == len(set(listed))
    assert ids - set(listed) == set()          # every SOP type belongs to an area
    for st in scope.config()["site_types"]:
        assert set(st["areas"]) <= set(scope.areas())
    assert {g["id"] for g in scope.config()["grades"] if g["finding"]} == set(report.ORDER)


def test_the_checklist_quotes_the_packs_and_repeats_nothing(sterile):
    quotes = [r["quote"] for a in sterile["areas"] for t in a["topics"] for r in t["requirements"]]
    assert len(quotes) == len({" ".join(q.lower().split()) for q in quotes}) == sterile["count"] > 300
    first = sterile["areas"][0]["topics"][0]["requirements"][0]
    assert scope.requirement(first["key"])["quote"] == first["quote"]


def test_a_distributor_is_audited_against_gdp_not_manufacturing_gmp():
    c = scope.build("distributor", ["GB", "EU"])
    sources = {r["source"] for a in c["areas"] for t in a["topics"] for r in t["requirements"]}
    assert "EU-GDP" in sources and not any(s.startswith("EU-GMP-") for s in sources) and "ICH-Q10" not in sources


def test_an_unknown_site_type_area_or_market_is_refused():
    for args in (("nope", ["GB"]), ("cmo", []), ("cmo", ["XX"])):
        with pytest.raises(scope.ScopeError):
            scope.build(*args)
    with pytest.raises(scope.ScopeError):
        scope.build("cmo", ["GB"], ["ZZZ"])


def test_the_workbook_reads_back_what_was_written(sterile):
    refs = _refs(sterile)
    data = checklist.build(sterile, fields=FIELDS, answers={refs[0]: ("Major", "Quality manual out of date.", "QM-001")})
    filled = checklist.read(data)
    assert filled["fields"]["auditee"] == FIELDS["auditee"] and len(filled["rows"]) == sterile["count"]
    assert filled["rows"][0] == {"ref": refs[0], "key": filled["rows"][0]["key"], "grade": "major",
                                 "finding": "Quality manual out of date.", "documents": "QM-001"}


def test_a_workbook_that_is_not_a_checklist_is_refused():
    with pytest.raises(WorkbookRefused):
        checklist.read(b"not a workbook")


def test_the_report_orders_observations_and_sets_response_dates(sterile):
    refs = _refs(sterile)
    answers = {r: ("Compliant", "", "") for r in refs[:50]}
    answers |= {refs[3]: ("Minor", "Logbook overwritten.", ""), refs[4]: ("Critical", "EM excursions not investigated.", ""),
                refs[5]: ("Recommendation", "Trend gowning failures.", "")}
    a = report.assemble(checklist.read(checklist.build(sterile, fields=FIELDS, answers=answers)), today=TODAY)
    assert [o["grade"] for o in a["observations"]] == ["critical", "minor", "recommendation"]
    assert [o["n"] for o in a["observations"]] == ["OBS-01", "OBS-02", "OBS-03"]
    assert [o["due"] for o in a["observations"]] == ["2026-12-16", "2027-01-30", None]
    assert a["worst"] == "critical" and "not acceptable" in a["conclusion"]
    name, z = report.bundle(a)
    files = zipfile.ZipFile(io.BytesIO(z)).namelist()
    assert name == "BLF-AUD-0142 audit documents.zip" and len(files) == 3
    text = "\n".join(p.text for p in Document(io.BytesIO(zipfile.ZipFile(io.BytesIO(z)).read(files[0]))).paragraphs)
    assert a["observations"][0]["req"]["quote"] in text and "EM excursions not investigated." in text


def test_a_checklist_that_is_not_ready_is_refused_with_every_problem(sterile):
    refs = _refs(sterile)
    with pytest.raises(report.ReportRefused) as e:
        report.assemble(checklist.read(checklist.build(sterile, answers={refs[0]: ("Major", "", "")})))
    problems = " ".join(e.value.problems)
    assert "Auditee" in problems and "Lead auditor" in problems and f"{refs[0]}: a Major grade needs the finding" in problems


def test_no_findings_gives_an_acceptable_conclusion(sterile):
    refs = _refs(sterile)
    a = report.assemble(checklist.read(checklist.build(sterile, fields=FIELDS, answers={refs[0]: ("Compliant", "", "")})))
    assert a["worst"] == "none" and a["observations"] == []
