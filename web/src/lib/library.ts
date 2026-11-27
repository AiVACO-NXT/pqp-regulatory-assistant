// Types of the knowledge pack library (API: app/library.py; docs/knowledge-pack-library.md).

export type RegionState = "in_review" | "approved" | "changes_requested";

export type LibraryEntry = {
  id: string; kind: "sop" | "tpl"; code: string; title: string; doc_type: string; summary: string; area: string;
  label: string; version: number; since: string; regions: string[]; status: Record<string, RegionState>;
  last_decision: string | null; open_feedback: number; search: string;
};

export type PackItem = { kind: string; id: string; label: string; regions: string[] | null; section: string | null };

export type PackFeedback = {
  id: number; version: number; item_kind: string; item_id: string; item_label: string; author: string; author_name: string;
  created_at: string; body: string; proposed_text: string | null; status: "open" | "accepted" | "not_accepted" | "resolved";
  status_reason: string | null; status_by_name: string | null; status_at: string | null; resolved_in: number | null;
};

export type PackReference = {
  id: number; filename: string; content_type: string; size_bytes: number; sha256: string; note: string | null;
  uploaded_by_name: string; uploaded_at: string; deleted_by_name: string | null; deleted_at: string | null; delete_reason: string | null;
};

export type PackDecision = {
  id: number; region: string; decision: "approved" | "changes_requested"; signer_name: string; meaning: string; reason: string | null;
  carried_from: number | null; signed_at: string; audit_seq: number;
};

export type PackQuestion = {
  id: string; text: string; help: string | null; type: string; options: Record<string, string> | null; required: boolean;
  policy?: boolean; layer?: string; group?: string | null; label?: string; source?: string; rule?: string | null;
  when: string | null; regions: string[] | null;
  default: { value: unknown; class: string; note?: string; mode: string } | null;
};

export type LibraryPack = Omit<LibraryEntry, "search" | "since" | "last_decision" | "open_feedback"> & {
  sha256: string; region_names: Record<string, string>; can_act: boolean;
  decisions: Record<string, { decision: string; signer_name: string; carried_from: number | null; signed_at: string }>;
  versions: { version_no: number; label: string; regions: string[]; summary: string; created_at: string; sha256: string; decisions: PackDecision[] }[];
  items: PackItem[];
  feedback: PackFeedback[];
  references: PackReference[];
  template: {
    sections?: { id: string; title: string; parent?: string; generate?: string; when: string | null; regions: string[] | null;
      blocks: { id: string; text: string; when: string | null; regions: string[] | null; basis: string[] }[] }[];
    steps?: { id: string; kind: string; lane: string; phase: string; label: string | null; text: string; when: string | null; regions: string[] | null }[];
    phases?: { id: string; title: string }[];
    roles?: { id: string; name: string }[];
    body?: { id: string; kind: string; text: string }[];
  };
  questions: PackQuestion[];
  requirements: { id: string; source: string; source_title: string; locator: string; quote: string; class: string; regions: string[] | null; applies_when: string | null }[];
};

export const STATE_TEXT: Record<RegionState, string> = {
  in_review: "In SME review",
  approved: "Approved",
  changes_requested: "Changes requested",
};
export const STATE_TONE: Record<RegionState, "wait" | "ok" | "fail"> = { in_review: "wait", approved: "ok", changes_requested: "fail" };
export const REGION_SHORT: Record<string, string> = { GB: "GB", EU: "EU", US: "US", ALL: "All regions" };
