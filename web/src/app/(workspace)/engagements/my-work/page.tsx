import Link from "next/link";
import { Suspense } from "react";

import { EngagementTabs } from "@/components/engagement-cards";
import { MyWorkList } from "@/components/my-work-list";
import { EmptyState, ErrorNote, PageHeader, Skeleton } from "@/components/ui";
import { getMyWork, settle, type MyWork } from "@/lib/api";
import { getCurrentPersona } from "@/lib/persona";

const INTRO = "Your work across every client: subtasks given to you, and the tasks your role carries on each engagement. Change a status or log hours here.";

export default function MyWorkPage() {
  return (
    <>
      <PageHeader eyebrow="Engagements" title="My work" actions={<EngagementTabs active="mine" />}>{INTRO}</PageHeader>
      <Suspense fallback={<Skeleton lines={4} />}>
        <Mine />
      </Suspense>
    </>
  );
}

function summary(work: MyWork, today: string) {
  const subs = work.engagements.flatMap((e) => e.subtasks).filter((s) => s.status !== "done");
  const week = new Date(`${today}T00:00:00Z`);
  week.setUTCDate(week.getUTCDate() + 7);
  const weekIso = week.toISOString().slice(0, 10);
  return [
    { k: "Open subtasks", v: subs.length },
    { k: "Overdue", v: subs.filter((s) => s.due_date && s.due_date < today).length, warn: true },
    { k: "Due in 7 days", v: subs.filter((s) => s.due_date && s.due_date >= today && s.due_date <= weekIso).length },
    { k: "Tasks in progress", v: work.engagements.flatMap((e) => e.tasks).filter((t) => t.status === "in_progress").length },
  ];
}

async function Mine() {
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return <ErrorNote>API unreachable: {persona.error}</ErrorNote>;
  const me = persona.data.current;
  const res = await settle(getMyWork(me.id));
  if (!res.data) return <ErrorNote>Your work could not be loaded: {res.error}</ErrorNote>;
  const today = new Date().toISOString().slice(0, 10);
  const stats = summary(res.data, today);
  return (
    <>
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line-soft shadow-card lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.k} className="flex flex-col gap-1.5 bg-card px-6 py-5">
            <dt className="text-xs font-medium text-muted">{s.k}</dt>
            <dd className={`font-display font-bold tracking-[-0.01em] tabular-nums text-3xl ${s.warn && s.v > 0 ? "text-fail-text" : "text-strong"}`}>{s.v}</dd>
          </div>
        ))}
      </dl>
      {res.data.engagements.length === 0 ? (
        <EmptyState>
          Nothing is yours yet on a live engagement. You get work here when you are named for a role on an engagement&apos;s team, or when someone gives you a subtask.
          See the <Link href="/engagements" className="font-semibold text-brand-text hover:underline">client workspaces</Link>.
        </EmptyState>
      ) : res.data.can_edit ? (
        <MyWorkList work={res.data} me={me.id} myName={me.name} today={today} />
      ) : (
        <EmptyState>Auditors read engagements; they have no work of their own here.</EmptyState>
      )}
    </>
  );
}
