"use server";

// SOP drafting actions. The person is always the current persona; the API checks again that they
// may draft for the client. The flowchart layout is computed here, on the server, with ELK
// (lib/sop-layout.ts) between two evaluations: the first gives the procedure model with its box sizes,
// the second checks the layout and returns the preview with the flowchart drawn from it. The layout
// of a generated draft is always recomputed here, never taken from the browser.

import { refresh } from "next/cache";

import { postJson } from "@/lib/api";
import { getCurrentPersona } from "@/lib/persona";
import type { SopAnswers, SopEvaluation } from "@/lib/sop";
import { layoutProcedure, type Layout } from "@/lib/sop-layout";

export type SopOutcome = { evaluation: SopEvaluation; layout: Layout | null; error?: undefined } | { error: string };

function message(detail: unknown, fallback: string): string {
  if (typeof detail === "string") return detail;
  const d = detail as { message?: string; issues?: { label: string; issue: string }[] } | null;
  const first = d?.issues?.[0];
  return d?.message ? (first ? `${d.message} ${first.label}: ${first.issue}` : d.message) : fallback;
}

// The procedure's branches must be complete before it can be laid out.
function layable(evaluation: SopEvaluation): boolean {
  return !evaluation.issues.some((i) => i.code.startsWith("M-"));
}

export async function evaluateSop(type: string, client: string, answers: SopAnswers, revises?: number): Promise<SopOutcome> {
  const { current } = await getCurrentPersona();
  const body = { persona: current.id, type, client, answers, revises };
  const first = await postJson<SopEvaluation>("/sop/evaluate", body);
  if (!first.ok) return { error: message(first.detail, `The draft could not be checked (${first.status}).`) };
  if (!layable(first.data)) return { evaluation: first.data, layout: null };
  const layout = await layoutProcedure(first.data.procedure);
  const second = await postJson<SopEvaluation>("/sop/evaluate", { ...body, layout });
  if (!second.ok) return { error: message(second.detail, `The draft could not be checked (${second.status}).`) };
  return { evaluation: second.data, layout };
}

export type CreateSopOutcome = { seq: number; error?: undefined } | { error: string };

export async function createSopDraft(type: string, client: string, answers: SopAnswers, revises?: number): Promise<CreateSopOutcome> {
  const checked = await evaluateSop(type, client, answers, revises);
  if (checked.error !== undefined) return { error: checked.error };
  if (!checked.layout) return { error: "The procedure is incomplete, so the flowchart cannot be drawn yet." };
  const { current } = await getCurrentPersona();
  const res = await postJson<{ seq: number }>("/sop/drafts", {
    persona: current.id, type, client, answers, layout: checked.layout, revises,
  });
  if (!res.ok) return { error: message(res.detail, `The draft was not generated (${res.status}).`) };
  refresh();
  return { seq: res.data.seq };
}
