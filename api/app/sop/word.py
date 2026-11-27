"""The Word file of an SOP draft, built from the same blocks as the preview.

A4 pages with the draft stamp and the not-compliance-ready notice in every header; the flowchart is
the PNG drawn from the stored layout (python-docx cannot embed SVG), fitted to the page.
"""

import io

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Mm, Pt, RGBColor

RED, GREEN, GREY = RGBColor(0xB4, 0x23, 0x18), RGBColor(0x1E, 0x7B, 0x4A), RGBColor(0x55, 0x61, 0x6D)
TEXT_W_MM = 170.0      # A4 portrait, 20 mm margins
FIGURE_H_MM = 232.0    # page height left for a figure under the heading, caption, header and footer
NEXT_FIGURE_H_MM = 244.0  # continuation pages have no section heading


def _shade(paragraph, fill: str) -> None:
    ppr = paragraph._p.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    ppr.append(shd)


def _runs(paragraph, segs: list[dict]) -> None:
    for s in segs:
        run = paragraph.add_run(s["text"])
        if s.get("strong"):
            run.bold = True
        if s.get("filled") is False:
            run.font.color.rgb = RED


def build_docx(blocks: list[dict], *, stamp: str, approved: bool, footer: str, title: str, author: str,
               pages: list[tuple[bytes, float, float]] | None, signature: str | None = None) -> bytes:
    doc = Document()
    normal = doc.styles["Normal"]
    normal.font.name, normal.font.size = "Calibri", Pt(10.5)
    section = doc.sections[0]
    section.page_width, section.page_height = Mm(210), Mm(297)
    section.left_margin = section.right_margin = Mm(20)
    section.top_margin = section.bottom_margin = Mm(20)
    head = section.header.paragraphs[0]
    run = head.add_run(stamp)
    run.bold, run.font.size = True, Pt(11)
    run.font.color.rgb = GREEN if approved else RED
    head.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    notice = next((b["text"] for b in blocks if b["kind"] == "notice"), None)
    if notice:
        p = section.header.add_paragraph()
        r = p.add_run(notice)
        r.italic, r.font.size = True, Pt(8)
        r.font.color.rgb = RED
        p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    if signature:
        section.header.add_paragraph(signature).alignment = WD_ALIGN_PARAGRAPH.RIGHT
    foot = section.footer.paragraphs[0]
    foot.text = footer
    foot.runs[0].font.size = Pt(8)
    doc.core_properties.title, doc.core_properties.author = title, author

    for b in blocks:
        kind = b["kind"]
        if kind == "notice":
            p = doc.add_paragraph()
            r = p.add_run(b["text"])
            r.bold, r.font.color.rgb = True, RED
            _shade(p, "FBEAEA")
        elif kind == "title":
            doc.add_heading(b["text"], level=0)
            sub = doc.add_paragraph(b["sub"])
            sub.runs[0].font.color.rgb = GREY
        elif kind == "control":
            table = doc.add_table(rows=len(b["rows"]), cols=2)
            table.style = "Table Grid"
            for i, row in enumerate(b["rows"]):
                table.cell(i, 0).text = row["label"]
                table.cell(i, 0).paragraphs[0].runs[0].bold = True
                table.cell(i, 1).text = row["text"]
            doc.add_paragraph()
        elif kind == "h2":
            if b.get("section") == "flowchart":
                doc.add_page_break()
            doc.add_heading(b["text"], level=1)
        elif kind == "h3":
            doc.add_heading(b["text"], level=2)
        elif kind == "p":
            _runs(doc.add_paragraph(), b["segments"])
        elif kind == "bullets":
            for item in b["items"]:
                _runs(doc.add_paragraph(style="List Bullet"), item)
        elif kind == "roles":
            for item in b["items"]:
                p = doc.add_paragraph(style="List Bullet")
                p.add_run(item["title"]).bold = True
                p.add_run(f" ({item['role']}): ")
                _runs(p, item["duties"])
                if item["steps"]:
                    p.add_run(f" Steps {', '.join(item['steps'])}.")
        elif kind == "terms":
            for item in b["items"]:
                p = doc.add_paragraph()
                p.add_run(item["term"]).bold = True
                p.add_run(f": {item['definition']} ")
                src = p.add_run(f"({item['source']})")
                src.italic, src.font.color.rgb = True, GREY
        elif kind == "table":
            if b.get("caption"):
                cap = doc.add_paragraph()
                cap.add_run(b["caption"]).bold = True
            rows = [b["header"], *b["rows"]]
            table = doc.add_table(rows=len(rows), cols=len(b["header"]))
            table.style = "Table Grid"
            for r, row in enumerate(rows):
                for c, text in enumerate(row):
                    table.cell(r, c).text = text
                    if r == 0:
                        for run in table.cell(r, c).paragraphs[0].runs:
                            run.bold = True
            doc.add_paragraph()
        elif kind == "steps":
            for item in b["items"]:
                p = doc.add_paragraph()
                p.paragraph_format.left_indent = Mm(14)
                p.paragraph_format.first_line_indent = Mm(-14)
                p.add_run(f"{item['step']}\t").bold = True
                p.add_run(f"{item['role']}: ").bold = True
                _runs(p, item["segments"])
                if item["then"]:
                    p.add_run(" " + " ".join(item["then"]))
        elif kind == "diagram":
            if pages:
                for i, (png, width_mm, _) in enumerate(pages):
                    if i:
                        doc.add_page_break()
                    doc.add_picture(io.BytesIO(png), width=Mm(width_mm))
                    doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
                    part = f" (part {i + 1} of {len(pages)})" if len(pages) > 1 else ""
                    cap = doc.add_paragraph((b.get("caption") or "") + part)
                    cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
                    cap.runs[0].italic = True
            else:
                _runs(doc.add_paragraph(), [{"text": "Flowchart not laid out.", "filled": False}])
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()
