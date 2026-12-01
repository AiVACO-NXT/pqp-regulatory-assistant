# Audit documents

For an audit of a site (a contract manufacturer, laboratory, distributor and so on), the Assistant makes:

1. **The checklist** (Excel): every requirement that applies to that kind of site, word for word, grouped by
   audit area, with a grade list, space for the finding and the documents reviewed, and the records to ask for.
2. **The report, observation letter and CAPA response form** (Word, one zip): from the checklist once the
   auditor has filled it in.

No model is called and nothing is recorded. The findings and grades are the auditor's own and are copied as
written. Every document is a draft for the lead auditor to review and sign.

## In the web app

**Work > Audits** (consultants and QA staff; the read-only auditor role cannot draft):

1. Choose the kind of site, the markets it supplies, whether a QP certifies batches there, and the areas. A
   client and one of its sites from the client register fill in the checklist's details.
2. Download the checklist, grade every row during the audit, and fill in the Audit sheet.
3. Upload the filled checklist. If it is not ready, the page lists every problem (a missing lead auditor or
   first audit day, a Major grade with no finding, a grade not on the list). Otherwise the zip downloads.

API: `GET /audits/options`, `POST /audits/checklist`, `POST /audits/report`.

From the command line:

    cd api
    uv run python -m app.audits types
    uv run python -m app.audits checklist sterile_cmo GB,EU --qp -o checklist.xlsx
    uv run python -m app.audits report filled.xlsx -o audit.zip

## How the checklist is made

The requirements are not written for the checklist. `drafting/audit/audit.yaml` groups the SOP knowledge
packs into 15 audit areas, and each kind of site has a profile (organisation type, products, sterile or not).
For the chosen site, every pack in the chosen areas is evaluated with that profile and the markets, using the
pack's own decision tables, and the requirements that apply are listed with their verified quotations. A
requirement already listed under an earlier topic is not repeated. Each topic also lists the records its SOP
creates, as "records to request".

Each kind of site can leave out standards that do not apply to it (`exclude_sources`). A wholesaler is audited
against the GDP guidelines, so its checklist leaves out manufacturing GMP (EU GMP, ICH Q10, ICH Q7, 21 CFR
211 and Part 11).

Typical sizes: about 450 to 575 requirements for a sterile contract manufacturer, about 160 to 350 for a
laboratory, and about 80 for an EU/GB distributor.

## How the report is made

The report reads only four things from each checklist row: its grade, finding, documents reviewed and hidden
key. The requirement quoted against each observation comes from the current knowledge pack, never from the
workbook, so editing the requirement text in Excel cannot change what the report quotes.

- Observations are numbered OBS-01 onwards, most serious first.
- Each observation gets a response date from its grade: 15 days for critical, 30 for major, 60 for minor, and
  none for a recommendation.
- The conclusion is chosen by the most serious grade found.
- The report also has a coverage table by area, the grading scale and an approval block.
- The letter lists the observations and asks for a CAPA plan on the CAPA response form, which has one table
  per observation (root cause, correction, corrective and preventive action, owner, date, effectiveness check).

The grading scale, response times, conclusions and letter wording are authored, so `audit.yaml` is
`sme_review` and every document carries its notice until an expert approves it.

## Checks

    uv run pytest -q tests/test_audits.py

These check that:

- every SOP type belongs to exactly one audit area;
- the checklist quotes the packs and repeats nothing;
- a distributor gets GDP and not manufacturing GMP;
- the workbook reads back what was written;
- the report orders observations and sets response dates;
- an unready checklist is refused with every problem listed.

## Known gaps

- The packs quote the GDP guidelines only where the distribution SOPs needed them. A distributor's personnel,
  deviation and CAPA, and supplier areas are therefore empty, and the checklist says so. A US distributor has
  no DSCSA source yet.
- The checklist is not stored. Download it, fill it in and upload it; the app keeps no audit record.
- Word files were checked by reading their text back, not by opening them in Word.
