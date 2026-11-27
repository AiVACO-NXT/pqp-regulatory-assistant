// Types for SOP drafting (the API's app/sop engine), shared by server and client components.

import type { Layout, ProcEdge, ProcNode } from "@/lib/sop-layout";

export type SopSegment = { text: string; field?: string; filled?: boolean; strong?: boolean; kind?: string };
export type SopStep = { node: string; step: string; kind: string; role: string; segments: SopSegment[]; then: string[] };

export type SopBlock =
  | { kind: "notice"; text: string }
  | { kind: "title"; text: string; sub: string }
  | { kind: "control"; rows: { label: string; text: string }[] }
  | { kind: "h2"; text: string; section?: string }
  | { kind: "h3"; text: string }
  | { kind: "p"; segments: SopSegment[] }
  | { kind: "bullets"; items: SopSegment[][]; field?: string }
  | { kind: "roles"; items: { title: string; role: string; duties: SopSegment[]; steps: string[] }[] }
  | { kind: "terms"; items: { term: string; definition: string; source: string }[] }
  | { kind: "table"; caption: string | null; header: string[]; rows: string[][]; field?: string; id?: string }
  | { kind: "steps"; items: SopStep[] }
  | {
      kind: "diagram";
      status: "ready" | "pending" | "invalid";
      caption: string;
      svg?: string;
      width?: number;
      height?: number;
      print_pt?: number;
      issues?: string[];
    };

export type SopColumn = { key: string; label: string; type: "text" | "number" | "choice"; options?: Record<string, string> };
export type SopRow = Record<string, string | number | null>;
export type SopValue = string | number | boolean | string[] | SopRow[] | Record<string, string> | null;

export type SopQuestion = {
  id: string;
  layer: string;
  group: string;
  text: string;
  help: string | null;
  type: "choice" | "multi" | "bool" | "text" | "number" | "table" | "roles" | "sop_refs";
  options: Record<string, string> | null;
  columns: SopColumn[] | null;
  policy: boolean;
  required: boolean;
  visible: boolean;
  value: SopValue;
  source: "answer" | "register" | "rule" | "default" | null;
  by: "client" | "consultant" | null;
  note?: string | null;
  default?: { value: SopValue; class: string; note?: string; mode: "offer" | "apply" };
  issue?: string;
  warning?: string;
  roles?: { role: string; name: string; title: string | null }[];
  sop_types?: Record<string, string>;
};

export type SopIssue = { code: string; where: string | null; label: string; message: string };
export type SopCoverage = {
  id: string; source: string; source_title: string; locator: string; quote: string; class: string;
  applies: boolean; met_by: string[]; checked_in_corpus: boolean;
};

export type SopNode = ProcNode & { text: string; label: string; lines: string[] };
export type SopProcedure = {
  model_sha: string;
  title: string;
  header: number;
  lanes: { id: string; role: string; label: string; lines: string[] }[];
  phases: { id: string; title: string; number: string }[];
  nodes: SopNode[];
  edges: ProcEdge[];
};

export type SopPack = {
  id: string; title: string; version: string; status: string; archetype: string; summary: string; notice: string; sha256: string;
};

export type SopEvaluation = {
  pack: SopPack & { files: Record<string, string>; engine: string };
  client: string;
  client_name: string;
  questions: SopQuestion[];
  rules: { flags: Record<string, unknown>; cite: string[]; fired: { table: string; row: number; basis: string | null }[] };
  procedure: SopProcedure;
  preview: SopBlock[];
  coverage: SopCoverage[];
  issues: SopIssue[];
  warnings: SopIssue[];
  layout_ok: boolean;
  ready: boolean;
};

export type SopAnswer = { value: SopValue; by: "client" | "consultant"; note?: string | null };
export type SopAnswers = Record<string, SopAnswer>;

export type SopTypes = { types: SopPack[]; clients: { id: string; name: string; short_name: string }[] };

export type { Layout };

export const SOURCE_TEXT: Record<NonNullable<SopQuestion["source"]>, string> = {
  answer: "Answered",
  register: "Client profile",
  rule: "Derived by a rule",
  default: "Pack default",
};

export const CLASS_TEXT: Record<string, string> = {
  U: "required in every regime covered",
  R: "regulatory, regime-specific",
  P: "industry practice, not SME-validated",
  C: "the client's decision",
  A: "an assumption",
};
