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

// An engagement's health, as PQP's client portal shows it: on track, nearing its hours (75% used), needing
// action (90% used), complete, or not under way. Before any time is booked, nothing can be over its hours, so
// an engagement under way is on track.
export type Health = "healthy" | "warning" | "critical" | "complete" | "idle";

export const HEALTH: Record<Health, { label: string; color: string; soft: string }> = {
  healthy: { label: "On track", color: "var(--color-brand)", soft: "var(--color-brand-soft)" },
  warning: { label: "Nearing limit", color: "var(--color-wait-text)", soft: "var(--color-wait-bg)" },
  critical: { label: "Action needed", color: "var(--color-fail-text)", soft: "var(--color-fail-bg)" },
  complete: { label: "Complete", color: "var(--color-ok-text)", soft: "var(--color-ok-bg)" },
  idle: { label: "Not started", color: "var(--color-muted)", soft: "var(--color-sunken)" },
};

export const NEARING = 75;
export const ACTION = 90;

type Measured = Pick<EngagementSummary, "status" | "tasks_done" | "tasks_in_progress" | "done_hours" | "used_hours" | "allocated_hours">;

export function healthOf(e: Measured): { health: Health; label: string } {
  if (e.status === "completed") return { health: "complete", label: HEALTH.complete.label };
  if (e.status === "on_hold") return { health: "idle", label: "On hold" };
  if (e.used_hours > 0) {
    const pct = progress(e);
    if (pct >= ACTION) return { health: "critical", label: pct > 100 ? "Over its hours" : HEALTH.critical.label };
    if (pct >= NEARING) return { health: "warning", label: HEALTH.warning.label };
    return { health: "healthy", label: HEALTH.healthy.label };
  }
  if (!e.tasks_done && !e.tasks_in_progress) return { health: "idle", label: HEALTH.idle.label };
  return { health: "healthy", label: HEALTH.healthy.label };
}

// Whether progress counts hours booked (once any are) or, before that, the hours of finished tasks.
export const byTime = (e: Pick<EngagementSummary, "used_hours">) => e.used_hours > 0;

// Share of the allocated hours used (or, before any time is booked, in finished tasks), from 0; can pass 100.
export function progress(e: Pick<EngagementSummary, "done_hours" | "used_hours" | "allocated_hours">): number {
  const n = byTime(e) ? e.used_hours : e.done_hours;
  return e.allocated_hours ? Math.round((n / e.allocated_hours) * 100) : 0;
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
