"use server";

// Engagement actions. The person is always the current persona; the API checks that they may run
// engagements, and records every action in the audit trail.

import { refresh } from "next/cache";

import { postJson, putJson, type EngagementStatus, type EngagementTask } from "@/lib/api";
import { getCurrentPersona } from "@/lib/persona";

type Done = { ok: true; error?: undefined } | { error: string };

function message(detail: unknown, fallback: string): string {
  const d = detail as { message?: string } | string | null;
  return typeof d === "string" ? d : d?.message ?? fallback;
}

// Start the engagement an approved statement of work commits PQP to.
export async function startEngagement(sowSeq: number, startDate: string | null): Promise<{ id: number; error?: undefined } | { error: string }> {
  const { current } = await getCurrentPersona();
  const res = await postJson<{ id: number }>("/engagements", { persona: current.id, sow_seq: sowSeq, start_date: startDate || null });
  if (!res.ok) return { error: message(res.detail, `The engagement was not started (${res.status}).`) };
  refresh();
  return { id: res.data.id };
}

// Name the PQP person who does a role, or clear it (userId null).
export async function assignRole(engagementId: number, roleCode: string, userId: string | null): Promise<Done> {
  const { current } = await getCurrentPersona();
  const res = await putJson(`/engagements/${engagementId}/team/${encodeURIComponent(roleCode)}`, { persona: current.id, user_id: userId });
  if (!res.ok) return { error: message(res.detail, `The team was not changed (${res.status}).`) };
  refresh();
  return { ok: true };
}

// Put an engagement on hold, resume it, complete it or reopen it.
export async function setEngagementStatus(engagementId: number, status: EngagementStatus, reason: string | null): Promise<Done> {
  const { current } = await getCurrentPersona();
  const res = await putJson(`/engagements/${engagementId}/status`, { persona: current.id, status, reason });
  if (!res.ok) return { error: message(res.detail, `The status was not changed (${res.status}).`) };
  refresh();
  return { ok: true };
}

// Move a task between not started, in progress and done.
export async function setTaskStatus(engagementId: number, taskId: number, status: EngagementTask["status"]): Promise<Done> {
  const { current } = await getCurrentPersona();
  const res = await putJson(`/engagements/${engagementId}/tasks/${taskId}/status`, { persona: current.id, status });
  if (!res.ok) return { error: message(res.detail, `The task was not changed (${res.status}).`) };
  refresh();
  return { ok: true };
}

// Book one person's hours on one task on one day.
export async function logTime(engagementId: number, entry: { taskId: number; userId: string; date: string; hours: number; note: string }): Promise<Done> {
  const { current } = await getCurrentPersona();
  const res = await postJson(`/engagements/${engagementId}/time`, {
    persona: current.id, task_id: entry.taskId, user_id: entry.userId, work_date: entry.date, hours: entry.hours, note: entry.note || null,
  });
  if (!res.ok) return { error: message(res.detail, `The time was not booked (${res.status}).`) };
  refresh();
  return { ok: true };
}

// Void a time entry booked by mistake; it stays on record, marked void, with the reason.
export async function voidTime(engagementId: number, entryId: number, reason: string): Promise<Done> {
  const { current } = await getCurrentPersona();
  const res = await putJson(`/engagements/${engagementId}/time/${entryId}/void`, { persona: current.id, reason });
  if (!res.ok) return { error: message(res.detail, `The entry was not voided (${res.status}).`) };
  refresh();
  return { ok: true };
}
