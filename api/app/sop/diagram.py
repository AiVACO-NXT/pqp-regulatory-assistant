"""The swimlane diagram: box sizes, layout checks, and one drawing for both the preview and Word.

Division of work (docs/sop-drafting-engine.md section 18):

  measure()       here: wraps every label with the bundled font (Liberation Sans) and sizes each box,
                  so the layout engine, the SVG and the PNG agree on text width to the pixel;
  layout          the web tier: ELK orders the steps, then the steps are placed in role lanes and the
                  connectors routed (web/src/lib/sop-layout.ts). It is stored, never recomputed;
  check_layout()  here: a stored layout is accepted only if it belongs to this exact model and every
                  box sits inside its own lane without overlapping another;
  draw()          here: one list of shapes from the model and the layout, written out as SVG for the
                  preview and as PNG for the Word file, so what the reviewer saw is what is signed.

Meaning is never carried by colour alone: shape says what a node is (box, diamond, pill, double-
barred box), line style says what an edge is (solid flow, long-dash rework loop), and the diagram
prints legibly in black and white.
"""

import io
import math
from functools import cache
from html import escape

from PIL import Image, ImageDraw, ImageFont

from app.sop.pack import PACKS

FONTS = {"regular": PACKS / "fonts" / "LiberationSans-Regular.ttf", "bold": PACKS / "fonts" / "LiberationSans-Bold.ttf"}
FONT_FAMILY = "'Liberation Sans', Arial, Helvetica, sans-serif"

# Boxes carry the step's short label (the full instruction is in the procedure text, same number).
# Sizes are chosen so a 5-lane procedure prints legibly: at 0.27 mm per px, 11 px text is 8.4 pt.
LABEL, LABEL_LH = 11, 13.5     # short step label
STEP, STEP_LH = 9.5, 12        # step number above the label
EDGE_LABEL = 9.5
TASK_W, TASK_TEXT_W = 114, 102
SUB_TEXT_W = 88                # sub-process: room for the side bars
DECISION_TEXT_W = 66
PILL_TEXT_W = 96
PAD = 7
LANE_MIN = 130                 # must equal LANE_MIN in web/src/lib/sop-layout.ts
LANE_TITLE, LANE_TITLE_LH = 10, 12
PRINT_MM_PER_PX = 0.27         # preferred print scale: 11 px labels print at 8.4 pt
MIN_LABEL_PT = 7.0             # below this the printed flowchart is flagged (check D-04)
PT_PER_MM = 72 / 25.4

INK, MUTED, LINE = "#1c252e", "#55616d", "#2f3b47"
THEME = {
    "lane_head": "#e6ecf1", "lane_border": "#8a99a8", "lane_fill": ("#ffffff", "#f5f7f9"),
    "phase": "#44515e", "phase_rule": "#c3ccd5",
    "box": "#ffffff", "terminal": "#e7f2eb", "terminal_line": "#2e6b45",
    "edge": "#3a4654", "rework": "#8a4b20",
}


@cache
def font(weight: str, size: float) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONTS[weight]), size=max(1, round(size)))


def text_width(text: str, size: float = LABEL, weight: str = "regular") -> float:
    # measured at 100x and scaled down: sub-pixel accurate and independent of rounding at small sizes
    return font(weight, size * 100).getlength(text) / 100


def wrap(text: str, width: float, size: float = LABEL, weight: str = "regular") -> list[str]:
    lines, current = [], ""
    for word in text.split():
        trial = f"{current} {word}".strip()
        if current and text_width(trial, size, weight) > width:
            lines.append(current)
            current = word
        else:
            current = trial
    return lines + ([current] if current else [])


def measure(instance: dict) -> None:
    """Give every node its wrapped label lines and box size, and every lane its title lines (in place).
    The lane title row is as tall as the longest title needs, so a client's title is never cut."""
    for lane in instance["lanes"]:
        lane["lines"] = wrap(lane["label"], LANE_MIN - 10, LANE_TITLE, "bold")
    instance["header"] = max(2, *(len(l["lines"]) for l in instance["lanes"])) * LANE_TITLE_LH + 8
    for n in instance["nodes"]:
        kind, step_h = n["kind"], STEP_LH if n.get("step") else 0
        label = n.get("label") or n["text"]
        if kind in ("start", "end"):
            lines = wrap(label, PILL_TEXT_W)
            w = max(max(text_width(l) for l in lines) + 30, 110)
            h = len(lines) * LABEL_LH + 16
        elif kind == "decision":
            lines = wrap(label, DECISION_TEXT_W)
            tw = max([text_width(l) for l in lines] + [text_width(n.get("step") or "", STEP, "bold")])
            th = step_h + len(lines) * LABEL_LH
            half = max(tw / 2 + th / 2 + 6, 50)    # a near-square diamond: the text block's corners
            w, h = 2 * half, 1.7 * half            # must sit inside it, and the lane stays narrow
        else:
            lines = wrap(label, SUB_TEXT_W if kind == "subprocess" else TASK_TEXT_W)
            w = TASK_W
            h = 2 * PAD + step_h + len(lines) * LABEL_LH
        n["lines"], n["w"], n["h"] = lines, round(w), round(h)


# --- layout checks -------------------------------------------------------------------------

def _dist_to_box(px, py, b) -> float:
    """Distance from a point to the border of a box (0 when on it)."""
    inside_x, inside_y = b["x"] <= px <= b["x"] + b["w"], b["y"] <= py <= b["y"] + b["h"]
    if inside_x and inside_y:
        return min(px - b["x"], b["x"] + b["w"] - px, py - b["y"], b["y"] + b["h"] - py)
    dx = max(b["x"] - px, 0, px - b["x"] - b["w"])
    dy = max(b["y"] - py, 0, py - b["y"] - b["h"])
    return math.hypot(dx, dy)


def check_layout(instance: dict, layout: dict | None, model_sha: str) -> list[dict]:
    """Blocking problems with a stored layout. [] means it can be drawn and signed."""
    if not layout:
        return [{"code": "D-01", "where": None, "message": "The diagram has not been laid out yet."}]
    issues = []

    def flag(message, where=None):
        issues.append({"code": "D-01", "where": where, "message": message})

    if layout.get("model_sha") != model_sha:
        flag("The diagram was laid out for a different version of the procedure. Lay it out again.")
        return issues
    try:
        width, height = float(layout["width"]), float(layout["height"])
        lanes = {l["id"]: l for l in layout["lanes"]}
        boxes, routes = layout["nodes"], layout["edges"]
    except (KeyError, TypeError, ValueError):
        flag("The stored layout is incomplete.")
        return issues
    for lane in instance["lanes"]:
        if lane["id"] not in lanes:
            flag(f"Lane '{lane['label']}' is missing from the layout.")
    for n in instance["nodes"]:
        b = boxes.get(n["id"])
        where = n.get("step") or n["id"]
        if not b:
            flag("This step is missing from the layout.", where)
            continue
        if abs(b["w"] - n["w"]) > 1 or abs(b["h"] - n["h"]) > 1:
            flag("This step's box size does not match its wording.", where)
        lane = lanes.get(n["lane"])
        if lane and not (lane["x"] - 0.5 <= b["x"] and b["x"] + b["w"] <= lane["x"] + lane["w"] + 0.5):
            flag("This step is drawn outside its role's lane.", where)
        if b["x"] < -0.5 or b["y"] < -0.5 or b["x"] + b["w"] > width + 0.5 or b["y"] + b["h"] > height + 0.5:
            flag("This step is drawn outside the diagram.", where)
    placed = [(n, boxes[n["id"]]) for n in instance["nodes"] if n["id"] in boxes]
    for i, (a, ba) in enumerate(placed):
        for b, bb in placed[i + 1:]:
            if (min(ba["x"] + ba["w"], bb["x"] + bb["w"]) - max(ba["x"], bb["x"]) > 1
                    and min(ba["y"] + ba["h"], bb["y"] + bb["h"]) - max(ba["y"], bb["y"]) > 1):
                flag(f"Steps {a.get('step') or a['id']} and {b.get('step') or b['id']} overlap.")
    for e in instance["edges"]:
        r = routes.get(e["id"])
        pts = (r or {}).get("points") or []
        if len(pts) < 2:
            flag(f"Connector {e['id']} has no route.")
            continue
        if any(not all(map(math.isfinite, p)) for p in pts):
            flag(f"Connector {e['id']} has an invalid point.")
            continue
        if e["from"] in boxes and _dist_to_box(*pts[0], boxes[e["from"]]) > 2:
            flag(f"Connector {e['id']} does not start at its step.")
        if e["to"] in boxes and _dist_to_box(*pts[-1], boxes[e["to"]]) > 2:
            flag(f"Connector {e['id']} does not end at its step.")
        if any(abs(p[0] - q[0]) > 0.5 and abs(p[1] - q[1]) > 0.5 for p, q in zip(pts, pts[1:])):
            flag(f"Connector {e['id']} is not drawn with straight horizontal and vertical lines.")
    return issues


# --- drawing: one shape list, two encoders ---------------------------------------------------

def _rounded(points: list, r: float = 6, steps: int = 4) -> list:
    """Replace each corner of an orthogonal polyline by a small arc (same geometry in SVG and PNG)."""
    if len(points) < 3:
        return [tuple(p) for p in points]
    out = [tuple(points[0])]
    for prev, cur, nxt in zip(points, points[1:], points[2:]):
        d1, d2 = math.dist(prev, cur), math.dist(cur, nxt)
        rr = min(r, d1 / 2, d2 / 2)
        if rr < 1:
            out.append(tuple(cur))
            continue
        a = (cur[0] + (prev[0] - cur[0]) * rr / d1, cur[1] + (prev[1] - cur[1]) * rr / d1)
        b = (cur[0] + (nxt[0] - cur[0]) * rr / d2, cur[1] + (nxt[1] - cur[1]) * rr / d2)
        for i in range(steps + 1):  # quadratic Bezier with the corner as control point
            t = i / steps
            out.append(((1 - t) ** 2 * a[0] + 2 * (1 - t) * t * cur[0] + t * t * b[0],
                        (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * cur[1] + t * t * b[1]))
    out.append(tuple(points[-1]))
    return out


def _text(x, y_top, lines, size, weight="regular", fill=INK, anchor="middle", lh=None) -> dict:
    ascent, _ = font(weight, size * 100).getmetrics()
    return {"t": "text", "x": x, "y": y_top + ascent / 100, "lh": lh or size * 1.25, "lines": lines,
            "size": size, "weight": weight, "fill": fill, "anchor": anchor}


def draw(instance: dict, layout: dict, title: str) -> dict:
    shapes: list[dict] = []
    width, height = layout["width"], layout["height"]
    head = layout.get("header", 30)
    shapes.append({"t": "rect", "x": 0, "y": 0, "w": width, "h": height, "fill": "#ffffff"})
    titles = {l["id"]: l["lines"] for l in instance["lanes"]}
    for i, lane in enumerate(layout["lanes"]):
        shapes.append({"t": "rect", "x": lane["x"], "y": lane["y"], "w": lane["w"], "h": lane["h"],
                       "fill": THEME["lane_fill"][i % 2], "stroke": THEME["lane_border"], "sw": 0.8})
        shapes.append({"t": "rect", "x": lane["x"], "y": lane["y"], "w": lane["w"], "h": head,
                       "fill": THEME["lane_head"], "stroke": THEME["lane_border"], "sw": 0.8})
        lines = titles.get(lane["id"], [lane["id"]])
        top = lane["y"] + (head - len(lines) * LANE_TITLE_LH) / 2
        shapes.append(_text(lane["x"] + lane["w"] / 2, top, lines, LANE_TITLE, "bold", lh=LANE_TITLE_LH))
    for phase in layout.get("phases", []):
        shapes.append({"t": "line", "points": [(phase["x"], phase["y"]), (phase["x"] + phase["w"], phase["y"])],
                       "stroke": THEME["phase_rule"], "sw": 0.8, "dash": (4, 3)})
        shapes.append(_text(phase["x"] + 5, phase["y"] + 3, [phase["label"]], 9.5, "bold", THEME["phase"], "start"))
    by_id = {n["id"]: n for n in instance["nodes"]}
    edge_labels: list[dict] = []   # drawn after every line, so no line runs over a label
    for e in instance["edges"]:
        route = layout["edges"].get(e["id"])
        if not route:
            continue
        pts = _rounded(route["points"])
        rework = e["kind"] == "rework"
        colour = THEME["rework"] if rework else THEME["edge"]
        shapes.append({"t": "line", "points": pts, "stroke": colour, "sw": 1.3, "dash": (7, 4) if rework else None})
        (x1, y1), (x2, y2) = pts[-2], pts[-1]
        angle = math.atan2(y2 - y1, x2 - x1)
        tip = [(x2, y2), (x2 - 8 * math.cos(angle) + 3.6 * math.sin(angle), y2 - 8 * math.sin(angle) - 3.6 * math.cos(angle)),
               (x2 - 8 * math.cos(angle) - 3.6 * math.sin(angle), y2 - 8 * math.sin(angle) + 3.6 * math.cos(angle))]
        shapes.append({"t": "poly", "points": tip, "fill": colour, "stroke": colour, "sw": 0.5})
        if e.get("label"):
            edge_labels += _edge_label(route["points"], e["label"], by_id[e["from"]]["kind"] == "decision")
    shapes += edge_labels
    for n in instance["nodes"]:
        b = layout["nodes"][n["id"]]
        x, y, w, h = b["x"], b["y"], b["w"], b["h"]
        cx = x + w / 2
        if n["kind"] in ("start", "end"):
            shapes.append({"t": "rect", "x": x, "y": y, "w": w, "h": h, "rx": h / 2, "fill": THEME["terminal"],
                           "stroke": THEME["terminal_line"], "sw": 2.4 if n["kind"] == "end" else 1.3})
            shapes.append(_text(cx, y + (h - len(n["lines"]) * LABEL_LH) / 2, n["lines"], LABEL, lh=LABEL_LH))
            continue
        if n["kind"] == "decision":
            shapes.append({"t": "poly", "points": [(cx, y), (x + w, y + h / 2), (cx, y + h), (x, y + h / 2)],
                           "fill": THEME["box"], "stroke": LINE, "sw": 1.3})
            block = (STEP_LH if n["step"] else 0) + len(n["lines"]) * LABEL_LH
            top = y + (h - block) / 2
        else:
            shapes.append({"t": "rect", "x": x, "y": y, "w": w, "h": h, "rx": 4, "fill": THEME["box"],
                           "stroke": LINE, "sw": 1.3})
            if n["kind"] == "subprocess":
                for bx in (x + 8, x + w - 8):
                    shapes.append({"t": "line", "points": [(bx, y), (bx, y + h)], "stroke": LINE, "sw": 1.1})
            top = y + PAD
        if n["step"]:
            shapes.append(_text(cx, top, [n["step"]], STEP, "bold", MUTED, lh=STEP_LH))
            top += STEP_LH
        shapes.append(_text(cx, top, n["lines"], LABEL, lh=LABEL_LH))
    return {"width": width, "height": height, "title": title, "shapes": shapes}


def _edge_label(points: list, label: str, from_decision: bool) -> list[dict]:
    """An outcome label sits where the connector leaves its decision, so 'Yes' and 'No' are read
    next to the diamond they belong to: above a side exit, beside a bottom exit. Other labels go
    beside the longest segment."""
    tw = text_width(label, EDGE_LABEL)
    (x1, y1), (x2, y2) = points[0], points[1]
    if from_decision and abs(y1 - y2) < 0.5:        # side exit: above the stub, against the vertex
        anchor = "end" if x2 < x1 else "start"
        x, y = (x1 - 3, y1 - 14) if anchor == "end" else (x1 + 3, y1 - 14)
    elif from_decision:                             # bottom exit: beside the line, just below the vertex
        anchor, x, y = "start", x1 + 4, y1 + 2
    else:
        (x1, y1), (x2, y2) = max(zip(points, points[1:]), key=lambda s: math.dist(*s))
        if abs(x1 - x2) < 0.5:
            anchor, x, y = "start", x1 + 4, (y1 + y2) / 2 - 6
        else:
            anchor, x, y = "middle", (x1 + x2) / 2, y1 - 14
    bx = x - tw - 2 if anchor == "end" else x - tw / 2 - 2 if anchor == "middle" else x - 2
    return [{"t": "rect", "x": bx, "y": y - 1, "w": tw + 4, "h": EDGE_LABEL + 4, "fill": "#ffffff", "opacity": 0.92},
            _text(x, y, [label], EDGE_LABEL, "regular", INK, anchor)]


def to_svg(drawing: dict) -> str:
    w, h = drawing["width"], drawing["height"]
    out = [(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.0f} {h:.0f}" width="{w:.0f}" height="{h:.0f}" '
            f'font-family="{escape(FONT_FAMILY)}" role="img" aria-label="{escape(drawing["title"])}">'),
           f"<title>{escape(drawing['title'])}</title>"]
    for s in drawing["shapes"]:
        if s["t"] == "rect":
            attrs = f'x="{s["x"]:.1f}" y="{s["y"]:.1f}" width="{s["w"]:.1f}" height="{s["h"]:.1f}"'
            if s.get("rx"):
                attrs += f' rx="{s["rx"]:.1f}"'
            out.append(f'<rect {attrs}{_paint(s)}/>')
        elif s["t"] == "poly":
            pts = " ".join(f"{x:.1f},{y:.1f}" for x, y in s["points"])
            out.append(f'<polygon points="{pts}"{_paint(s)}/>')
        elif s["t"] == "line":
            pts = " ".join(f"{x:.1f},{y:.1f}" for x, y in s["points"])
            dash = f' stroke-dasharray="{s["dash"][0]} {s["dash"][1]}"' if s.get("dash") else ""
            out.append(f'<polyline points="{pts}" fill="none" stroke="{s["stroke"]}" stroke-width="{s["sw"]}"{dash}/>')
        elif s["t"] == "text":
            anchor = s["anchor"] if s["anchor"] in ("middle", "end") else "start"
            weight = ' font-weight="700"' if s["weight"] == "bold" else ""
            for i, line in enumerate(s["lines"]):
                out.append(f'<text x="{s["x"]:.1f}" y="{s["y"] + i * s["lh"]:.1f}" font-size="{s["size"]}" '
                           f'text-anchor="{anchor}" fill="{s["fill"]}"{weight}>{escape(line)}</text>')
    out.append("</svg>")
    return "\n".join(out)


def _paint(s: dict) -> str:
    paint = f' fill="{s.get("fill", "none")}"'
    if s.get("opacity"):
        paint += f' fill-opacity="{s["opacity"]}"'
    if s.get("stroke"):
        paint += f' stroke="{s["stroke"]}" stroke-width="{s["sw"]}"'
    return paint


def to_png(drawing: dict, scale: float = 1.5, supersample: int = 2) -> bytes:
    """The whole drawing as one PNG (tests and previews). Drawn at a multiple of the final size and
    scaled down, so diagonal lines are smooth."""
    image = _raster(drawing, scale, 0, drawing["height"], supersample)
    buf = io.BytesIO()
    image.save(buf, format="PNG", optimize=True, dpi=(round(96 * scale),) * 2)
    return buf.getvalue()


def _paint_shapes(pen: ImageDraw.ImageDraw, shapes: list[dict], k: float, dy: float) -> None:
    for s in shapes:
        if s["t"] == "rect":
            box = [s["x"] * k, s["y"] * k - dy, (s["x"] + s["w"]) * k, (s["y"] + s["h"]) * k - dy]
            width = max(1, round(s.get("sw", 0) * k)) if s.get("stroke") else 0
            pen.rounded_rectangle(box, radius=(s.get("rx") or 0) * k, fill=s.get("fill"),
                                  outline=s.get("stroke"), width=width)
        elif s["t"] == "poly":
            pen.polygon([(x * k, y * k - dy) for x, y in s["points"]], fill=s.get("fill"), outline=s.get("stroke"),
                        width=max(1, round(s.get("sw", 1) * k)))
        elif s["t"] == "line":
            pts = [(x * k, y * k - dy) for x, y in s["points"]]
            width = max(1, round(s["sw"] * k))
            for chunk in (_dashes(pts, s["dash"][0] * k, s["dash"][1] * k) if s.get("dash") else [pts]):
                pen.line(chunk, fill=s["stroke"], width=width, joint="curve")
        elif s["t"] == "text":
            f = font(s["weight"], s["size"] * k)
            anchor = {"middle": "ms", "end": "rs"}.get(s["anchor"], "ls")
            for i, line in enumerate(s["lines"]):
                pen.text((s["x"] * k, (s["y"] + i * s["lh"]) * k - dy), line, font=f, fill=s["fill"], anchor=anchor)


def print_scale(drawing: dict, page_w_mm: float) -> float:
    """Millimetres per diagram pixel on paper: the preferred scale, or smaller if the diagram is wider
    than the page."""
    return min(PRINT_MM_PER_PX, page_w_mm / drawing["width"])


def label_pt(drawing: dict, page_w_mm: float) -> float:
    return round(LABEL * print_scale(drawing, page_w_mm) * PT_PER_MM, 1)


def print_pages(drawing: dict, layout: dict, instance: dict, *, page_w_mm: float, page_h_mm: float,
                next_page_h_mm: float | None = None, dpi: int = 200) -> list[tuple[bytes, float, float]]:
    """The flowchart cut into pages for Word: each page repeats the lane titles and continues where
    the last stopped. Cuts fall where no box is cut, at a phase boundary when one is close enough.
    Returns (png, width_mm, height_mm) per page."""
    m = print_scale(drawing, page_w_mm)
    head_h = layout["lanes"][0]["y"] + layout.get("header", 30)
    first_h = page_h_mm / m - head_h - 14                # room for the repeated header and a note
    body_h = (next_page_h_mm or page_h_mm) / m - head_h - 14   # later pages have no section heading
    boxes = [layout["nodes"][n["id"]] for n in instance["nodes"]]
    labels = [s for s in drawing["shapes"] if s["t"] == "rect" and s.get("opacity")]

    def safe(y):
        return all(not (b["y"] - 6 < y < b["y"] + b["h"] + 6) for b in boxes) and \
            all(not (r["y"] - 2 < y < r["y"] + r["h"] + 2) for r in labels)

    # as few pages as possible, cut evenly: aim each cut at an equal share of the height, at a phase
    # boundary when one lies near the aim, otherwise at the nearest line that cuts no box
    phase_cuts = [p["y"] for p in layout.get("phases", [])]
    cuts, y0 = [], head_h
    while drawing["height"] - y0 > (first_h if not cuts else body_h):
        room = first_h if not cuts else body_h
        remaining_pages = 1 + math.ceil(max(0, drawing["height"] - y0 - room) / body_h)
        limit = y0 + room
        lowest = max(y0 + 40, drawing["height"] - (remaining_pages - 1) * body_h)  # the rest must still fit
        aim = min(limit, max(lowest, y0 + (drawing["height"] - y0) / remaining_pages))
        slack = 0.12 * room
        near = [y for y in phase_cuts if max(lowest, aim - slack) <= y <= min(aim + slack, limit) and safe(y)]
        if near:
            y = min(near, key=lambda c: abs(c - aim))
        else:
            ok = [c for c in range(int(lowest), int(limit) + 1, 2) if safe(c)] or \
                [c for c in range(int(y0) + 40, int(limit) + 1, 2) if safe(c)]
            y = min(ok, key=lambda c: abs(c - aim)) if ok else limit
        cuts.append(y)
        y0 = y
    bands = list(zip([head_h, *cuts], [*cuts, drawing["height"]]))
    k = dpi / 25.4 * m                                   # output pixels per diagram pixel
    pages = []
    for i, (top, bottom) in enumerate(bands):
        header = _raster(drawing, k, 0, head_h)
        body = _raster(drawing, k, top, bottom)
        note_h = round(14 * k)
        page = Image.new("RGB", (header.width, header.height + body.height + note_h), "#ffffff")
        page.paste(header, (0, 0))
        page.paste(body, (0, header.height))
        pen = ImageDraw.Draw(page)
        f = font("regular", 8.5 * k)
        if i < len(bands) - 1:
            pen.text((page.width - 4 * k, page.height - 3 * k), "Continued on the next page", font=f,
                     fill=MUTED, anchor="rs")
        if i > 0:
            pen.text((page.width - 4 * k, header.height + 3 * k), "Continued from the previous page", font=f,
                     fill=MUTED, anchor="rt")
        buf = io.BytesIO()
        page.save(buf, format="PNG", optimize=True, dpi=(dpi, dpi))
        pages.append((buf.getvalue(), page.width / k * m, page.height / k * m))
    return pages


def _raster(drawing: dict, k: float, top: float, bottom: float, supersample: int = 2) -> Image.Image:
    """Draw the band [top, bottom) of the drawing at k output pixels per diagram pixel."""
    s = k * supersample
    image = Image.new("RGB", (round(drawing["width"] * s), round((bottom - top) * s)), "#ffffff")
    _paint_shapes(ImageDraw.Draw(image), drawing["shapes"], s, top * s)
    return image.resize((round(drawing["width"] * k), round((bottom - top) * k)), Image.LANCZOS)


def _dashes(points: list, on: float, off: float) -> list[list]:
    """Split a polyline into dash chunks (each chunk itself a polyline)."""
    chunks, current, drawing_on, left = [], [points[0]], True, on
    for a, b in zip(points, points[1:]):
        seg = math.dist(a, b)
        pos = 0.0
        while seg - pos > left:
            pos += left
            t = pos / seg
            p = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
            if drawing_on:
                current.append(p)
                chunks.append(current)
            current = [p]
            drawing_on = not drawing_on
            left = on if drawing_on else off
        left -= seg - pos
        if drawing_on:
            current.append(b)
        else:
            current = [b]
    if drawing_on and len(current) > 1:
        chunks.append(current)
    return chunks
