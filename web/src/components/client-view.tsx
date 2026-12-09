import { ArrowUpRight, CalendarClock, Megaphone } from "lucide-react";
import Link from "next/link";

import { Avatar, Gauge, HealthPill, HERO_BACKGROUND, MilestoneTrack } from "@/components/engagement-ui";
import { DisclosureSummary } from "@/components/icons";
import { when } from "@/components/library-ui";
import type { ClientEngagement, ClientView } from "@/lib/api";
import { ACTION, byTime, day, healthOf, hours, NEARING, progress, round, TASK_STATUS } from "@/lib/engagements";
import { Pill } from "@/components/ui";

type Engagement = ClientEngagement;

// The top of the client's overview: who they are with PQP and the hours across their live engagements.
export function ClientHero({ clientName, contactName, engagements, unread }: {
  clientName: string; contactName?: string | null; engagements: Pick<Engagement, "status" | "allocated_hours" | "used_hours">[]; unread?: number;
}) {
  const live = engagements.filter((e) => e.status !== "completed");
  const allocated = live.reduce((n, e) => n + e.allocated_hours, 0);
  const used = live.reduce((n, e) => n + e.used_hours, 0);
  const stats = [
    { k: "Live engagements", v: String(live.length) },
    { k: "Hours agreed", v: `${round(allocated)} h` },
    { k: "Hours used", v: `${round(used)} h` },
    ...(unread !== undefined ? [{ k: "New reports", v: String(unread) }] : []),
  ];
  return (
    <section className="relative overflow-hidden rounded-2xl p-6 text-white sm:p-8" style={{ background: HERO_BACKGROUND }}>
      <div className="relative flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="text-xs font-bold uppercase tracking-wider text-nav-muted">Your work with PQP</p>
          <h1 className="text-white">{contactName ? `Welcome, ${contactName.split(/\s+/)[0]}` : clientName}</h1>
          <p className="text-sm text-nav-muted">{contactName ? `${clientName} · progress, hours and reports on every engagement` : "Progress, hours and reports on every engagement"}</p>
        </div>
        <dl className="flex flex-wrap gap-x-8 gap-y-3">
          {stats.map((s) => (
            <div key={s.k} className="flex flex-col gap-0.5">
              <dt className="text-xs font-medium text-nav-muted">{s.k}</dt>
              <dd className="font-display text-2xl font-bold leading-tight tracking-[-0.01em] text-white tabular-nums">{s.v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

// What PQP's people see when they preview the client area: the overview's hero and every engagement in full.
export function ClientViewBody({ view }: { view: ClientView }) {
  const list = view.engagements ?? [];
  return (
    <div className="flex flex-col gap-6">
      <ClientHero clientName={view.client_name} engagements={list} />
      {list.length === 0 && <p className="text-sm text-muted">No engagements to show yet.</p>}
      {list.map((e) => <EngagementView key={e.id} e={e} />)}
    </div>
  );
}

// One engagement on the client's overview: where it stands, its hours and what comes next, opening its page.
export function ClientEngagementCard({ e, href }: { e: Engagement; href: string }) {
  const { health, label } = healthOf(e);
  const pct = progress(e);
  const next = e.phases.flatMap((p) => p.tasks.map((t) => ({ ...t, phase: p }))).find((t) => t.status !== "done" && t.deliverable);
  const [latest] = e.updates;
  const bar = health === "critical" ? "bg-fail-text" : health === "warning" ? "bg-wait-text" : health === "complete" ? "bg-ok-text" : "bg-brand";
  return (
    <Link href={href} className="group flex flex-col gap-4 rounded-card border border-line bg-card p-5 shadow-card hover:border-brand/40 hover:shadow-lift motion-safe:transition-shadow">
      <div className="flex items-start justify-between gap-3">
        <HealthPill health={health} label={label} />
        <ArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-faint group-hover:text-brand-text" />
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="text-base leading-snug group-hover:text-brand-text">{e.title}</h3>
        <p className="text-xs text-faint">{day(e.start_date)} to {day(e.end_date)} · {e.tasks_done} of {e.tasks} tasks done</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="flex items-baseline justify-between text-xs">
          <span className="text-muted">{byTime(e) ? "Hours used" : "Hours finished"}</span>
          <span className="tabular-nums text-muted"><span className="font-semibold text-strong">{round(byTime(e) ? e.used_hours : e.done_hours)}</span> of {hours(e.allocated_hours)} · {pct}%</span>
        </span>
        <span className="h-1.5 overflow-hidden rounded-full bg-sunken" aria-hidden="true">
          <span className={`block h-full rounded-full ${bar}`} style={{ width: `${Math.min(100, pct)}%` }} />
        </span>
      </div>
      <div className="mt-auto flex flex-col gap-2 border-t border-line-soft pt-3 text-xs">
        {next ? (
          <p className="flex gap-2 text-body"><CalendarClock aria-hidden="true" className="mt-px size-3.5 shrink-0 text-brand-text" /><span><span className="font-semibold text-strong">Next:</span> {next.deliverable}{next.phase.end && <span className="text-faint">, by {day(next.phase.end)}</span>}</span></p>
        ) : <p className="flex gap-2 text-faint"><CalendarClock aria-hidden="true" className="mt-px size-3.5 shrink-0" />{e.status === "completed" ? "All delivered." : "Nothing outstanding."}</p>}
        {latest && <p className="flex gap-2 text-body"><Megaphone aria-hidden="true" className="mt-px size-3.5 shrink-0 text-brand-text" /><span className="line-clamp-2">{latest.body}</span></p>}
      </div>
    </Link>
  );
}

export function EngagementView({ e }: { e: Engagement }) {
  const { health, label } = healthOf(e);
  const pct = progress(e);
  const tasks = e.phases.flatMap((p) => p.tasks.map((t) => ({ ...t, phase: p })));
  const next = tasks.filter((t) => t.status !== "done" && t.deliverable).slice(0, 3);
  const [latest, ...older] = e.updates;
  // one entry per person, with every role they hold on the engagement
  const team = [...e.team.reduce((m, x) => m.set(x.user_name, [...(m.get(x.user_name) ?? []), x.role_name]), new Map<string, string[]>())];
  const phases = <Phases e={e} />;
  return (
    <article className="flex flex-col overflow-hidden rounded-card border border-line bg-card shadow-card">
      <div className="flex flex-wrap items-start gap-x-10 gap-y-6 p-6">
        <Gauge value={pct} health={health} size={170} stroke={12}>
          <span className="font-display font-bold tracking-[-0.01em] tabular-nums text-3xl leading-none text-strong">{round(byTime(e) ? e.used_hours : e.done_hours)}</span>
          <span className="mt-1 text-sm font-medium text-body">{byTime(e) ? "hours used" : "hours finished"}</span>
          <span className="text-xs text-faint">of {hours(e.allocated_hours)} · {pct}%</span>
        </Gauge>
        <div className="flex min-w-[16rem] flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <HealthPill health={health} label={label} />
            {e.sample && <Pill tone="neutral">Sample</Pill>}
            {e.sow_number && <span className="text-xs font-semibold text-faint">{e.sow_number}</span>}
          </div>
          <h2 className="text-xl">{e.title}</h2>
          <p className="text-sm text-body">{day(e.start_date)} to {day(e.end_date)} · {e.tasks_done} of {e.tasks} tasks done, {e.tasks_in_progress} under way</p>
          <p className="max-w-md text-xs leading-relaxed text-faint">
            {byTime(e)
              ? `Hours used against the hours agreed in the statement of work. Nearing the limit at ${NEARING}%, action needed at ${ACTION}%.`
              : "Hours of finished tasks against the hours agreed in the statement of work."}
          </p>
          {team.length > 0 && (
            <ul className="mt-1 flex flex-wrap gap-3">
              {team.map(([name, roles]) => (
                <li key={name} className="flex items-center gap-2">
                  <Avatar name={name} size={28} />
                  <span className="flex flex-col leading-tight">
                    <span className="text-xs font-semibold text-strong">{name}</span>
                    <span className="text-xs text-faint">{roles.join(", ")}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="grid gap-px border-t border-line bg-line-soft lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3 bg-card p-6">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-strong"><Megaphone aria-hidden="true" className="size-4 text-brand-text" />Latest update</h3>
          {latest ? (
            <div className="flex flex-col gap-1">
              <p className="text-xs text-faint">{when(latest.created_at)} · {latest.author_name}{latest.author_title && `, ${latest.author_title.split(",")[0]}`}</p>
              <p className="whitespace-pre-line text-sm leading-relaxed text-body">{latest.body}</p>
            </div>
          ) : <p className="text-sm text-faint">No update yet.</p>}
          {older.length > 0 && (
            <details className="group">
              <DisclosureSummary className="text-xs font-semibold text-brand-text">Earlier updates ({older.length})</DisclosureSummary>
              <ul className="mt-2 flex flex-col gap-3">
                {older.map((u) => (
                  <li key={u.id} className="flex flex-col gap-0.5 border-l-2 border-line pl-3">
                    <span className="text-xs text-faint">{when(u.created_at)} · {u.author_name}</span>
                    <p className="whitespace-pre-line text-sm text-body">{u.body}</p>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
        <div className="flex flex-col gap-3 bg-card p-6">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-strong"><CalendarClock aria-hidden="true" className="size-4 text-brand-text" />Coming next</h3>
          {next.length === 0 ? <p className="text-sm text-faint">{e.status === "completed" ? "All delivered." : "Nothing outstanding."}</p> : (
            <ul className="flex flex-col gap-2.5">
              {next.map((t) => (
                <li key={t.id} className="flex flex-col gap-0.5">
                  <span className="text-sm font-semibold text-strong">{t.deliverable}</span>
                  <span className="text-xs text-faint">{t.name} · {t.phase.name}{t.phase.end && `, by ${day(t.phase.end)}`}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {e.status === "completed" ? (
        <details className="group border-t border-line">
          <DisclosureSummary className="px-6 py-3 text-sm font-semibold text-brand-text">Show the {e.tasks} tasks</DisclosureSummary>
          {phases}
        </details>
      ) : <div className="border-t border-line">{phases}</div>}
    </article>
  );
}

// Each phase with its milestone track, and each task with its deliverable, status and hours.
function Phases({ e }: { e: Engagement }) {
  return (
    <>
        {e.phases.map((p) => (
          <div key={p.id} className="border-b border-line-soft last:border-b-0">
            <div className="flex flex-col gap-2 bg-page px-6 py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className="font-semibold text-strong">{p.name}</span>
                {p.start && <span className="text-xs text-faint">{day(p.start)} to {day(p.end)}</span>}
                <span className="ml-auto text-xs font-semibold tabular-nums text-muted">
                  <span className={p.used_hours > p.allocated_hours ? "text-fail-text" : "text-strong"}>{round(p.used_hours)}</span> of {hours(p.allocated_hours)}
                </span>
              </div>
              <MilestoneTrack tasks={p.tasks} />
            </div>
            <table className="w-full text-left text-sm">
              <thead className="sr-only"><tr><th>Task</th><th>Status</th><th>Hours</th></tr></thead>
              <tbody className="divide-y divide-line-soft">
                {p.tasks.map((t) => (
                  <tr key={t.id}>
                    <td className="px-6 py-3 align-top">
                      <span className="block font-medium text-strong">{t.name}</span>
                      {t.deliverable && <span className="block text-xs text-faint">Deliverable: {t.deliverable}</span>}
                    </td>
                    <td className="w-32 px-2 py-3 align-top"><Pill tone={TASK_STATUS[t.status].tone}>{TASK_STATUS[t.status].label}</Pill></td>
                    <td className="w-40 px-6 py-3 align-top"><HoursBar used={t.used_hours} allocated={t.allocated_hours} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </>
  );
}

// Hours used against hours agreed, as a figure and a thin bar: amber when nearing, red once over.
export function HoursBar({ used, allocated }: { used: number; allocated: number }) {
  const pct = allocated ? (used / allocated) * 100 : used ? 100 : 0;
  const tone = pct > 100 ? "bg-fail-text" : pct >= NEARING ? "bg-wait-text" : "bg-brand";
  return (
    <span className="flex flex-col items-end gap-1" title={`${round(used)} of ${round(allocated)} hours used`}>
      <span className="text-xs tabular-nums text-muted">
        <span className={`font-semibold ${pct > 100 ? "text-fail-text" : "text-strong"}`}>{round(used)}</span> / {round(allocated)} h
      </span>
      <span className="h-1 w-full overflow-hidden rounded-full bg-sunken">
        <span className={`block h-full rounded-full ${tone}`} style={{ width: `${Math.min(100, pct)}%` }} />
      </span>
    </span>
  );
}
