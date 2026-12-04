import type { EngagementStatus, EngagementSummary, EngagementTask } from "@/lib/api";

type Tone = "ok" | "wait" | "fail" | "info" | "neutral";

export const ENGAGEMENT_STATUS: Record<EngagementStatus, { label: string; tone: Tone }> = {
  active: { label: "Active", tone: "info" },
  on_hold: { label: "On hold", tone: "wait" },
  completed: { label: "Completed", tone: "ok" },
};

export const TASK_STATUS: Record<EngagementTask["status"], { label: string; tone: Tone }> = {
  not_started: { label: "Not started", tone: "neutral" },
  in_progress: { label: "In progress", tone: "info" },
  done: { label: "Done", tone: "ok" },
};

// An engagement's health, as PQP's client portal shows it: on track, nearing its hours, needing action,
// complete, or not under way. Until time is logged nothing can be over its hours, so an engagement under
// way is on track; the 75% and 90% marks apply once hours used are recorded.
export type Health = "healthy" | "warning" | "critical" | "complete" | "idle";

export const HEALTH: Record<Health, { label: string; color: string; soft: string }> = {
  healthy: { label: "On track", color: "var(--color-brand)", soft: "var(--color-brand-soft)" },
  warning: { label: "Nearing limit", color: "var(--color-wait-text)", soft: "var(--color-wait-bg)" },
  critical: { label: "Action needed", color: "var(--color-fail-text)", soft: "var(--color-fail-bg)" },
  complete: { label: "Complete", color: "var(--color-ok-text)", soft: "var(--color-ok-bg)" },
  idle: { label: "Not started", color: "var(--color-muted)", soft: "var(--color-sunken)" },
};

export function healthOf(e: Pick<EngagementSummary, "status" | "tasks_done" | "tasks_in_progress">): { health: Health; label: string } {
  if (e.status === "completed") return { health: "complete", label: HEALTH.complete.label };
  if (e.status === "on_hold") return { health: "idle", label: "On hold" };
  if (!e.tasks_done && !e.tasks_in_progress) return { health: "idle", label: HEALTH.idle.label };
  return { health: "healthy", label: HEALTH.healthy.label };
}

// Share of the allocated hours in finished tasks, 0 to 100.
export function progress(e: Pick<EngagementSummary, "done_hours" | "allocated_hours">): number {
  return e.allocated_hours ? Math.round((e.done_hours / e.allocated_hours) * 100) : 0;
}

// Hours to one decimal at most, as people write them: 87 h, 27.4 h.
export function hours(n: number): string {
  return `${round(n)} h`;
}

export function round(n: number): string {
  const r = Math.round(n * 10) / 10;
  return `${Number.isInteger(r) ? r : r.toFixed(1)}`;
}

// A calendar date (no time of day), e.g. 5 Apr 2027.
export function day(iso: string | null): string {
  if (!iso) return "Not set";
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
}
