"use client";

import { Clock } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";

import { changeSubtask, setTaskStatus } from "@/app/engagement-actions";
import { HoursBar } from "@/components/client-view";
import { QuickLog } from "@/components/engagement-board";
import { TONE_PILL } from "@/components/ui";
import type { MyWork, TaskStatus } from "@/lib/api";
import { day, round, TASK_STATUS } from "@/lib/engagements";

type Engagement = MyWork["engagements"][number];

const statusClass = (s: TaskStatus) => {
  const tone = TASK_STATUS[s].tone;
  return tone === "neutral" ? "bg-sunken text-muted" : TONE_PILL[tone];
};

// The person's own work, client by client: subtasks given to them first, then the tasks their roles carry.
export function MyWorkList({ work, me, myName, today }: { work: MyWork; me: string; myName: string; today: string }) {
  const [showDone, setShowDone] = useState(false);
  const byClient = new Map<string, { name: string; engagements: Engagement[] }>();
  for (const e of work.engagements) {
    const c = byClient.get(e.client) ?? { name: e.client_name, engagements: [] };
    c.engagements.push(e);
    byClient.set(e.client, c);
  }
  return (
    <div className="flex flex-col gap-6">
      <label className="flex items-center gap-2 self-end text-sm text-muted">
        <input type="checkbox" checked={showDone} onChange={(ev) => setShowDone(ev.target.checked)} className="size-4" />
        Show done
      </label>
      {[...byClient.entries()].map(([client, c]) => (
        <section key={client} className="flex flex-col gap-3">
          <h2 className="flex items-baseline gap-3">
            <Link href={`/engagements/clients/${encodeURIComponent(client)}`} className="hover:underline">{c.name}</Link>
          </h2>
          {c.engagements.map((e) => <EngagementWork key={e.id} e={e} me={me} myName={myName} today={today} showDone={showDone} />)}
        </section>
      ))}
    </div>
  );
}

function EngagementWork({ e, me, myName, today, showDone }: { e: Engagement; me: string; myName: string; today: string; showDone: boolean }) {
  const subtasks = e.subtasks.filter((s) => showDone || s.status !== "done");
  const tasks = e.tasks.filter((t) => showDone || t.status !== "done");
  if (!subtasks.length && !tasks.length) {
    return (
      <div className="rounded-card border border-line bg-card px-6 py-4 text-sm text-faint shadow-card">
        <Link href={`/engagements/${e.id}`} className="font-semibold text-brand-text hover:underline">{e.title}</Link>: everything of yours is done.
      </div>
    );
  }
  return (
    <div className="overflow-hidden rounded-card border border-line bg-card shadow-card">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line-soft bg-page px-6 py-3">
        <Link href={`/engagements/${e.id}`} className="font-semibold text-strong hover:underline">{e.title}</Link>
        <span className="text-xs text-faint">{e.sample ? "Sample" : e.sow_number}</span>
      </div>
      {subtasks.length > 0 && (
        <>
          <h3 className="px-6 pb-1 pt-3 text-xs font-semibold text-faint">Subtasks given to you</h3>
          <ul className="divide-y divide-line-soft">
            {subtasks.map((s) => <SubtaskLine key={s.id} e={e} s={s} me={me} myName={myName} today={today} />)}
          </ul>
        </>
      )}
      {tasks.length > 0 && (
        <>
          <h3 className="border-t border-line-soft px-6 pb-1 pt-3 text-xs font-semibold text-faint">Tasks your role carries</h3>
          <ul className="divide-y divide-line-soft">
            {tasks.map((t) => <TaskLine key={t.id} e={e} t={t} me={me} myName={myName} today={today} />)}
          </ul>
        </>
      )}
    </div>
  );
}

function SubtaskLine({ e, s, me, myName, today }: { e: Engagement; s: Engagement["subtasks"][number]; me: string; myName: string; today: string }) {
  const [logging, setLogging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const late = s.due_date && s.due_date < today && s.status !== "done";
  const change = (status: TaskStatus) => new Promise<boolean>((resolve) => startTransition(async () => {
    setError(null);
    const out = await changeSubtask(e.id, s.id, { status });
    if (out.error !== undefined) setError(out.error);
    resolve(out.error === undefined);
  }));
  return (
    <li className="flex flex-col gap-2 px-6 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <StatusSelect value={s.status} label={s.title} disabled={pending} onChange={change} />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className={`font-medium ${s.status === "done" ? "text-faint line-through" : "text-strong"}`}>{s.title}</span>
          <span className="text-xs text-faint">Task {s.task_number} · {s.task_name}</span>
        </div>
        <span className={`text-xs ${late ? "font-semibold text-fail-text" : "text-muted"}`}>{s.due_date ? `${late ? "Overdue: " : "Due "}${day(s.due_date)}` : "No due date"}</span>
        <span className="w-14 text-right text-xs font-semibold tabular-nums text-muted">{round(s.used_hours)} h</span>
        <LogButton onClick={() => setLogging(!logging)} />
      </div>
      {logging && <QuickLog engagementId={e.id} people={[{ id: me, name: myName }]} taskId={s.task_id} subtaskId={s.id} me={me} today={today} onDone={() => setLogging(false)} />}
      {error && <p role="alert" className="text-xs text-fail-text">{error}</p>}
    </li>
  );
}

function TaskLine({ e, t, me, myName, today }: { e: Engagement; t: Engagement["tasks"][number]; me: string; myName: string; today: string }) {
  const [logging, setLogging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const change = (status: TaskStatus) => new Promise<boolean>((resolve) => startTransition(async () => {
    setError(null);
    const out = await setTaskStatus(e.id, t.id, status);
    if (out.error !== undefined) setError(out.error);
    resolve(out.error === undefined);
  }));
  return (
    <li className="flex flex-col gap-2 px-6 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <StatusSelect value={t.status} label={t.name} disabled={pending} onChange={change} />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className={`font-medium ${t.status === "done" ? "text-faint" : "text-strong"}`}><span className="text-xs font-semibold text-ink-line">Task {t.number} </span>{t.name}</span>
          <span className="text-xs text-faint">{t.phase} · as {t.as_role}{t.deliverable && ` · ${t.deliverable}`}</span>
        </div>
        <span className="w-32"><HoursBar used={t.used_hours} allocated={t.allocated_hours} /></span>
        <LogButton onClick={() => setLogging(!logging)} />
      </div>
      {logging && <QuickLog engagementId={e.id} people={[{ id: me, name: myName }]} taskId={t.id} me={me} today={today} onDone={() => setLogging(false)} />}
      {error && <p role="alert" className="text-xs text-fail-text">{error}</p>}
    </li>
  );
}

// A status changed in place: shown at once, put back if the change is refused.
function StatusSelect({ value, label, disabled, onChange }: {
  value: TaskStatus; label: string; disabled: boolean; onChange: (s: TaskStatus) => Promise<boolean>;
}) {
  const [shown, setShown] = useState(value);
  return (
    <select aria-label={`Status of ${label}`} value={shown} disabled={disabled}
      onChange={async (ev) => { const next = ev.target.value as TaskStatus; setShown(next); if (!(await onChange(next))) setShown(value); }}
      className={`h-7 w-32 cursor-pointer rounded-full border-0 py-0 pl-2.5 pr-7 text-xs font-semibold disabled:opacity-60 ${statusClass(shown)}`}>
      {(Object.keys(TASK_STATUS) as TaskStatus[]).map((k) => <option key={k} value={k}>{TASK_STATUS[k].label}</option>)}
    </select>
  );
}

function LogButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex h-8 items-center gap-1 rounded-full border border-line-control px-3 text-xs font-semibold text-strong hover:border-brand hover:bg-brand-soft">
      <Clock aria-hidden="true" className="size-3.5" />Log hours
    </button>
  );
}
