"use client";

import { BriefcaseBusiness, CircleCheck, CirclePause, CirclePlay } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { assignRole, setEngagementStatus, setTaskStatus, startEngagement } from "@/app/engagement-actions";
import { btn, field } from "@/components/library-ui";
import { TONE_PILL } from "@/components/ui";
import type { EngagementStatus, EngagementTask } from "@/lib/api";
import { TASK_STATUS } from "@/lib/engagements";

// On an approved statement of work: start tracking the work it commits PQP to.
export function StartEngagement({ sowSeq }: { sowSeq: number }) {
  const router = useRouter();
  const [startDate, setStartDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const start = () => startTransition(async () => {
    setError(null);
    const out = await startEngagement(sowSeq, startDate || null);
    if (out.error !== undefined) { setError(out.error); return; }
    router.push(`/engagements/${out.id}`);
  });
  return (
    <div className="flex flex-col gap-3 rounded-card border border-line bg-card p-4 shadow-card sm:flex-row sm:items-end sm:justify-between">
      <div className="flex flex-col gap-1">
        <p className="font-semibold text-strong">Track the work</p>
        <p className="max-w-xl text-sm text-muted">
          Start the engagement: each line of the estimate becomes a task with its hours, and each role a place on the team for a named person.
          Leave the date empty to use the statement of work&apos;s own start date.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm font-medium text-strong">
          Start date
          <input id="engagement-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)}
            className="h-11 rounded-lg border border-line-control bg-card px-3 text-base text-strong" />
        </label>
        <button type="button" onClick={start} disabled={pending} className={btn.primary}>
          <BriefcaseBusiness aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
          {pending ? "Starting…" : "Start engagement"}
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-fail-text sm:basis-full">{error}</p>}
    </div>
  );
}

// The person who does one role of the engagement.
export function TeamPicker({ engagementId, roleCode, roleName, userId, people }: {
  engagementId: number; roleCode: string; roleName: string; userId: string | null;
  people: { id: string; name: string; title: string }[];
}) {
  const [value, setValue] = useState(userId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const change = (next: string) => {
    const before = value;
    setValue(next);
    startTransition(async () => {
      setError(null);
      const out = await assignRole(engagementId, roleCode, next || null);
      if (out.error !== undefined) { setError(out.error); setValue(before); }
    });
  };
  return (
    <div className="flex flex-col gap-1">
      <select id={`team-${roleCode}`} aria-label={`Person for ${roleName}`} value={value} disabled={pending}
        onChange={(e) => change(e.target.value)}
        className="h-10 w-full min-w-48 rounded-lg border border-line-control bg-card px-2.5 text-sm text-strong disabled:opacity-60">
        <option value="">Not assigned yet</option>
        {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {error && <p role="alert" className="text-xs text-fail-text">{error}</p>}
    </div>
  );
}

// A task's status, changed in place. Logged against the person; the page refreshes with the new totals.
export function TaskStatusSelect({ engagementId, task }: { engagementId: number; task: EngagementTask }) {
  const [value, setValue] = useState(task.status);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const tone = TASK_STATUS[value].tone;
  const change = (next: EngagementTask["status"]) => {
    const before = value;
    setValue(next);
    startTransition(async () => {
      setError(null);
      const out = await setTaskStatus(engagementId, task.id, next);
      if (out.error !== undefined) { setError(out.error); setValue(before); }
    });
  };
  return (
    <span className="inline-flex flex-col gap-1">
      <select id={`task-${task.id}`} aria-label={`Status of ${task.name}`} value={value} disabled={pending}
        onChange={(e) => change(e.target.value as EngagementTask["status"])}
        className={`h-7 cursor-pointer rounded-full border-0 py-0 pl-2.5 pr-7 text-xs font-semibold disabled:opacity-60 ${tone === "neutral" ? "bg-sunken text-muted" : TONE_PILL[tone]}`}>
        {(Object.keys(TASK_STATUS) as EngagementTask["status"][]).map((k) => <option key={k} value={k}>{TASK_STATUS[k].label}</option>)}
      </select>
      {error && <span role="alert" className="text-xs text-fail-text">{error}</span>}
    </span>
  );
}

// The three places an engagement can be, each in its own colour, as the status switch shows them.
const PLACES: { status: EngagementStatus; label: string; icon: typeof CirclePause; on: string; dot: string }[] = [
  { status: "active", label: "Active", icon: CirclePlay, on: "bg-brand-action text-white", dot: "bg-brand" },
  { status: "on_hold", label: "On hold", icon: CirclePause, on: "bg-wait-text text-white", dot: "bg-wait-text" },
  { status: "completed", label: "Completed", icon: CircleCheck, on: "bg-ok-text text-white", dot: "bg-ok-text" },
];

// What moving from one status to another is called, and what its reason should say (null: no reason needed).
function moveTo(from: EngagementStatus, to: EngagementStatus): { verb: string; heading: string; ask: string | null } | null {
  if (from === to) return null;
  if (to === "on_hold") return from === "active"
    ? { verb: "Put on hold", heading: "Put the engagement on hold", ask: "Why is the work paused, and what is it waiting for?" } : null;
  if (to === "completed") return { verb: "Complete", heading: "Complete the engagement", ask: "What was delivered, and who accepted it?" };
  return from === "completed"
    ? { verb: "Reopen", heading: "Reopen the engagement", ask: "Why is the work starting again?" }
    : { verb: "Resume", heading: "Resume the engagement", ask: null };
}

// The engagement's status as a switch: click another status to move there. Each move needs a reason except resuming.
export function EngagementStatusControl({ engagementId, status, openTasks }: {
  engagementId: number; status: EngagementStatus; openTasks: number;
}) {
  const [target, setTarget] = useState<EngagementStatus | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const move = target ? moveTo(status, target) : null;
  const place = PLACES.find((p) => p.status === target);
  const run = (to: EngagementStatus, why: string | null) => startTransition(async () => {
    setError(null);
    const out = await setEngagementStatus(engagementId, to, why);
    if (out.error !== undefined) { setError(out.error); return; }
    setTarget(null);
    setReason("");
  });
  const pick = (to: EngagementStatus) => {
    const m = moveTo(status, to);
    if (!m) return;
    setError(null);
    if (m.ask === null) { setTarget(null); run(to, null); return; }
    setTarget(target === to ? null : to);
    setReason("");
  };
  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Engagement status"
        className="inline-flex w-fit max-w-full flex-wrap gap-1 rounded-full border border-line bg-page p-1 shadow-inner">
        {PLACES.map((p) => {
          const current = p.status === status;
          const m = moveTo(status, p.status);
          const chosen = target === p.status;
          return (
            <button key={p.status} type="button" disabled={pending || (!current && !m)} aria-pressed={current}
              title={current ? `The engagement is ${p.label.toLowerCase()}` : m ? m.verb : undefined}
              onClick={() => pick(p.status)}
              className={`inline-flex h-9 items-center gap-2 rounded-full px-4 text-sm font-semibold motion-safe:transition-[background-color,color,box-shadow] motion-safe:duration-200 ${
                current ? `${p.on} shadow-card cursor-default`
                  : chosen ? "bg-card text-strong shadow-card ring-1 ring-line-strong"
                  : m ? "text-muted hover:bg-card hover:text-strong" : "cursor-not-allowed text-faint/60"}`}>
              {current
                ? <p.icon aria-hidden="true" className="size-4" strokeWidth={2} />
                : <span aria-hidden="true" className={`size-2 rounded-full ${m ? p.dot : "bg-line-strong"}`} />}
              {pending && !current && m?.ask === null ? "Resuming…" : current ? p.label : m?.verb ?? p.label}
            </button>
          );
        })}
      </div>
      {move && place && move.ask && (
        <form className="relative flex max-w-xl flex-col gap-2.5 overflow-hidden rounded-card border border-line bg-card py-4 pl-5 pr-4 shadow-card"
          onSubmit={(e) => { e.preventDefault(); if (reason.trim() && target) run(target, reason.trim()); }}>
          <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${place.dot}`} />
          <label htmlFor="engagement-reason" className="flex flex-col gap-0.5">
            <span className="text-sm font-semibold text-strong">{move.heading}</span>
            <span className="text-xs text-muted">{move.ask}</span>
          </label>
          {target === "completed" && openTasks > 0 && (
            <p className="rounded-lg bg-wait-bg px-3 py-2 text-xs font-medium text-wait-text">
              {openTasks} task{openTasks === 1 ? " is" : "s are"} not done. Completing freezes them as they are, so say why in the reason.
            </p>
          )}
          <textarea id="engagement-reason" rows={2} maxLength={500} required value={reason} autoFocus
            onChange={(e) => setReason(e.target.value)} className={`${field} resize-none`} />
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={pending || !reason.trim()}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40 ${place.on}`}>
              <place.icon aria-hidden="true" className="size-4" strokeWidth={2} />
              {pending ? "Saving…" : move.verb}
            </button>
            <button type="button" disabled={pending} onClick={() => { setTarget(null); setError(null); }}
              className="inline-flex h-9 items-center rounded-full px-4 text-sm font-semibold text-muted hover:bg-sunken hover:text-strong">
              Cancel
            </button>
            <span className="ml-auto text-xs text-faint">Kept with the engagement and in the audit trail.</span>
          </div>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-fail-text">{error}</p>}
    </div>
  );
}
