"use client";

import { ChevronRight, Clock, MessageSquare, Plus, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";

import { addNote, addSubtask, changeSubtask, logTime, removeSubtask } from "@/app/engagement-actions";
import { HoursBar } from "@/components/client-view";
import { TaskStatusSelect } from "@/components/engagement-controls";
import { Avatar, MilestoneTrack } from "@/components/engagement-ui";
import { when } from "@/components/library-ui";
import { Pill, TONE_PILL } from "@/components/ui";
import type { EngagementDetail, EngagementTask, Subtask, TaskStatus } from "@/lib/api";
import { day, hours, round, TASK_STATUS } from "@/lib/engagements";

type Phase = EngagementDetail["phases"][number];

const cols = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 md:grid-cols-[minmax(0,1fr)_7.5rem_8.5rem_6.5rem_8rem]";
const PHASE_COLOURS = ["#0062b3", "#7c3aed", "#0f766e", "#c2410c", "#be185d", "#4d7c0f", "#475569"];

// The engagement's work as a board: each phase a group, each statement of work task a row with its people, status,
// due date and hours; open a row for its subtasks and the team's notes, all changed in place.
export function EngagementBoard({ e, me, today }: { e: EngagementDetail; me: string; today: string }) {
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [filter, setFilter] = useState<"all" | "mine" | "open">("all");
  const editable = e.can_edit && e.status === "active";
  const firsts = e.phases.map((_, i) => e.phases.slice(0, i).reduce((sum, p) => sum + p.tasks.length, 1));
  const allIds = e.phases.flatMap((p) => p.tasks.map((t) => t.id));
  const mine = (t: EngagementTask) => t.people.some((p) => p.user_id === me) || t.subtasks.some((s) => s.assignee === me);
  const shown = (t: EngagementTask) => filter === "all" || (filter === "mine" ? mine(t) : t.status !== "done");
  const toggle = (id: number) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const subCount = allIds.length ? e.phases.flatMap((p) => p.tasks).reduce((n, t) => n + t.subtasks.length, 0) : 0;
  return (
    <section className="rounded-card border border-line bg-card shadow-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-6 pb-4 pt-6">
        <h2>Work</h2>
        <span className="border-l border-line pl-3 text-xs font-medium text-faint">
          {e.tasks_done} of {e.tasks} tasks done · {subCount} subtask{subCount === 1 ? "" : "s"}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Show" className="flex gap-0.5 rounded-full border border-line bg-page p-0.5">
            {([["all", "All"], ["mine", "Mine"], ["open", "Not done"]] as const).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
                className={`h-7 rounded-full px-3 text-xs font-semibold ${filter === k ? "bg-card text-strong shadow-card" : "text-muted hover:text-strong"}`}>
                {label}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setOpen(open.size ? new Set() : new Set(allIds))}
            className="h-8 rounded-full px-3 text-xs font-semibold text-brand-text hover:bg-brand-soft">
            {open.size ? "Collapse all" : "Expand all"}
          </button>
        </div>
        {e.can_edit && e.status !== "active" && (
          <p className="basis-full text-xs text-faint">{e.status === "on_hold" ? "Resume the engagement to change its work." : "Reopen the engagement to change its work."} Notes can still be added.</p>
        )}
      </div>
      {e.phases.map((p, pi) => {
        const tasks = p.tasks.map((t, ti) => ({ t, n: firsts[pi] + ti })).filter(({ t }) => shown(t));
        if (!tasks.length) return null;
        return (
          <PhaseGroup key={p.id} p={p} colour={PHASE_COLOURS[pi % PHASE_COLOURS.length]}>
            {tasks.map(({ t, n }) => (
              <TaskRow key={t.id} e={e} t={t} n={n} phase={p} me={me} today={today} editable={editable}
                open={open.has(t.id)} onToggle={() => toggle(t.id)} />
            ))}
          </PhaseGroup>
        );
      })}
      {filter === "mine" && !e.phases.some((p) => p.tasks.some(mine)) && (
        <p className="border-t border-line-soft px-6 py-5 text-sm text-faint">Nothing here is yours yet: you are not named for a task&apos;s role, and no subtask is given to you.</p>
      )}
    </section>
  );
}

function PhaseGroup({ p, colour, children }: { p: Phase; colour: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-line-soft">
      <div className="flex flex-col gap-2 bg-page px-6 py-3" style={{ boxShadow: `inset 4px 0 0 ${colour}` }}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="font-semibold" style={{ color: colour }}>{p.name}</span>
          {p.start && <span className="text-xs text-faint">{day(p.start)} to {day(p.end)}</span>}
          <span className="ml-auto text-xs font-semibold text-muted tabular-nums">
            <span className={p.used_hours > p.allocated_hours ? "text-fail-text" : "text-strong"}>{round(p.used_hours)}</span> of {hours(p.allocated_hours)}
          </span>
        </div>
        <MilestoneTrack tasks={p.tasks} />
      </div>
      <div className={`${cols} hidden border-y border-line-soft px-6 py-2 text-xs font-semibold text-faint md:grid`}>
        <span>Task</span><span>People</span><span>Status</span><span>Due</span><span className="text-right">Hours</span>
      </div>
      <ul className="divide-y divide-line-soft">{children}</ul>
    </div>
  );
}

function People({ t }: { t: EngagementTask }) {
  const named = t.people.filter((p) => p.user_name);
  const extra = [...new Map(t.subtasks.filter((s) => s.assignee_name && !named.some((p) => p.user_id === s.assignee))
    .map((s) => [s.assignee, s.assignee_name])).values()];
  const all = [...named.map((p) => ({ name: p.user_name!, why: p.role_name })), ...extra.map((n) => ({ name: n!, why: "Subtask" }))];
  if (!all.length) return <span className="text-xs text-faint" title={t.people.map((p) => p.role_name).join(", ")}>Role{t.people.length === 1 ? "" : "s"} to name</span>;
  return (
    <span className="flex -space-x-1" title={all.map((a) => `${a.name} (${a.why})`).join(", ")}>
      {all.slice(0, 4).map((a) => <span key={a.name} className="rounded-full ring-2 ring-card"><Avatar name={a.name} size={26} /></span>)}
      {all.length > 4 && <span className="flex size-[26px] items-center justify-center rounded-full bg-sunken text-[10px] font-bold text-muted ring-2 ring-card">+{all.length - 4}</span>}
    </span>
  );
}

function TaskRow({ e, t, n, phase, me, today, editable, open, onToggle }: {
  e: EngagementDetail; t: EngagementTask; n: number; phase: Phase; me: string; today: string; editable: boolean; open: boolean; onToggle: () => void;
}) {
  const done = t.subtasks.filter((s) => s.status === "done").length;
  return (
    <li className={open ? "bg-page/40" : ""}>
      <div className={`${cols} px-6 py-3`}>
        <div className="flex min-w-0 items-start gap-2">
          <button type="button" onClick={onToggle} aria-expanded={open} aria-label={`${open ? "Close" : "Open"} task ${n}`}
            className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded text-muted hover:bg-sunken hover:text-strong">
            <ChevronRight aria-hidden="true" className={`size-4 transition-transform ${open ? "rotate-90" : ""}`} />
          </button>
          <button type="button" onClick={onToggle} className="flex min-w-0 flex-col items-start gap-0.5 text-left">
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-xs font-semibold text-ink-line">Task {n}</span>
              <span className="font-semibold text-strong">{t.name}</span>
            </span>
            <span className="flex flex-wrap gap-x-3 text-xs text-faint">
              {t.deliverable && <span className="truncate">{t.deliverable}</span>}
              {t.subtasks.length > 0 && <span className="font-medium text-muted">{done}/{t.subtasks.length} subtasks</span>}
              {t.notes.length > 0 && <span className="inline-flex items-center gap-1"><MessageSquare aria-hidden="true" className="size-3" />{t.notes.length}</span>}
            </span>
          </button>
        </div>
        <div className="hidden md:block"><People t={t} /></div>
        <div>{editable ? <TaskStatusSelect engagementId={e.id} task={t} /> : <Pill tone={TASK_STATUS[t.status].tone}>{TASK_STATUS[t.status].label}</Pill>}</div>
        <span className="hidden text-xs text-muted md:block">{phase.end ? day(phase.end) : "Not set"}</span>
        <div className="col-span-2 md:col-span-1"><HoursBar used={t.used_hours} allocated={t.allocated_hours} /></div>
      </div>
      {open && <TaskDetail e={e} t={t} me={me} today={today} editable={editable} />}
    </li>
  );
}

// Inside a task: its subtasks to change in place and add to, and the team's notes.
function TaskDetail({ e, t, me, today, editable }: { e: EngagementDetail; t: EngagementTask; me: string; today: string; editable: boolean }) {
  return (
    <div className="grid gap-5 border-t border-line-soft px-6 py-4 pl-14 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold text-faint">Subtasks</h3>
        {t.subtasks.length === 0 && !editable && <p className="text-sm text-faint">No subtasks.</p>}
        {t.subtasks.length > 0 && (
          <ul className="flex flex-col divide-y divide-line-soft rounded-lg border border-line-soft bg-card">
            {t.subtasks.map((s) => <SubtaskRow key={s.id} e={e} t={t} s={s} me={me} today={today} editable={editable} />)}
          </ul>
        )}
        {editable && <AddSubtask e={e} t={t} />}
        <p className="text-xs text-faint">
          {t.people.length ? `From the statement of work: ${t.people.map((p) => `${p.role_name} (${p.user_name ?? "not named yet"})`).join(", ")}.` : ""}
          {" "}Hours on subtasks count towards this task&apos;s {hours(t.allocated_hours)}.
        </p>
      </div>
      <Notes e={e} t={t} />
    </div>
  );
}

const statusClass = (s: TaskStatus) => {
  const tone = TASK_STATUS[s].tone;
  return tone === "neutral" ? "bg-sunken text-muted" : TONE_PILL[tone];
};

function SubtaskRow({ e, t, s, me, today, editable }: { e: EngagementDetail; t: EngagementTask; s: Subtask; me: string; today: string; editable: boolean }) {
  const [title, setTitle] = useState(s.title);
  const [logging, setLogging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const save = (changes: Parameters<typeof changeSubtask>[2]) => startTransition(async () => {
    setError(null);
    const out = await changeSubtask(e.id, s.id, changes);
    if (out.error !== undefined) { setError(out.error); setTitle(s.title); }
  });
  const remove = () => startTransition(async () => {
    setError(null);
    const out = await removeSubtask(e.id, s.id);
    if (out.error !== undefined) setError(out.error);
  });
  const late = s.due_date && s.due_date < today && s.status !== "done";
  const control = "h-8 rounded-md border border-transparent bg-transparent px-1.5 text-sm hover:border-line focus:border-brand disabled:opacity-60";
  return (
    <li className="flex flex-col gap-1 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        {editable ? (
          <select aria-label={`Status of ${s.title}`} value={s.status} disabled={pending} onChange={(ev) => save({ status: ev.target.value as TaskStatus })}
            className={`h-7 cursor-pointer rounded-full border-0 py-0 pl-2.5 pr-7 text-xs font-semibold ${statusClass(s.status)}`}>
            {(Object.keys(TASK_STATUS) as TaskStatus[]).map((k) => <option key={k} value={k}>{TASK_STATUS[k].label}</option>)}
          </select>
        ) : <Pill tone={TASK_STATUS[s.status].tone}>{TASK_STATUS[s.status].label}</Pill>}
        {editable ? (
          <input aria-label="Subtask title" value={title} maxLength={200} disabled={pending}
            onChange={(ev) => setTitle(ev.target.value)}
            onBlur={() => { if (title.trim() && title.trim() !== s.title) save({ title: title.trim() }); else setTitle(s.title); }}
            onKeyDown={(ev) => { if (ev.key === "Enter") (ev.target as HTMLInputElement).blur(); if (ev.key === "Escape") { setTitle(s.title); (ev.target as HTMLInputElement).blur(); } }}
            className={`${control} min-w-40 flex-1 font-medium ${s.status === "done" ? "text-faint line-through" : "text-strong"}`} />
        ) : <span className={`flex-1 text-sm font-medium ${s.status === "done" ? "text-faint line-through" : "text-strong"}`}>{s.title}</span>}
        {editable ? (
          <select aria-label={`Person for ${s.title}`} value={s.assignee ?? ""} disabled={pending}
            onChange={(ev) => save({ assignee: ev.target.value || null })} className={`${control} max-w-40 text-muted`}>
            <option value="">No one yet</option>
            {e.time_people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        ) : <span className="text-xs text-muted">{s.assignee_name ?? "No one yet"}</span>}
        {editable ? (
          <input type="date" aria-label={`Due date of ${s.title}`} value={s.due_date ?? ""} disabled={pending}
            onChange={(ev) => save({ due_date: ev.target.value || null })} className={`${control} w-36 ${late ? "text-fail-text" : "text-muted"}`} />
        ) : <span className={`text-xs ${late ? "text-fail-text" : "text-muted"}`}>{s.due_date ? day(s.due_date) : ""}</span>}
        <span className="w-14 text-right text-xs font-semibold tabular-nums text-muted" title="Hours booked to this subtask">{round(s.used_hours)} h</span>
        {editable && (
          <>
            <button type="button" onClick={() => setLogging(!logging)} className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-xs font-semibold text-brand-text hover:bg-brand-soft">
              <Clock aria-hidden="true" className="size-3.5" />Log
            </button>
            {s.used_hours === 0 && (
              <button type="button" onClick={remove} disabled={pending} title="Remove this subtask" className="inline-flex size-7 items-center justify-center rounded text-faint hover:bg-sunken hover:text-fail-text">
                <Trash2 aria-hidden="true" className="size-3.5" /><span className="sr-only">Remove {s.title}</span>
              </button>
            )}
          </>
        )}
      </div>
      {late && <span className="pl-1 text-xs font-medium text-fail-text">Due {day(s.due_date)}, not done</span>}
      {logging && <QuickLog e={e} taskId={t.id} subtaskId={s.id} me={s.assignee ?? me} today={today} onDone={() => setLogging(false)} />}
      {error && <p role="alert" className="text-xs text-fail-text">{error}</p>}
    </li>
  );
}

// Book hours in a line: who, which day, how many. Used on a subtask here and on a task or subtask in My work.
export function QuickLog({ e, engagementId, people, taskId, subtaskId, me, today, onDone }: {
  e?: EngagementDetail; engagementId?: number; people?: { id: string; name: string }[];
  taskId: number; subtaskId?: number | null; me: string; today: string; onDone?: () => void;
}) {
  const choices = people ?? e?.time_people ?? [];
  const [userId, setUserId] = useState(choices.find((p) => p.id === me)?.id ?? me);
  const [date, setDate] = useState(today);
  const [h, setH] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    const n = Number(h.replace(",", "."));
    if (!(n > 0 && n <= 24)) { setError("Hours are more than 0 and at most 24."); return; }
    startTransition(async () => {
      setError(null);
      const out = await logTime(engagementId ?? e!.id, { taskId, subtaskId, userId, date, hours: n, note });
      if (out.error !== undefined) { setError(out.error); return; }
      setH(""); setNote("");
      onDone?.();
    });
  };
  const control = "h-8 rounded-md border border-line-control bg-card px-2 text-sm text-strong";
  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2 rounded-lg bg-brand-soft/60 p-2">
      {choices.length > 1 && (
        <select aria-label="Person" value={userId} onChange={(ev) => setUserId(ev.target.value)} className={`${control} max-w-40`}>
          {choices.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      )}
      <input type="date" aria-label="Date" required max={today} value={date} onChange={(ev) => setDate(ev.target.value)} className={`${control} w-36`} />
      <input type="number" aria-label="Hours" required min={0.25} max={24} step={0.25} inputMode="decimal" placeholder="Hours" autoFocus
        value={h} onChange={(ev) => setH(ev.target.value)} className={`${control} w-20 tabular-nums`} />
      <input aria-label="Note" maxLength={500} placeholder="What it was spent on (optional)" value={note} onChange={(ev) => setNote(ev.target.value)} className={`${control} min-w-40 flex-1`} />
      <button type="submit" disabled={pending} className="inline-flex h-8 items-center rounded-full action-primary px-3 text-xs font-semibold disabled:opacity-50">
        {pending ? "Booking…" : "Book"}
      </button>
      {onDone && <button type="button" onClick={onDone} className="h-8 rounded-full px-2 text-xs font-semibold text-muted hover:text-strong">Cancel</button>}
      {error && <p role="alert" className="basis-full text-xs text-fail-text">{error}</p>}
    </form>
  );
}

function AddSubtask({ e, t }: { e: EngagementDetail; t: EngagementTask }) {
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState("");
  const [due, setDue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!title.trim()) return;
    startTransition(async () => {
      setError(null);
      const out = await addSubtask(e.id, t.id, { title: title.trim(), assignee: assignee || null, dueDate: due || null });
      if (out.error !== undefined) { setError(out.error); return; }
      setTitle(""); setDue("");
    });
  };
  const control = "h-8 rounded-md border border-line-control bg-card px-2 text-sm text-strong";
  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <Plus aria-hidden="true" className="size-4 text-faint" />
      <input aria-label={`New subtask of ${t.name}`} placeholder="Add a subtask…" maxLength={200} value={title} onChange={(ev) => setTitle(ev.target.value)}
        className={`${control} min-w-48 flex-1`} />
      <select aria-label="Person" value={assignee} onChange={(ev) => setAssignee(ev.target.value)} className={`${control} max-w-40 text-muted`}>
        <option value="">No one yet</option>
        {e.time_people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <input type="date" aria-label="Due date" value={due} onChange={(ev) => setDue(ev.target.value)} className={`${control} w-36 text-muted`} />
      <button type="submit" disabled={pending || !title.trim()} className="inline-flex h-8 items-center rounded-full action-primary px-3 text-xs font-semibold disabled:opacity-40">
        {pending ? "Adding…" : "Add"}
      </button>
      {error && <p role="alert" className="basis-full text-xs text-fail-text">{error}</p>}
    </form>
  );
}

// The team's notes on a task: progress, questions, blockers. Never shown to the client.
function Notes({ e, t }: { e: EngagementDetail; t: EngagementTask }) {
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!body.trim()) return;
    startTransition(async () => {
      setError(null);
      const out = await addNote(e.id, t.id, body.trim());
      if (out.error !== undefined) { setError(out.error); return; }
      setBody("");
    });
  };
  const subtitle = new Map(t.subtasks.map((s) => [s.id, s.title]));
  return (
    <div className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold text-faint">
        <MessageSquare aria-hidden="true" className="size-3.5" />Team notes <span className="font-normal">· internal, never shown to the client</span>
      </h3>
      {e.can_edit && (
        <form onSubmit={submit} className="flex flex-col gap-1.5">
          <textarea rows={2} maxLength={2000} value={body} onChange={(ev) => setBody(ev.target.value)} aria-label={`Note on ${t.name}`}
            placeholder="Progress, a question, a blocker…" className="w-full resize-none rounded-lg border border-line-control bg-card px-3 py-2 text-sm text-strong placeholder:text-faint" />
          <button type="submit" disabled={pending || !body.trim()} className="self-end inline-flex h-8 items-center rounded-full border border-line-control bg-card px-3 text-xs font-semibold text-strong hover:border-brand disabled:opacity-40">
            {pending ? "Saving…" : "Add note"}
          </button>
          {error && <p role="alert" className="text-xs text-fail-text">{error}</p>}
        </form>
      )}
      {t.notes.length === 0 ? <p className="text-sm text-faint">No notes yet.</p> : (
        <ul className="flex flex-col gap-3">
          {t.notes.map((n) => (
            <li key={n.id} className="flex gap-2">
              <Avatar name={n.author_name} size={24} />
              <div className="flex min-w-0 flex-col">
                <span className="text-xs text-faint"><span className="font-semibold text-strong">{n.author_name}</span> · {when(n.created_at, true)}{n.subtask_id && subtitle.get(n.subtask_id) ? ` · on ${subtitle.get(n.subtask_id)}` : ""}</span>
                <p className="whitespace-pre-line text-sm text-body">{n.body}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
