import type { ReportOverall, ReportStatus } from "@/lib/api";
import { day, round } from "@/lib/engagements";

// How a status report reads: its overall status, its title and its period, the same for PQP and the client.
export const OVERALL: Record<ReportOverall, { label: string; tone: "ok" | "wait" | "fail"; dot: string; note: string }> = {
  on_track: { label: "On track", tone: "ok", dot: "bg-ok-text", note: "Delivering to plan and within the hours agreed." },
  at_risk: { label: "At risk", tone: "wait", dot: "bg-wait-text", note: "Something may affect the plan or the hours: see risks and issues." },
  off_track: { label: "Off track", tone: "fail", dot: "bg-fail-text", note: "The plan or the hours agreed need to change: see what we need from you." },
};

export const OVERALL_ORDER: ReportOverall[] = ["on_track", "at_risk", "off_track"];

export const REPORT_STATUS: Record<ReportStatus, { label: string; tone: "info" | "ok" | "wait" | "neutral" }> = {
  draft: { label: "Draft", tone: "neutral" },
  sent: { label: "Sent", tone: "ok" },
  withdrawn: { label: "Withdrawn", tone: "wait" },
};

export const reportTitle = (number: number | null) => (number ? `Status report ${number}` : "Draft status report");

export function period(start: string, end: string): string {
  if (start === end) return day(start);
  const [a, b] = [new Date(`${start}T00:00:00Z`), new Date(`${end}T00:00:00Z`)];
  const sameYear = a.getUTCFullYear() === b.getUTCFullYear();
  const first = a.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" });
  return `${first} to ${day(end)}`;
}

// Hours to one decimal, as everywhere else in the app.
export const h = (n: number) => `${round(n)} h`;
