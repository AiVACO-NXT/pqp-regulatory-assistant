"""The SOP document: sections in order, numbered, filled, and checked for requirement coverage.

Sections come from the pack (sop.yaml). A section either holds approved wording blocks, or is
generated from data: responsibilities (from the procedure's lanes), definitions (from the glossary,
quoted), the procedure (from the model), records, references (from the rules), history and the
flowchart. Numbering (sections and tables) is fixed before any text is filled, so a step can say
"the scales in section 7" or "Table 4" and stay right when an optional section drops out.

Coverage: every requirement that applies to this client (by jurisdiction and its `applies_when`) must
be met by at least one included block, step or role. A requirement left uncovered blocks the draft.
"""

from app.sop.conditions import holds
from app.sop.procedure import step_items
from app.sop.text import TextContext, labels, segments

JURISDICTION_NAMES = {"international": "International", "EU": "European Union", "GB": "Great Britain",
                      "US": "United States"}


def numbering(sop: dict, scope: dict) -> tuple[dict, dict, list[dict]]:
    """Section numbers, table numbers and the included sections, before any text is rendered."""
    sections, tables, included = {}, {}, []
    n = t = 0
    for s in sop["sections"]:
        if not holds(s.get("when"), scope):
            continue
        included.append(s)
        if not s.get("appendix"):
            n += 1
            sections[s["id"]] = str(n)
        for b in s.get("blocks", []):
            if "table" in b and holds(b.get("when"), scope):
                t += 1
                tables[b["table"]["id"]] = t
    return sections, tables, included


def applies(req: dict, sources: dict, scope: dict) -> bool:
    jurisdictions = sources[req["source"]]["jurisdictions"]
    markets = scope["answers"].get("markets") or []
    in_force_here = "international" in jurisdictions or any(m in jurisdictions for m in markets)
    return in_force_here and holds(req.get("applies_when"), scope)


def assemble(pack: dict, scope: dict, ctx: TextContext, instance: dict, included: list[dict],
             *, rules: dict, today: str, draft_ref: str | None, diagram: dict, client_name: str) -> tuple[list, list]:
    sop, answers = pack["sop"], scope["answers"]
    where: dict[str, list[str]] = {}   # requirement -> places that meet it

    def met(basis, place):
        for b in basis or []:
            where.setdefault(b, []).append(place)

    blocks = [{"kind": "notice", "text": " ".join(sop["notice"].split())},
              {"kind": "title", "text": sop["title"], "sub": client_name},
              {"kind": "control", "rows": _control_rows(pack, answers, draft_ref)}]
    for s in included:
        number = ctx.sections.get(s["id"])
        heading = f"{number}. {s['title']}" if number else s["title"]
        blocks.append({"kind": "h2", "text": heading, "section": s["id"]})
        place = f"section {number}" if number else s["title"]
        gen = s.get("generate")
        if gen == "responsibilities":
            items = []
            for lane in instance["lanes"]:
                steps = [n["step"] for n in instance["nodes"] if n["lane"] == lane["id"] and n["step"]]
                items.append({"title": lane["label"], "role": lane["role_name"], "duties": lane["duties"], "steps": steps})
                met(lane["basis"], place)
            blocks.append({"kind": "roles", "items": items})
        elif gen == "definitions":
            items = []
            for term in s.get("terms", []):
                spec = term if isinstance(term, dict) else {"term": term}
                if not holds(spec.get("when"), scope):
                    continue
                g = pack["glossary"][spec["term"]]
                src = pack["sources"][g["source"]]["title"].split(":")[0]
                items.append({"term": g["term"], "definition": " ".join(g["definition"].split()),
                              "source": f"{src}, {g['locator']}"})
            blocks.append({"kind": "terms", "items": items})
        elif gen == "procedure":
            phases, opening, closing = step_items(instance)
            if opening:
                blocks.append({"kind": "p", "segments": [{"text": opening}]})
            for phase in phases:
                blocks.append({"kind": "h3", "text": f"{phase['number']} {phase['title']}"})
                blocks.append({"kind": "steps", "items": phase["items"]})
            if closing:
                blocks.append({"kind": "p", "segments": [{"text": closing}]})
            for n in instance["nodes"]:
                met(n["basis"], n["step"] or place)
        elif gen == "records":
            seen, items = set(), []
            for n in instance["nodes"]:
                for r in n["records"]:
                    if r not in seen:
                        seen.add(r)
                        items.append([{"text": f"{r} ({n['step']})" if n["step"] else r}])
            blocks.append({"kind": "bullets", "items": items})
            blocks.append({"kind": "p", "segments": [{"text": "Retention: "}] + segments("{{retention}}", ctx)})
        elif gen == "references":
            blocks += _references(pack, rules, ctx)
        elif gen == "history":
            blocks.append({"kind": "table", "caption": None, "header": ["Version", "Date", "Description of change"],
                           "rows": [["Draft", today, (f"New procedure, drafted from knowledge pack {pack['id']} "
                                                      f"v{sop['version']} ({_status(sop)}).")]]})
        elif gen == "diagram":
            blocks.append(diagram)
        for b in s.get("blocks", []):
            if not holds(b.get("when"), scope):
                continue
            met(b.get("basis"), place)
            if "p" in b:
                blocks.append({"kind": "p", "segments": segments(b["p"], ctx)})
            elif "bullets" in b:
                qid = b["bullets"]["from"]
                q = ctx.questions[qid]
                blocks.append({"kind": "bullets", "field": qid,
                               "items": [[{"text": t, "field": qid, "filled": True}] for t in labels(q, answers.get(qid) or [])]
                               or [[{"text": f"[{qid.replace('_', ' ')}]", "field": qid, "filled": False}]]})
            elif "table" in b:
                blocks.append(_answer_table(b["table"], ctx))
    coverage = []
    for req in pack["requirements"].values():
        source = pack["sources"][req["source"]]
        coverage.append({"id": req["id"], "source": req["source"], "source_title": source["title"],
                         "locator": req["locator"], "quote": " ".join(req["quote"].split()), "class": req["class"],
                         "applies": applies(req, pack["sources"], scope), "met_by": where.get(req["id"], []),
                         "checked_in_corpus": bool(source.get("corpus"))})
    return blocks, coverage


def _status(sop: dict) -> str:
    return "pending SME approval" if sop["status"] != "approved" else "SME-approved"


def _control_rows(pack: dict, answers: dict, draft_ref: str | None) -> list[dict]:
    years = answers.get("review_interval")
    rows = [("Title", pack["sop"]["title"]),
            ("Document number", answers.get("sop_number") or "Assigned by the client's document system"),
            ("Version", f"Draft for review ({draft_ref})" if draft_ref else "Draft for review"),
            ("Supersedes", answers.get("supersedes") or "None (new procedure)"),
            ("Owner", answers.get("owner_department") or "[owner department]"),
            ("Applies to", answers.get("sites") or "[sites]"),
            ("Effective date", "Set when the client approves this procedure in its own document system"),
            ("Periodic review", f"Within {years} years of the effective date" if years else "[review interval]"),
            ("Approval", "Recorded in the client's document system. This draft is not approved.")]
    return [{"label": k, "text": v} for k, v in rows]


def _answer_table(spec: dict, ctx: TextContext) -> dict:
    q = ctx.questions[spec["from"]]
    rows = ctx.values.get(spec["from"]) or []
    columns = q["columns"]

    def cell(col, value):
        if col["type"] == "choice":
            return col["options"].get(value, str(value))
        return "" if value is None else str(value)

    number = ctx.tables.get(spec["id"])
    return {"kind": "table", "field": spec["from"], "id": spec["id"],
            "caption": f"Table {number}: {spec['caption']}" if number else spec["caption"],
            "header": [c["label"] for c in columns],
            "rows": [[cell(c, r.get(c["key"])) for c in columns] for r in rows]
            or [["[" + spec["from"].replace("_", " ") + "]"] + [""] * (len(columns) - 1)]}


def _references(pack: dict, rules: dict, ctx: TextContext) -> list[dict]:
    groups: dict[str, list] = {}
    for sid in rules["cite"]:
        src = pack["sources"][sid]
        key = "international" if "international" in src["jurisdictions"] else "+".join(src["jurisdictions"])
        text = f"{src['title']} ({src['version']})"
        if src.get("absent"):
            text += ". Contains no provision on quality risk management; cited so the procedure does not claim one."
        groups.setdefault(key, []).append([{"text": text}])
    out = []
    for key, items in groups.items():
        name = " and ".join(JURISDICTION_NAMES.get(j, j) for j in key.split("+"))
        out.append({"kind": "p", "segments": [{"text": f"{name}:", "strong": True}]})
        out.append({"kind": "bullets", "items": items})
    related = []
    for sop_type, title in ctx.sop_titles.items():
        code = ctx.sop_index.get(sop_type)
        related.append([{"text": f"{title}: "}, {"text": code, "kind": "sop", "filled": True} if code else
                        {"text": "not yet written", "kind": "gap", "sop": sop_type, "filled": False}])
    if related:
        out.append({"kind": "p", "segments": [{"text": "Related procedures:", "strong": True}]})
        out.append({"kind": "bullets", "items": related})
    return out


def plain_lines(blocks: list[dict]) -> list[str]:
    """The document's text, block by block (what tests compare with the Word file)."""
    join = lambda segs: "".join(s["text"] for s in segs)
    lines = []
    for b in blocks:
        k = b["kind"]
        if k in ("notice", "h2", "h3"):
            lines.append(b["text"])
        elif k == "title":
            lines += [b["text"], b["sub"]]
        elif k == "control":
            lines += [f"{r['label']}: {r['text']}" for r in b["rows"]]
        elif k == "p":
            lines.append(join(b["segments"]))
        elif k == "bullets":
            lines += [join(i) for i in b["items"]]
        elif k == "roles":
            lines += [f"{i['title']} ({i['role']}): {join(i['duties'])}" for i in b["items"]]
        elif k == "terms":
            lines += [f"{i['term']}: {i['definition']} ({i['source']})" for i in b["items"]]
        elif k == "table":
            if b.get("caption"):
                lines.append(b["caption"])
            lines += [" | ".join(r) for r in [b["header"], *b["rows"]]]
        elif k == "steps":
            for i in b["items"]:
                lines.append(f"{i['step']} {i['role']}: {join(i['segments'])} {' '.join(i['then'])}".strip())
        elif k == "diagram":
            lines.append(b.get("caption") or "")
    return lines

