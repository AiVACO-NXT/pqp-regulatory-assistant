# Corpus sources

## Public regulatory library (`public/`)

Official documents, unmodified, downloaded 2026-10-27. Metadata for each is in
the matching `*.meta.yaml`.

| File | Issuer | Status | SHA-256 |
|---|---|---|---|
| `eu-gmp-annex-11.pdf` | European Commission | In force (since 30 June 2011) | `8ec11211ba33bf88…` |
| `eu-gmp-annex-22-draft.pdf` | European Commission | Consultation draft (2025) | `284729b4601b748b…` |
| `ich-q9r1.pdf` | ICH | Step 4, adopted 18 January 2023 | `eff3690df5a1eae6…` |
| `ich-q10.pdf` | ICH | Step 4, 4 June 2008 | `396b99197692a2fd…` |

Draft Annex 22 may change on finalisation: EMA reported in October 2026 that
consultation feedback largely supported allowing generative AI and LLMs in GMP
use. Every answer citing it must carry its `required_qualifier`.

### Added for PQP (downloaded 2026-11-20)

Import and QP certification of investigational medicinal products, sterile and
advanced-therapy manufacture, and US GMP. Every regulatory document now states
its `jurisdiction` (GB, NI, EU, US or international).

| File | Issuer | Applies in | Status | SHA-256 |
|---|---|---|---|---|
| `eu-gmp-annex-16.pdf` | European Commission | EU, GB | In force since 15 April 2016 | `0026915ece71734e…` |
| `eu-gmp-annex-13.pdf` | European Commission | GB | 2010 text, in force in GB; replaced in the EU and NI by Delegated Regulation (EU) 2017/1569 | `cd3da51600e096c1…` |
| `eu-gmp-annex-1.pdf` | European Commission | EU, GB | In force since 25 August 2023 (point 8.123 from 25 August 2024) | `add86ed65ac9dbf0…` |
| `eu-gmp-part-iv-atmp.pdf` | European Commission | EU, GB | Applies since 22 May 2018; confirm the current MHRA position | `6bec4df5643e2f28…` |
| `MHRA-IMP-IMPORT_v2025-02-12.md` | MHRA (gov.uk) | GB | Published 12 February 2025 | `673f5dbf7dca3df3…` |
| `MHRA-IMP-COUNTRIES_v2025-02-12.md` | MHRA (gov.uk) | GB | Published 12 February 2025 | `92f3844820b0aca1…` |
| `MHRA-IMP-AUTHORISATION_v2025-02-12.md` | MHRA (gov.uk) | GB | Published 12 February 2025 | `cd2c598c3b479f62…` |
| `MHRA-CT-GMP_v2026-04-28.md` | MHRA (gov.uk) | GB | Effective since the amended Clinical Trials Regulations took effect on 28 April 2026 | `d1985620cb0aec75…` |
| `US-CFR-211_v2026-11-18.md` | US FDA (eCFR) | US | eCFR text current as of 18 November 2026 | `7ea052f000dabc51…` |

The gov.uk pages and the eCFR part have no PDF, so they are converted to
Markdown with the wording unchanged (each file's `converted` field says how).
The three MHRA import pages predate the amended Clinical Trials Regulations;
check them for updates before the demo. Reuse: EU documents under Commission
Decision 2011/833/EU, gov.uk under the Open Government Licence v3.0, eCFR is a
US Government work. The MHRA Orange Guide is a paid publication and is not used.

Known gap: Annex 1 and Part IV are cited by chapter, not by paragraph, because
the PDF parser only finds their chapter headings. The EU GDP guidelines
(2013/C 343/01) are not yet included because EUR-Lex blocks automated download.

## PQP Group (`pqp/`)

| Folder | Content | `confidence` | What the checks require |
|---|---|---|---|
| `company/` | Facts from pqpgroup.com (PQP-CO-001 to 003) | `verified` | `source_url` |
| `company/` | Legal entities and MIA(IMP) licence (PQP-CO-004), from the internal handover note | `unconfirmed` | `required_qualifier`, shown in every answer |
| `practice/` | How comparable consultancies sell and deliver work (PQP-IP-001 to 004) | `industry_practice` | `required_qualifier`, shown in every answer |
| `reference/` | Glossary written from public knowledge (PQP-GL-001) | `authored` | normal review |
| `shared/` | PQP's quality system: AI-use policy and SOPs | `synthetic` until replaced by PQP's own (`internal_approved`) | synthetic-data banner |
| `halcyra/`, `ferrowmoor/` | Client engagements | `synthetic` | synthetic-data banner |

Bluefield Therapeutics, Ashford Biomanufacturing and Kingsley Pharma Services,
their products, batches and people are fictional. Pricing figures from the
handover note are deliberately not loaded: pricing questions should be routed to
the Commercial Director.

## NorthBridge CDMO (`northbridge/`)

Entirely synthetic. NorthBridge CDMO, Aldermoor Biologics, Corvane Therapeutics,
their products, batches, equipment and people are fictional and exist only to
demonstrate governed retrieval.
