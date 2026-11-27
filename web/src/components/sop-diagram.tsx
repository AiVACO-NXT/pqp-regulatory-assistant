"use client";

import "@xyflow/react/dist/style.css";

import {
  BaseEdge, Controls, Handle, MarkerType, Position, ReactFlow,
  type Edge, type EdgeProps, type Node, type NodeProps,
} from "@xyflow/react";
import { memo, useMemo } from "react";

import type { SopProcedure } from "@/lib/sop";
import type { Layout, Point } from "@/lib/sop-layout";

// The interactive flowchart: React Flow draws the stored ELK layout (the same one the API draws the
// printed flowchart from), so the screen and the Word file show the same diagram. Steps can be
// selected (mouse or keyboard) to show their full instruction and to highlight them in the text;
// nothing here can move a step out of its lane or change the procedure.

const INK = "#1c252e";
const LINE = "#2f3b47";
const MUTED = "#55616d";
const REWORK = "#8a4b20";
const LANE_FILLS = ["#ffffff", "#f5f7f9"];

type StepData = { step: string | null; lines: string[]; kind: string; active: boolean; text: string };
type LaneData = { lines: string[]; fill: string; header: number };
type PhaseData = { label: string };
type RouteData = { points: Point[]; kind: string; label: string | null; fromDecision: boolean };

const hidden = { opacity: 0, width: 1, height: 1, minWidth: 0, minHeight: 0, border: 0 };

function Label({ step, lines }: { step: string | null; lines: string[] }) {
  return (
    <div className="flex flex-col items-center justify-center text-center leading-[13.5px]" style={{ color: INK, fontSize: 11 }}>
      {step && <span style={{ color: MUTED, fontSize: 9.5, fontWeight: 700, lineHeight: "12px" }}>{step}</span>}
      {lines.map((l, i) => <span key={i}>{l}</span>)}
    </div>
  );
}

const StepNode = memo(function StepNode({ data, width, height }: NodeProps<Node<StepData>>) {
  const w = width ?? 0;
  const h = height ?? 0;
  const ring = data.active ? "0 0 0 3px #794e78" : undefined;
  let shape: React.ReactNode;
  if (data.kind === "decision") {
    shape = (
      <svg width={w} height={h} className="absolute inset-0" aria-hidden>
        <polygon points={`${w / 2},1 ${w - 1},${h / 2} ${w / 2},${h - 1} 1,${h / 2}`} fill="#fff" stroke={data.active ? "#794e78" : LINE}
          strokeWidth={data.active ? 3 : 1.3} />
      </svg>
    );
  } else if (data.kind === "start" || data.kind === "end") {
    shape = <div className="absolute inset-0" style={{ borderRadius: h / 2, background: "#e7f2eb", border: `${data.kind === "end" ? 2.4 : 1.3}px solid #2e6b45`, boxShadow: ring }} />;
  } else {
    shape = (
      <div className="absolute inset-0" style={{ borderRadius: 4, background: "#fff", border: `1.3px solid ${LINE}`, boxShadow: ring }}>
        {data.kind === "subprocess" && (
          <>
            <span className="absolute inset-y-0 left-[7px] w-px" style={{ background: LINE }} />
            <span className="absolute inset-y-0 right-[7px] w-px" style={{ background: LINE }} />
          </>
        )}
      </div>
    );
  }
  return (
    <div className="relative flex h-full w-full items-center justify-center" title={data.text} style={{ cursor: "pointer" }}>
      <Handle type="target" position={Position.Top} style={hidden} isConnectable={false} />
      {shape}
      <div className="relative px-2"><Label step={data.step} lines={data.lines} /></div>
      <Handle type="source" position={Position.Bottom} style={hidden} isConnectable={false} />
    </div>
  );
});

const LaneNode = memo(function LaneNode({ data, width, height }: NodeProps<Node<LaneData>>) {
  return (
    <div style={{ width, height, background: data.fill, border: "0.8px solid #8a99a8" }}>
      <div className="flex flex-col items-center justify-center px-1 text-center"
        style={{ height: data.header, background: "#e6ecf1", borderBottom: "0.8px solid #8a99a8", color: INK, fontSize: 10, fontWeight: 700, lineHeight: "12px" }}>
        {data.lines.map((l, i) => <span key={i}>{l}</span>)}
      </div>
    </div>
  );
});

const PhaseNode = memo(function PhaseNode({ data, width }: NodeProps<Node<PhaseData>>) {
  return (
    <div style={{ width, borderTop: "0.8px dashed #c3ccd5" }}>
      <span style={{ fontSize: 9.5, fontWeight: 700, color: "#44515e", marginLeft: 5 }}>{data.label}</span>
    </div>
  );
});

function roundedPath(points: Point[], r = 6): string {
  if (points.length < 2) return "";
  let d = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i - 1];
    const [cx, cy] = points[i];
    const [nx, ny] = points[i + 1];
    const d1 = Math.hypot(cx - px, cy - py);
    const d2 = Math.hypot(nx - cx, ny - cy);
    const rr = Math.min(r, d1 / 2, d2 / 2);
    const ax = cx + ((px - cx) * rr) / d1;
    const ay = cy + ((py - cy) * rr) / d1;
    const bx = cx + ((nx - cx) * rr) / d2;
    const by = cy + ((ny - cy) * rr) / d2;
    d += ` L ${ax} ${ay} Q ${cx} ${cy} ${bx} ${by}`;
  }
  const last = points[points.length - 1];
  return `${d} L ${last[0]} ${last[1]}`;
}

const RouteEdge = memo(function RouteEdge({ id, data, markerEnd }: EdgeProps<Edge<RouteData>>) {
  if (!data) return null;
  const rework = data.kind === "rework";
  const colour = rework ? REWORK : "#3a4654";
  const [p0, p1] = data.points;
  let label: React.ReactNode = null;
  if (data.label && p1) {
    const side = Math.abs(p0[1] - p1[1]) < 0.5;
    const anchor = side ? (p1[0] < p0[0] ? "end" : "start") : "start";
    const x = side ? p0[0] + (anchor === "end" ? -3 : 3) : p0[0] + 4;
    const y = side ? p0[1] - 5 : p0[1] + 12;
    label = (
      <text x={x} y={y} textAnchor={anchor} fontSize={9.5} fill={INK} stroke="#fff" strokeWidth={3} paintOrder="stroke">
        {data.label}
      </text>
    );
  }
  return (
    <>
      <BaseEdge id={id} path={roundedPath(data.points)} markerEnd={markerEnd}
        style={{ stroke: colour, strokeWidth: 1.3, strokeDasharray: rework ? "7 4" : undefined }} />
      {label}
    </>
  );
});

const nodeTypes = { step: StepNode, lane: LaneNode, phase: PhaseNode };
const edgeTypes = { route: RouteEdge };

export function SopDiagram({ procedure, layout, active, onSelect, height = 640 }: {
  procedure: SopProcedure;
  layout: Layout;
  active?: string | null;
  onSelect?: (node: string) => void;
  height?: number;
}) {
  const nodes = useMemo<Node[]>(() => {
    const lanes: Node<LaneData>[] = layout.lanes.map((l, i) => ({
      id: `lane:${l.id}`, type: "lane", position: { x: l.x, y: l.y }, width: l.w, height: l.h,
      data: { lines: procedure.lanes.find((x) => x.id === l.id)?.lines ?? [l.id], fill: LANE_FILLS[i % 2], header: layout.header },
      selectable: false, draggable: false, focusable: false, zIndex: -2,
    }));
    const phases: Node<PhaseData>[] = layout.phases.map((p) => ({
      id: `phase:${p.id}`, type: "phase", position: { x: p.x, y: p.y }, width: p.w, height: 14,
      data: { label: p.label }, selectable: false, draggable: false, focusable: false, zIndex: -1,
    }));
    const lanesById = new Map(procedure.lanes.map((l) => [l.id, l.label]));
    const steps: Node<StepData>[] = procedure.nodes.map((n) => {
      const b = layout.nodes[n.id];
      return {
        id: n.id, type: "step", position: { x: b.x, y: b.y }, width: b.w, height: b.h, draggable: false,
        data: { step: n.step, lines: n.lines, kind: n.kind, active: active === n.id, text: n.text },
        ariaLabel: `${n.step ? `Step ${n.step}, ` : ""}${lanesById.get(n.lane)}: ${n.text}`,
      };
    });
    return [...lanes, ...phases, ...steps];
  }, [procedure, layout, active]);

  const edges = useMemo<Edge<RouteData>[]>(() => {
    const kinds = new Map(procedure.nodes.map((n) => [n.id, n.kind]));
    return procedure.edges.flatMap((e) => {
      const route = layout.edges[e.id];
      if (!route) return [];
      const rework = e.kind === "rework";
      return [{
        id: e.id, source: e.from, target: e.to, type: "route", selectable: false, focusable: false,
        markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: rework ? REWORK : "#3a4654" },
        data: { points: route.points, kind: e.kind, label: e.label, fromDecision: kinds.get(e.from) === "decision" },
      }];
    });
  }, [procedure, layout]);

  return (
    <div style={{ height }} className="overflow-hidden rounded-xl border border-line bg-white">
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
        fitView fitViewOptions={{ padding: 0.04 }} minZoom={0.2} maxZoom={2.5}
        nodesDraggable={false} nodesConnectable={false} elementsSelectable
        zoomOnScroll={false} panOnScroll
        onNodeClick={(_, node) => node.type === "step" && onSelect?.(node.id)}
        aria-label={`Swimlane flowchart: ${procedure.title}`}>
        <Controls showInteractive={false} position="top-right" />
      </ReactFlow>
    </div>
  );
}
