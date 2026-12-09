"use server";

// Engagement actions. The person is always the current persona; the API checks that they may run
// engagements, and records every action in the audit trail.

import { refresh } from "next/cache";

import { postJson, putJson, type EngagementStatus, type EngagementTask, type ReportOverall, type TaskStatus } from "@/lib/api";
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
export async function logTime(engagementId: number, entry: { taskId: number; subtaskId?: number | null; userId: string; date: string; hours: number; note: string }): Promise<Done> {
  const { current } = await getCurrentPersona();
  const res = await postJson(`/engagements/${engagementId}/time`, {
    persona: current.id, task_id: entry.taskId, subtask_id: entry.subtaskId ?? null, user_id: entry.userId, work_date: entry.date,
    hours: entry.hours, note: entry.note || null,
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

// Add work under one task, optionally for someone and by a date.
export async function addSubtask(engagementId: number, taskId: number, sub: { title: string; assignee: string | null; dueDate: string | null }): Promise<Done> {
  const { current } = await getCurrentPersona();
  const res = await postJson(`/engagements/${engagementId}/tasks/${taskId}/subtasks`, {
    persona: current.id, title: sub.title, assignee: sub.assignee || null, due_date: sub.dueDate || null,
  });
  if (!res.ok) return { error: message(res.detail, `The subtask was not added (${res.status}).`) };
  refresh();
  return { ok: true };
}

// Change a subtask's title, person, due date or status: only the fields given.
export async function changeSubtask(engagementId: number, subtaskId: number,
  changes: Partial<{ title: string; assignee: string | null; due_date: string | null; status: TaskStatus }>): Promise<Done> {
  const { current } = await getCurrentPersona();
  const res = await putJson(`/engagements/${engagementId}/subtasks/${subtaskId}`, { persona: current.id, ...changes }, "PATCH");
  if (!res.ok) return { error: message(res.detail, `The subtask was not changed (${res.status}).`) };
  refresh();
  return { ok: true };
}

// Remove a subtask added by mistake (only while no time is booked to it).
export async function removeSubtask(engagementId: number, subtaskId: number): Promise<Done> {
  const { current } = await getCurrentPersona();
  const res = await postJson(`/engagements/${engagementId}/subtasks/${subtaskId}/remove`, { persona: current.id });
  if (!res.ok) return { error: message(res.detail, `The subtask was not removed (${res.status}).`) };
  refresh();
  return { ok: true };
}

// The team's note on a task or subtask; never shown to the client.
export async function addNote(engagementId: number, taskId: number, body: string, subtaskId: number | null = null): Promise<Done> {
  const { current } = await getCurrentPersona();
  const res = await postJson(`/engagements/${engagementId}/notes`, { persona: current.id, task_id: taskId, subtask_id: subtaskId, body });
  if (!res.ok) return { error: message(res.detail, `The note was not saved (${res.status}).`) };
  refresh();
  return { ok: true };
}

// Publish an update to the client: it shows on the client's view at once.
export async function publishUpdate(engagementId: number, body: string): Promise<Done> {
  const { current } = await getCurrentPersona();
  const res = await postJson(`/engagements/${engagementId}/updates`, { persona: current.id, body });
  if (!res.ok) return { error: message(res.detail, `The update was not published (${res.status}).`) };
  refresh();
  return { ok: true };
}

// Take an update off the client's view; it stays on record.
export async function withdrawUpdate(engagementId: number, updateId: number): Promise<Done> {
  const { current } = await getCurrentPersona();
  const res = await putJson(`/engagements/${engagementId}/updates/${updateId}/withdraw`, { persona: current.id });
  if (!res.ok) return { error: message(res.detail, `The update was not withdrawn (${res.status}).`) };
  refresh();
  return { ok: true };
}

// Add a PQP person to a client's workspace, or take off someone added by hand.
export async function setMember(client: string, userId: string, add: boolean): Promise<Done> {
  const { current } = await getCurrentPersona();
  const path = `/workspaces/${encodeURIComponent(client)}/members${add ? "" : "/remove"}`;
  const res = await postJson(path, { persona: current.id, user_id: userId });
  if (!res.ok) return { error: message(res.detail, `The workspace was not changed (${res.status}).`) };
  refresh();
  return { ok: true };
}

// A 30-day link for one client contact. The link is shown only now: only its hash is kept.
// Let someone at the client into the client area.
export async function addContact(client: string, name: string, email: string, jobTitle: string): Promise<Done> {
  const { current } = await getCurrentPersona();
  const res = await postJson(`/workspaces/${encodeURIComponent(client)}/contacts`, {
    persona: current.id, name, email: email.trim() || null, job_title: jobTitle.trim() || null,
  });
  if (!res.ok) return { error: message(res.detail, `The contact was not added (${res.status}).`) };
  refresh();
  return { ok: true };
}

// Take a contact out of the client area: their sign-in link stops working.
export async function deactivateContact(client: string, contactId: number): Promise<Done> {
  const { current } = await getCurrentPersona();
  const res = await putJson(`/workspaces/${encodeURIComponent(client)}/contacts/${contactId}/deactivate`, { persona: current.id });
  if (!res.ok) return { error: message(res.detail, `The contact was not deactivated (${res.status}).`) };
  refresh();
  return { ok: true };
}

// A 30-day sign-in link for one contact, replacing their earlier one. Shown once: only its hash is kept.
export async function createContactLink(client: string, contactId: number): Promise<{ path: string; expiresAt: string; error?: undefined } | { error: string }> {
  const { current } = await getCurrentPersona();
  const res = await postJson<{ token: string; expires_at: string }>(`/workspaces/${encodeURIComponent(client)}/contacts/${contactId}/link`, { persona: current.id });
  if (!res.ok) return { error: message(res.detail, `The link was not made (${res.status}).`) };
  refresh();
  return { path: `/portal/${res.data.token}`, expiresAt: res.data.expires_at };
}

export async function revokeLink(client: string, linkId: number): Promise<Done> {
  const { current } = await getCurrentPersona();
  const res = await putJson(`/workspaces/${encodeURIComponent(client)}/links/${linkId}/revoke`, { persona: current.id });
  if (!res.ok) return { error: message(res.detail, `The link was not revoked (${res.status}).`) };
  refresh();
  return { ok: true };
}

// --- status reports ---------------------------------------------------------------------------------------------

// Start a status report for the next period, or open the draft already started.
export async function startReport(engagementId: number): Promise<{ id: number; error?: undefined } | { error: string }> {
  const { current } = await getCurrentPersona();
  const res = await postJson<{ id: number }>(`/engagements/${engagementId}/reports`, { persona: current.id });
  if (!res.ok) return { error: message(res.detail, `The report was not started (${res.status}).`) };
  return { id: res.data.id };
}

export type ReportChanges = Partial<{ period_start: string; period_end: string; overall: ReportOverall; summary: string; next_steps: string; risks: string; client_actions: string }>;

// Save a draft's fields. A new period or overall status changes what the records show, so the page is rebuilt.
export async function saveReport(engagementId: number, reportId: number, changes: ReportChanges): Promise<Done> {
  const { current } = await getCurrentPersona();
  const res = await putJson(`/engagements/${engagementId}/reports/${reportId}`, { persona: current.id, ...changes }, "PATCH");
  if (!res.ok) return { error: message(res.detail, `The draft was not saved (${res.status}).`) };
  // a new period changes the figures, tasks and updates on the draft; the editor shows the rest as it is typed or chosen
  if ("period_start" in changes || "period_end" in changes) refresh();
  return { ok: true };
}

// Freeze the draft as the client receives it and deliver it to the contacts chosen.
export async function sendReport(engagementId: number, reportId: number, contactIds: number[]): Promise<{ number: number; error?: undefined } | { error: string }> {
  const { current } = await getCurrentPersona();
  const res = await postJson<{ number: number }>(`/engagements/${engagementId}/reports/${reportId}/send`, { persona: current.id, contact_ids: contactIds });
  if (!res.ok) return { error: message(res.detail, `The report was not sent (${res.status}).`) };
  refresh();
  return { number: res.data.number };
}

export async function withdrawReport(engagementId: number, reportId: number, reason: string): Promise<Done> {
  const { current } = await getCurrentPersona();
  const res = await putJson(`/engagements/${engagementId}/reports/${reportId}/withdraw`, { persona: current.id, reason });
  if (!res.ok) return { error: message(res.detail, `The report was not withdrawn (${res.status}).`) };
  refresh();
  return { ok: true };
}

export async function discardReport(engagementId: number, reportId: number): Promise<Done> {
  const { current } = await getCurrentPersona();
  const res = await postJson(`/engagements/${engagementId}/reports/${reportId}/discard`, { persona: current.id });
  if (!res.ok) return { error: message(res.detail, `The draft was not discarded (${res.status}).`) };
  return { ok: true };
}
