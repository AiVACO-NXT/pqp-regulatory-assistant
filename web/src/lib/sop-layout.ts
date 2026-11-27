// Swimlane layout for SOP procedure diagrams: ELK orders the steps, lanes and connectors are ours.
//
// ELK Layered has no swimlanes (its maintainers confirm it: kieler/elkjs#327), so the layout runs in
// three stages (docs/sop-drafting-engine.md section 18.3):
//   A  ELK Layered on the flat graph, top to bottom, partitioned by phase and keeping model order:
//      gives each step its layer (row) and its order within the row, with crossings minimised.
//   B  role lanes become columns: each step goes into its own lane at its ELK row, keeping ELK's order
//      when a lane has several steps in one row. Phases become horizontal bands.
//   C  connectors are routed orthogonally: vertical runs only in lane gutters (never through a box),
//      horizontal runs only in the channels between rows, each on its own track.
// Same input, same output: ELK is deterministic and so is everything after it. The API checks the
// result (every box inside its lane, no overlaps, every connector attached) before drawing it.
//
// Runs on the server (Next.js) and from the command line (scripts/sop-layout.mjs) with plain Node.

import ELK from "elkjs/lib/elk.bundled.js";

export type ProcNode = { id: string; kind: string; lane: string; phase: string; step: string | null; label?: string; w: number; h: number };
export type ProcEdge = { id: string; from: string; to: string; kind: string; label: string | null };
export type ProcModel = {
  model_sha: string;
  header?: number;        // lane title row height, from the API (titles wrapped with the print font)
  lanes: { id: string; label: string }[];
  phases: { id: string; title: string; number: string }[];
  nodes: ProcNode[];
  edges: ProcEdge[];
};
export type Box = { x: number; y: number; w: number; h: number };
export type Point = [number, number];
export type Layout = {
  schema: "gxp.layout/v1";
  model_sha: string;
  engine: { name: "elkjs"; version: string; method: string };
  width: number;
  height: number;
  header: number;
  lanes: (Box & { id: string })[];
  phases: (Box & { id: string; label: string })[];
  nodes: Record<string, Box>;
  edges: Record<string, { points: Point[] }>;
  metrics: { crossings: number; bends: number };
};

export const ELK_VERSION = "0.11.1";
const METHOD = "elk-layered+lanes/1";
const HEADER = 30;       // lane title row (two lines of 10 px bold)
const PHASE_HEAD = 18;   // phase title above the first row of a phase
const MARGIN = 10;
const GUTTER = 12;       // free space each side of a step inside its lane: vertical routes run here
const LANE_MIN = 130;    // must equal LANE_MIN in api/app/sop/diagram.py (lane titles are wrapped to it)
const CHANNEL_MIN = 26;  // space between rows; grows with the number of horizontal tracks
const TRACK = 7;
const STUB = 10;         // a side exit leaves the box horizontally this far before turning

type Placed = ProcNode & { layer: number; col: number; x: number; y: number };
type Hop = { channel: number; x1: number; x2: number; track?: number };
type Run = { corridor: number; y1: number; y2: number; offset?: number };
type Plan = { edge: ProcEdge; build: (ys: Ys) => Point[] };
type Ys = { channelY: (k: number, track: number) => number; corridorX: (c: number, offset: number) => number };

const round = (v: number) => Math.round(v * 2) / 2;

export async function layoutProcedure(model: ProcModel): Promise<Layout> {
  const phaseIndex = new Map(model.phases.map((p, i) => [p.id, i]));
  const laneIndex = new Map(model.lanes.map((l, i) => [l.id, i]));
  const forward = model.edges.filter((e) => e.kind !== "rework");

  // --- stage A: ELK orders the steps ---------------------------------------------------------
  const elk = new ELK();
  const result = await elk.layout({
    id: "procedure",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "DOWN",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.partitioning.activate": "true",
      "elk.separateConnectedComponents": "false",
      "elk.spacing.nodeNode": "30",
      "elk.layered.spacing.nodeNodeBetweenLayers": "30",
    },
    children: model.nodes.map((n) => ({
      id: n.id, width: n.w, height: n.h,
      layoutOptions: { "elk.partitioning.partition": String(phaseIndex.get(n.phase) ?? 0) },
    })),
    edges: forward.map((e) => ({ id: e.id, sources: [e.from], targets: [e.to] })),
  });
  const elkPos = new Map((result.children ?? []).map((c) => [c.id, { x: c.x ?? 0, y: c.y ?? 0, h: c.height ?? 0 }]));

  // rows: ELK's layers are horizontal bands that never overlap; group the steps by band
  const byY = [...model.nodes].sort((a, b) => elkPos.get(a.id)!.y - elkPos.get(b.id)!.y || a.id.localeCompare(b.id));
  const layerOf = new Map<string, number>();
  let layer = -1;
  let bandEnd = -Infinity;
  for (const n of byY) {
    const p = elkPos.get(n.id)!;
    if (p.y >= bandEnd - 0.5) {
      layer += 1;
      bandEnd = p.y + p.h;
    } else {
      bandEnd = Math.max(bandEnd, p.y + p.h);
    }
    layerOf.set(n.id, layer);
  }
  const layers = layer + 1;

  // --- stage B: lanes as columns ---------------------------------------------------------------
  const groups = new Map<string, ProcNode[]>(); // `${lane}:${layer}` -> steps, in ELK's order
  for (const n of model.nodes) {
    const key = `${n.lane}:${layerOf.get(n.id)}`;
    groups.set(key, [...(groups.get(key) ?? []), n]);
  }
  for (const list of groups.values()) list.sort((a, b) => elkPos.get(a.id)!.x - elkPos.get(b.id)!.x);
  const laneWidth = model.lanes.map((lane) => {
    const mine = model.nodes.filter((n) => n.lane === lane.id);
    const slot = Math.max(...mine.map((n) => n.w)) + 2 * GUTTER;
    const slots = Math.max(1, ...[...groups.entries()].filter(([k]) => k.startsWith(`${lane.id}:`)).map(([, v]) => v.length));
    return Math.max(LANE_MIN, slot * slots);
  });
  const laneX: number[] = [];
  let x = MARGIN;
  for (const w of laneWidth) { laneX.push(x); x += w; }
  const width = x + MARGIN;
  const layerH = Array.from({ length: layers }, (_, k) => Math.max(...model.nodes.filter((n) => layerOf.get(n.id) === k).map((n) => n.h)));
  const phaseFirst = new Map<string, number>(); // partitioning keeps each phase's rows together
  for (const n of model.nodes) {
    const k = layerOf.get(n.id)!;
    phaseFirst.set(n.phase, Math.min(phaseFirst.get(n.phase) ?? k, k));
  }
  const phaseStarts = new Map([...phaseFirst].map(([phase, k]) => [k, phase]));

  // x is known now; y waits for the channel heights, which depend on routing
  const centreX = new Map<string, number>();
  for (const [key, list] of groups) {
    const lane = laneIndex.get(key.split(":")[0])!;
    const slot = Math.max(...model.nodes.filter((n) => n.lane === model.lanes[lane].id).map((n) => n.w)) + 2 * GUTTER;
    const start = laneX[lane] + (laneWidth[lane] - slot * list.length) / 2;
    list.forEach((n, i) => centreX.set(n.id, start + slot * i + slot / 2));
  }
  const placed = new Map<string, Placed>(model.nodes.map((n) => [n.id, {
    ...n, layer: layerOf.get(n.id)!, col: laneIndex.get(n.lane)!, x: centreX.get(n.id)! - n.w / 2, y: 0,
  }]));
  const corridors = model.lanes.flatMap((_, i) => [laneX[i] + GUTTER / 2, laneX[i] + laneWidth[i] - GUTTER / 2]);

  // --- stage C: plan every connector on the grid -------------------------------------------------
  const hops: Hop[] = [];
  const runs: Run[] = [];
  const plans: Plan[] = [];
  const nearestCorridor = (...xs: number[]) =>
    corridors.reduce((best, c, i) => (xs.reduce((s, v) => s + Math.abs(c - v), 0) < xs.reduce((s, v) => s + Math.abs(corridors[best] - v), 0) ? i : best), 0);
  const columnFree = (cx: number, fromLayer: number, toLayer: number) =>
    [...placed.values()].every((n) => n.layer <= fromLayer || n.layer >= toLayer || cx < n.x - 3 || cx > n.x + n.w + 3);
  const groupOf = (n: Placed) => groups.get(`${n.lane}:${n.layer}`)!;

  // decisions: the outcome going straight down leaves from the bottom, the others from the sides
  const exits = new Map<string, "bottom" | "left" | "right">();
  for (const n of placed.values()) {
    const outs = forward.filter((e) => e.from === n.id);
    if (n.kind !== "decision" || outs.length < 2) continue;
    const cx = centreX.get(n.id)!;
    const sorted = [...outs].sort((a, b) => Math.abs(centreX.get(a.to)! - cx) - Math.abs(centreX.get(b.to)! - cx));
    exits.set(sorted[0].id, "bottom");
    for (const e of sorted.slice(1)) exits.set(e.id, centreX.get(e.to)! < cx ? "left" : "right");
  }
  for (const e of model.edges) {
    const u = placed.get(e.from)!;
    const v = placed.get(e.to)!;
    const cu = centreX.get(u.id)!;
    const cv = centreX.get(v.id)!;
    if (e.kind !== "rework" && v.layer > u.layer) {
      const exit = exits.get(e.id) ?? "bottom";
      const straight = exit === "bottom" && Math.abs(cu - cv) < 0.5 && columnFree(cu, u.layer, v.layer);
      if (straight) {
        plans.push({ edge: e, build: () => [[cu, bottom(u)], [cv, top(v)]] });
        continue;
      }
      const sideX = exit === "left" ? u.x - STUB : exit === "right" ? u.x + u.w + STUB : cu;
      const first: Hop = { channel: u.layer, x1: sideX, x2: cv };
      if (v.layer === u.layer + 1) {
        hops.push(first);
        plans.push({ edge: e, build: (ys) => [...leave(u, exit, sideX), [sideX, ys.channelY(u.layer, first.track!)],
          [cv, ys.channelY(u.layer, first.track!)], [cv, top(v)]] });
      } else {
        const c = nearestCorridor(cu, cv);
        const hop1: Hop = { channel: u.layer, x1: sideX, x2: corridors[c] };
        const hop2: Hop = { channel: v.layer - 1, x1: corridors[c], x2: cv };
        const run: Run = { corridor: c, y1: u.layer, y2: v.layer - 1 };
        hops.push(hop1, hop2);
        runs.push(run);
        plans.push({ edge: e, build: (ys) => {
          const cx = ys.corridorX(c, run.offset!);
          const y1 = ys.channelY(u.layer, hop1.track!);
          const y2 = ys.channelY(v.layer - 1, hop2.track!);
          return [...leave(u, exit, sideX), [sideX, y1], [cx, y1], [cx, y2], [cv, y2], [cv, top(v)]];
        } });
      }
    } else {
      // a loop back (or a sideways step in the same row): leave and enter through the lane gutters
      const sideU = sideTowards(u, groupOf(u), cv);
      const sideV = sideTowards(v, groupOf(v), cu);
      const cU = sideU === "left" ? 2 * u.col : 2 * u.col + 1;
      const cV = sideV === "left" ? 2 * v.col : 2 * v.col + 1;
      const k = Math.min(u.layer, v.layer);
      const runU: Run = { corridor: cU, y1: k, y2: u.layer };
      const runV: Run = { corridor: cV, y1: k, y2: v.layer };
      const hop: Hop = { channel: k, x1: corridors[cU], x2: corridors[cV] };
      runs.push(runU, runV);
      hops.push(hop);
      plans.push({ edge: e, build: (ys) => {
        const xu = ys.corridorX(cU, runU.offset!);
        const xv = ys.corridorX(cV, runV.offset!);
        const y = ys.channelY(k, hop.track!);
        const yu = u.y + u.h / 2;
        const yv = v.y + v.h / 2;
        const out: Point[] = [[sideU === "left" ? u.x : u.x + u.w, yu], [xu, yu], [xu, y], [xv, y], [xv, yv],
          [sideV === "left" ? v.x : v.x + v.w, yv]];
        return dedupe(out);
      } });
    }
  }

  // tracks: horizontal runs in one channel must not overlap; vertical runs in one corridor likewise
  const tracks = new Map<number, number>();
  for (const k of [...new Set(hops.map((h) => h.channel))]) {
    const mine = hops.filter((h) => h.channel === k).sort((a, b) => Math.abs(b.x2 - b.x1) - Math.abs(a.x2 - a.x1));
    const used: [number, number][][] = [];
    for (const h of mine) {
      const lo = Math.min(h.x1, h.x2) - 4;
      const hi = Math.max(h.x1, h.x2) + 4;
      let t = used.findIndex((spans) => spans.every(([a, b]) => hi < a || lo > b));
      if (t < 0) { t = used.length; used.push([]); }
      used[t].push([lo, hi]);
      h.track = t;
    }
    tracks.set(k, used.length);
  }
  for (const c of [...new Set(runs.map((r) => r.corridor))]) {
    const mine = runs.filter((r) => r.corridor === c);
    const used: [number, number][][] = [];
    for (const r of mine) {
      const lo = Math.min(r.y1, r.y2);
      const hi = Math.max(r.y1, r.y2);
      let t = used.findIndex((spans) => spans.every(([a, b]) => hi < a || lo > b));
      if (t < 0) { t = used.length; used.push([]); }
      used[t].push([lo, hi]);
      r.offset = t;
    }
  }

  // now the rows' y: lane titles, phase titles, rows, and channels sized by their tracks
  const rowTop: number[] = [];
  const channelTop: number[] = [];
  const phaseTop = new Map<string, number>();
  const header = model.header ?? HEADER;
  let y = MARGIN + header + 6;
  for (let k = 0; k < layers; k++) {
    const phase = phaseStarts.get(k);
    if (phase !== undefined) { phaseTop.set(phase, y); y += PHASE_HEAD; }
    rowTop[k] = y;
    y += layerH[k];
    channelTop[k] = y;
    y += Math.max(CHANNEL_MIN, ((tracks.get(k) ?? 0) + 1) * TRACK + 8);
  }
  const height = y + MARGIN;
  for (const n of placed.values()) n.y = rowTop[n.layer] + (layerH[n.layer] - n.h) / 2;
  const ys: Ys = {
    channelY: (k, track) => channelTop[k] + 9 + track * TRACK,
    // corridors on a lane's left edge step inwards, on its right edge outwards... both stay in the gutter
    corridorX: (c, offset) => corridors[c] + (c % 2 === 0 ? 1 : -1) * Math.min(offset * 5, GUTTER / 2 - 2),
  };

  const edges: Record<string, { points: Point[] }> = {};
  for (const plan of plans) edges[plan.edge.id] = { points: dedupe(plan.build(ys)).map(([px, py]) => [round(px), round(py)] as Point) };
  const nodes: Record<string, Box> = {};
  for (const n of placed.values()) nodes[n.id] = { x: round(n.x), y: round(n.y), w: n.w, h: n.h };
  const phaseIds = model.phases.filter((p) => phaseTop.has(p.id));
  const phases = phaseIds.map((p, i) => {
    const top = phaseTop.get(p.id)!;
    const next = i + 1 < phaseIds.length ? phaseTop.get(phaseIds[i + 1].id)! : height - MARGIN;
    return { id: p.id, label: `${p.number} ${p.title}`, x: MARGIN, y: round(top - 6), w: width - 2 * MARGIN, h: round(next - top) };
  });
  return {
    schema: "gxp.layout/v1",
    model_sha: model.model_sha,
    engine: { name: "elkjs", version: ELK_VERSION, method: METHOD },
    width: round(width),
    height: round(height),
    header,
    lanes: model.lanes.map((l, i) => ({ id: l.id, x: laneX[i], y: MARGIN, w: laneWidth[i], h: round(height - 2 * MARGIN) })),
    phases,
    nodes,
    edges,
    metrics: measure(Object.values(edges).map((e) => e.points)),
  };

  function top(n: Placed) { return n.y; }
  function bottom(n: Placed) { return n.y + n.h; }
  function leave(n: Placed, exit: string, sideX: number): Point[] {
    if (exit === "bottom") return [[centreX.get(n.id)!, bottom(n)]];
    const edgeX = exit === "left" ? n.x : n.x + n.w;
    return [[edgeX, n.y + n.h / 2], [sideX, n.y + n.h / 2]];
  }
}

function sideTowards(n: Placed, group: ProcNode[], targetX: number): "left" | "right" {
  // a step can only leave sideways towards a gutter if no other step of its lane sits in between
  const i = group.findIndex((g) => g.id === n.id);
  if (i === 0 && group.length > 1) return "left";
  if (i === group.length - 1 && group.length > 1) return "right";
  return targetX < n.x ? "left" : "right";
}

function dedupe(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last[0] - p[0]) < 0.25 && Math.abs(last[1] - p[1]) < 0.25) continue;
    // drop a middle point that sits on a straight line
    if (out.length >= 2) {
      const a = out[out.length - 2];
      if ((Math.abs(a[0] - last[0]) < 0.25 && Math.abs(last[0] - p[0]) < 0.25) || (Math.abs(a[1] - last[1]) < 0.25 && Math.abs(last[1] - p[1]) < 0.25)) {
        out[out.length - 1] = p;
        continue;
      }
    }
    out.push(p);
  }
  return out;
}

function measure(routes: Point[][]): { crossings: number; bends: number } {
  const segs = routes.map((r) => r.slice(1).map((p, i) => [r[i], p] as [Point, Point]));
  let crossings = 0;
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      for (const [a, b] of segs[i]) {
        for (const [c, d] of segs[j]) {
          const h1 = Math.abs(a[1] - b[1]) < 0.25;
          const h2 = Math.abs(c[1] - d[1]) < 0.25;
          if (h1 === h2) continue;
          const [hs, he, vs, ve] = h1 ? [a, b, c, d] : [c, d, a, b];
          const x = vs[0];
          const y = hs[1];
          if (x > Math.min(hs[0], he[0]) + 0.5 && x < Math.max(hs[0], he[0]) - 0.5 && y > Math.min(vs[1], ve[1]) + 0.5 && y < Math.max(vs[1], ve[1]) - 0.5) crossings++;
        }
      }
    }
  }
  return { crossings, bends: routes.reduce((s, r) => s + Math.max(0, r.length - 2), 0) };
}
