"use client";

import { CircleAlert, CircleCheck, Clock, FileSpreadsheet, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { Fragment, useRef, useState, useTransition } from "react";

import { logTime, voidTime } from "@/app/engagement-actions";
import { field } from "@/components/library-ui";
import type { EngagementDetail, TimesheetCheck } from "@/lib/api";
import { day, round } from "@/lib/engagements";

const pill = {
  primary: "inline-flex h-10 items-center justify-center gap-2 rounded-full action-primary px-5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50",
  outline: "inline-flex h-10 items-center justify-center gap-2 rounded-full border border-line-control bg-card px-4 text-sm font-semibold text-strong hover:border-brand hover:bg-brand-soft disabled:opacity-50",
  quiet: "inline-flex h-9 items-center justify-center rounded-full px-3.5 text-sm font-semibold text-muted hover:bg-sunken hover:text-strong disabled:opacity-50",
};
const label = "flex flex-col gap-1 text-xs font-semibold text-muted";
const control = "h-10 w-full rounded-lg border border-line-control bg-card px-3 text-sm text-strong";

// Book one person's hours on one task on one day. The person defaults to whoever is signed in.
export function LogTime({ e, me, today }: { e: EngagementDetail; me: string; today: string }) {
  const firstOpen = e.phases.flatMap((p) => p.tasks).find((t) => t.status !== "done") ?? e.phases[0]?.tasks[0];
  const [taskId, setTaskId] = useState(String(firstOpen?.id ?? ""));
  const [subtaskId, setSubtaskId] = useState("");
  const subtasks = e.phases.flatMap((p) => p.tasks).find((t) => String(t.id) === taskId)?.subtasks ?? [];
  const [userId, setUserId] = useState(e.time_people.find((p) => p.id === me)?.id ?? e.time_people[0]?.id ?? "");
  const [date, setDate] = useState(today);
  const [hours, setHours] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // tasks are numbered through the whole plan, as the task list numbers them
  const firsts = e.phases.map((_, i) => e.phases.slice(0, i).reduce((sum, p) => sum + p.tasks.length, 1));
  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    const h = Number(hours.replace(",", "."));
    if (!(h > 0 && h <= 24)) { setError("Hours are more than 0 and at most 24."); return; }
    startTransition(async () => {
      setError(null);
      setSaved(null);
      const out = await logTime(e.id, { taskId: Number(taskId), subtaskId: subtaskId ? Number(subtaskId) : null, userId, date, hours: h, note });
      if (out.error !== undefined) { setError(out.error); return; }
      setSaved(`${round(h)} h booked for ${day(date)}.`);
      setHours("");
      setNote("");
    });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label className={label}>
        Task
        <select id="time-task" value={taskId} onChange={(ev) => { setTaskId(ev.target.value); setSubtaskId(""); }} className={control}>
          {e.phases.map((p, pi) => (
            <optgroup key={p.id} label={p.name}>
              {p.tasks.map((t, ti) => <option key={t.id} value={t.id}>Task {firsts[pi] + ti} · {t.name}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      {subtasks.length > 0 && (
        <label className={label}>
          Subtask <span className="font-normal text-faint">optional: the hours count towards the task either way</span>
          <select id="time-subtask" value={subtaskId} onChange={(ev) => setSubtaskId(ev.target.value)} className={control}>
            <option value="">The task itself</option>
            {subtasks.map((st) => <option key={st.id} value={st.id}>{st.title}{st.assignee_name ? ` (${st.assignee_name})` : ""}</option>)}
          </select>
        </label>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.6fr)]">
        <label className={label}>
          Person
          <select id="time-person" value={userId} onChange={(ev) => setUserId(ev.target.value)} className={control}>
            {e.time_people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className={label}>
          Date
          <input id="time-date" type="date" required max={today} value={date} onChange={(ev) => setDate(ev.target.value)} className={control} />
        </label>
        <label className={label}>
          Hours
          <input id="time-hours" type="number" required min={0.25} max={24} step={0.25} inputMode="decimal" placeholder="7.5"
            value={hours} onChange={(ev) => setHours(ev.target.value)} className={`${control} tabular-nums`} />
        </label>
      </div>
      <label className={label}>
        Note <span className="font-normal text-faint">optional: what the time was spent on</span>
        <input id="time-note" maxLength={500} value={note} onChange={(ev) => setNote(ev.target.value)} className={control} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending || !taskId || !userId} className={pill.primary}>
          <Clock aria-hidden="true" className="size-4" strokeWidth={2} />
          {pending ? "Booking…" : "Log time"}
        </button>
        {saved && <span role="status" className="flex items-center gap-1.5 text-sm font-medium text-ok-text"><CircleCheck aria-hidden="true" className="size-4" />{saved}</span>}
        {error && <span role="alert" className="text-sm text-fail-text">{error}</span>}
      </div>
    </form>
  );
}

// Import a timesheet: choose the file, see what it would book row by row, then confirm. Every row or none.
export function ImportTimesheet({ engagementId }: { engagementId: number }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<TimesheetCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState<"check" | "import" | null>(null);

  const send = async (step: "check" | "import", f: File) => {
    const form = new FormData();
    form.append("file", f);
    const res = await fetch(`/engagements/${engagementId}/timesheet/${step}`, { method: "POST", body: form });
    const data = await res.json().catch(() => ({ error: "The timesheet could not be read." }));
    return res.ok ? { data } : { error: (data as { error?: string }).error ?? "The timesheet could not be read." };
  };
  const choose = async (f: File | undefined) => {
    if (input.current) input.current.value = "";
    if (!f) return;
    setFile(f); setCheck(null); setError(null); setDone(null); setBusy("check");
    const out = await send("check", f).catch(() => ({ error: "The timesheet could not be sent. Try again." }));
    setBusy(null);
    if ("error" in out) setError(out.error ?? null); else setCheck(out.data as TimesheetCheck);
  };
  const confirm = async () => {
    if (!file || !check) { setError("Choose the timesheet again."); return; }
    setBusy("import"); setError(null);
    const out = await send("import", file).catch(() => ({ error: "The timesheet could not be sent. Try again." }));
    setBusy(null);
    if ("error" in out) { setError(out.error ?? null); return; }
    const r = out.data as { entries: number; hours: number; tasks_started: number };
    setDone(`${r.entries} entr${r.entries === 1 ? "y" : "ies"}, ${round(r.hours)} h, imported from ${check.filename}.` +
      (r.tasks_started ? ` ${r.tasks_started} task${r.tasks_started === 1 ? "" : "s"} moved to in progress.` : ""));
    setCheck(null); setFile(null);
    router.refresh();
  };
  const blocked = !!check && (check.problems > 0 || !!check.already_imported || check.entries === 0 || check.engagement_status !== "active");

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <input ref={input} id="timesheet-file" type="file" accept=".xlsx,.csv,text/csv" className="sr-only"
          onChange={(ev) => choose(ev.target.files?.[0])} />
        <label htmlFor="timesheet-file" className={`${pill.outline} cursor-pointer ${busy ? "pointer-events-none opacity-50" : ""}`}>
          <Upload aria-hidden="true" className="size-4" strokeWidth={2} />
          {busy === "check" ? "Reading…" : "Import a timesheet"}
        </label>
        <a href={`/engagements/${engagementId}/timesheet/template`} className={pill.quiet}>
          <FileSpreadsheet aria-hidden="true" className="mr-1.5 size-4" strokeWidth={1.75} />
          Download the template
        </a>
      </div>
      <p className="text-xs text-faint">
        Excel or CSV, with columns headed Date, Person, Task and Hours (Note too, if you like). Tasks by number, e.g. Task 3.
        You see every row before anything is booked.
      </p>
      {done && <p role="status" className="rounded-lg bg-ok-bg px-3 py-2 text-sm font-medium text-ok-text">{done}</p>}
      {error && <p role="alert" className="rounded-lg bg-fail-bg px-3 py-2 text-sm text-fail-text">{error}</p>}
      {check && (
        <div className="relative flex flex-col gap-3 overflow-hidden rounded-card border border-line bg-card py-4 pl-5 pr-4 shadow-card">
          <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${blocked ? "bg-fail-text" : "bg-brand"}`} />
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <p className="font-semibold text-strong">{check.filename}</p>
            <p className="text-sm text-muted">
              {check.entries} entr{check.entries === 1 ? "y" : "ies"} · {round(check.hours)} h
              {check.problems > 0 && <span className="font-semibold text-fail-text"> · {check.problems} row{check.problems === 1 ? "" : "s"} to fix</span>}
              {check.duplicates > 0 && <span className="font-semibold text-wait-text"> · {check.duplicates} already booked</span>}
            </p>
          </div>
          {check.already_imported && (
            <p className="text-sm font-medium text-fail-text">This file was already imported, by {check.already_imported.by}.</p>
          )}
          {check.engagement_status !== "active" && (
            <p className="text-sm font-medium text-fail-text">The engagement is {check.engagement_status === "on_hold" ? "on hold: resume" : "completed: reopen"} it to book time.</p>
          )}
          {check.problems > 0 && <p className="text-sm text-body">Fix the rows marked below in the file and choose it again. Nothing is imported until every row reads.</p>}
          <div className="max-h-80 overflow-auto rounded-lg border border-line-soft">
            <table className="w-full min-w-[30rem] text-left text-sm">
              <thead className="sticky top-0 bg-page text-xs font-semibold text-faint">
                <tr><th className="px-3 py-2">Row</th><th className="px-3 py-2">Date</th><th className="px-3 py-2">Person</th><th className="px-3 py-2">Task</th><th className="px-3 py-2 text-right">Hours</th></tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {check.rows.map((r) => {
                  const tone = r.problems.length ? "bg-fail-bg/50" : r.duplicate ? "bg-wait-bg/50" : "";
                  const notes = [...r.problems.map((p) => ({ p, fail: true })),
                    ...(r.duplicate ? [{ p: "The same hours are already booked for this person, task and day", fail: false }] : [])];
                  return (
                    <Fragment key={r.line}>
                      <tr className={tone}>
                        <td className="px-3 py-2 align-top text-xs text-faint tabular-nums">{r.line}</td>
                        <td className="px-3 py-2 align-top whitespace-nowrap">{r.date ? day(r.date) : "—"}</td>
                        <td className="px-3 py-2 align-top">{r.person || "—"}</td>
                        <td className="px-3 py-2 align-top">
                          {r.task_number ? <><span className="text-xs font-semibold text-ink-line">Task {r.task_number}</span> {r.task}</> : r.task || "—"}
                        </td>
                        <td className="px-3 py-2 text-right align-top font-semibold tabular-nums">{r.hours !== null ? round(r.hours) : "—"}</td>
                      </tr>
                      {notes.length > 0 && (
                        <tr className={`${tone} !border-t-0`}>
                          <td />
                          <td colSpan={4} className="px-3 pb-2.5 pt-0">
                            {notes.map(({ p, fail }) => (
                              <span key={p} className={`flex items-start gap-1.5 text-xs font-medium ${fail ? "text-fail-text" : "text-wait-text"}`}>
                                <CircleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0" />{p}
                              </span>
                            ))}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={confirm} disabled={blocked || busy !== null} className={pill.primary}>
              {busy === "import" ? "Importing…" : `Import ${check.entries} entr${check.entries === 1 ? "y" : "ies"}`}
            </button>
            <button type="button" onClick={() => { setCheck(null); setFile(null); }} disabled={busy !== null} className={pill.quiet}>Cancel</button>
            <span className="ml-auto text-xs text-faint">Recorded in the audit trail, with the file&apos;s fingerprint.</span>
          </div>
        </div>
      )}
    </div>
  );
}

// Void one time entry: it stays on record, crossed through, with the reason.
export function VoidEntry({ engagementId, entryId }: { engagementId: number; entryId: number }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="text-xs font-semibold text-muted hover:text-fail-text">Void</button>;
  return (
    <form className="flex w-full flex-wrap items-center gap-2" onSubmit={(ev) => {
      ev.preventDefault();
      if (!reason.trim()) return;
      startTransition(async () => {
        setError(null);
        const out = await voidTime(engagementId, entryId, reason.trim());
        if (out.error !== undefined) setError(out.error);
      });
    }}>
      <input id={`void-${entryId}`} autoFocus required maxLength={500} placeholder="Why is this entry wrong?" aria-label="Reason for voiding"
        value={reason} onChange={(ev) => setReason(ev.target.value)} className={`${field} h-9 min-w-48 flex-1 py-1`} />
      <button type="submit" disabled={pending || !reason.trim()} className="inline-flex h-9 items-center rounded-full bg-fail-text px-3.5 text-sm font-semibold text-white disabled:opacity-40">
        {pending ? "Voiding…" : "Void"}
      </button>
      <button type="button" onClick={() => setOpen(false)} disabled={pending} className={pill.quiet}>Cancel</button>
      {error && <span role="alert" className="basis-full text-xs text-fail-text">{error}</span>}
    </form>
  );
}
