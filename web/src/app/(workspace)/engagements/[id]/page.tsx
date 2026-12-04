import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { EngagementStatusControl, TaskStatusSelect, TeamPicker } from "@/components/engagement-controls";
import { Avatar, Gauge, HealthPill, MilestoneTrack } from "@/components/engagement-ui";
import { DisclosureSummary } from "@/components/icons";
import { when } from "@/components/library-ui";
import { Code, ErrorNote, Pill, Skeleton } from "@/components/ui";
import { getEngagement, settle, type EngagementDetail } from "@/lib/api";
import { day, ENGAGEMENT_STATUS, healthOf, hours, progress, round, TASK_STATUS } from "@/lib/engagements";
import { getCurrentPersona } from "@/lib/persona";

export default function EngagementPage(props: PageProps<"/engagements/[id]">) {
  return (
    <Suspense fallback={<Skeleton lines={6} />}>
      <Engagement params={props.params} />
    </Suspense>
  );
}

async function Engagement({ params }: { params: PageProps<"/engagements/[id]">["params"] }) {
  const { id } = await params;
  const eid = Number(id);
  if (!Number.isInteger(eid) || eid < 1) notFound();
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return <ErrorNote>API unreachable: {persona.error}</ErrorNote>;
  const res = await settle(getEngagement(persona.data.current.id, eid));
  if (!res.data) {
    if (res.error?.includes("404")) notFound();
    return <ErrorNote>The engagement could not be loaded: {res.error}</ErrorNote>;
  }
  const e = res.data;
  return (
    <>
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs font-medium text-faint">
        <Link href="/engagements" className="text-brand-text hover:underline">Engagements</Link>
        <span aria-hidden="true">/</span>
        <span>{e.client_name}</span>
      </nav>
      <Overview e={e} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Tasks e={e} />
        <Team e={e} />
      </div>
    </>
  );
}

// The engagement at a glance: the gauge, where it stands, and the facts beside it.
function Overview({ e }: { e: EngagementDetail }) {
  const { health, label } = healthOf(e);
  const pct = progress(e);
  const facts: [string, React.ReactNode, string?][] = [
    ["Client", e.client_name],
    ["Statement of work", e.sow_seq !== null
      ? <Link href={`/drafts/${e.sow_seq}`} className="text-brand-text hover:underline"><Code>{e.sow_number}</Code> version {e.sow_version}</Link>
      : "None: a sample for demonstrations"],
    ["Dates", `${day(e.start_date)} to ${day(e.end_date)}`, `${e.phases.length} phases`],
    ["Hours allocated", hours(e.allocated_hours), e.sample ? "From the template's sample estimate" : "From the approved statement of work"],
    ["Started by", e.created_by_name],
  ];
  return (
    <section className="flex flex-wrap items-start gap-x-10 gap-y-6 rounded-card border border-line bg-card p-6 shadow-card">
      <Gauge value={pct} health={health}>
        <span className="text-4xl font-semibold leading-none text-strong tabular-nums">{round(e.done_hours)}</span>
        <span className="mt-1 text-sm font-medium text-body">hours finished</span>
        <span className="text-xs text-faint">of {hours(e.allocated_hours)} · {pct}%</span>
      </Gauge>
      <div className="flex min-w-[16rem] flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <HealthPill health={health} label={label} />
          {/* the status switch shows the status to those who can change it; the health label covers on hold and completed */}
          {e.status === "active" && !e.can_edit && <Pill tone={ENGAGEMENT_STATUS[e.status].tone}>{ENGAGEMENT_STATUS[e.status].label}</Pill>}
          {e.sample && <Pill tone="neutral">Sample</Pill>}
        </div>
        <h1>{e.title}</h1>
        <p className="text-sm text-body">{e.tasks_done} of {e.tasks} tasks done, {e.tasks_in_progress} under way.</p>
        <p className="max-w-md text-xs leading-relaxed text-faint">
          Progress counts the hours of finished tasks against the hours the statement of work allocates. Once time is logged, it shows the hours used instead.
        </p>
        <StatusNote e={e} />
        {e.can_edit && <EngagementStatusControl engagementId={e.id} status={e.status} openTasks={e.tasks - e.tasks_done} />}
      </div>
      <dl className="flex min-w-[14rem] flex-col gap-3">
        {facts.map(([k, v, small]) => (
          <div key={k} className="flex flex-col gap-0.5">
            <dt className="text-xs font-semibold text-faint">{k}</dt>
            <dd className="text-sm font-semibold text-strong">{v}{small && <span className="block text-xs font-normal text-faint">{small}</span>}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// Why the engagement is where it is: who last changed its status, when, and the reason they gave.
const CHANGE_VERB = { active: "Resumed", on_hold: "Put on hold", completed: "Completed" } as const;

function StatusNote({ e }: { e: EngagementDetail }) {
  const allDone = e.status === "active" && e.tasks > 0 && e.tasks_done === e.tasks;
  return (
    <>
      {e.status_changed_at && (
        <p className={`max-w-md rounded-lg px-3 py-2 text-sm ${e.status === "on_hold" ? "bg-wait-bg text-wait-text" : e.status === "completed" ? "bg-ok-bg text-ok-text" : "bg-sunken text-body"}`}>
          <span className="font-semibold">
            {e.status === "active" && e.status_reason ? "Reopened" : CHANGE_VERB[e.status]} by {e.status_changed_by_name} on {when(e.status_changed_at)}
          </span>
          {e.status_reason && <>: {e.status_reason}</>}
        </p>
      )}
      {allDone && e.can_edit && (
        <p className="max-w-md text-sm font-medium text-ok-text">Every task is done. Complete the engagement when the client has accepted the work.</p>
      )}
    </>
  );
}

// Every task, phase by phase, each phase with its track of tasks done, under way and to come.
function Tasks({ e }: { e: EngagementDetail }) {
  const editable = e.can_edit && e.status === "active";
  // tasks are numbered through the whole plan: each phase starts after the tasks of the phases before it
  const firsts = e.phases.map((_, i) => e.phases.slice(0, i).reduce((sum, p) => sum + p.tasks.length, 1));
  return (
    <section className="rounded-card border border-line bg-card shadow-card">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-6 pb-4 pt-6">
        <h2>Tasks</h2>
        <span className="border-l border-line pl-3 text-xs font-medium text-faint">{e.tasks_done} of {e.tasks} done</span>
        {e.can_edit && e.status !== "active" && (
          <span className="text-xs text-faint">{e.status === "on_hold" ? "Resume the engagement to change its tasks." : "Reopen the engagement to change its tasks."}</span>
        )}
      </div>
      {e.phases.map((p, pi) => (
        <div key={p.id} className="border-t border-line-soft">
          <div className="flex flex-col gap-2 bg-page px-6 py-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="font-semibold text-strong">{p.name}</span>
              {p.start && <span className="text-xs text-faint">{day(p.start)} to {day(p.end)}</span>}
              <span className="ml-auto text-xs font-semibold text-muted tabular-nums">{hours(p.allocated_hours)}</span>
            </div>
            <MilestoneTrack tasks={p.tasks} />
          </div>
          <ul className="divide-y divide-line-soft">
            {p.tasks.map((t, ti) => {
              const status = TASK_STATUS[t.status];
              return (
                <li key={t.id} className="flex items-start justify-between gap-4 px-6 py-4">
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="text-xs font-semibold text-ink-line">Task {firsts[pi] + ti}</span>
                    <span className="font-semibold text-strong">{t.name}</span>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
                      {editable ? <TaskStatusSelect engagementId={e.id} task={t} /> : <Pill tone={status.tone}>{status.label}</Pill>}
                      {t.deliverable ? <span>Deliverable: {t.deliverable}</span> : <span className="text-faint">No separate deliverable</span>}
                    </span>
                    {t.status_changed_at && (
                      <span className="text-xs text-faint">{TASK_STATUS[t.status].label} · {t.status_changed_by_name}, {when(t.status_changed_at)}</span>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="block text-lg font-semibold leading-none text-strong tabular-nums">{round(t.allocated_hours)}</span>
                    <span className="text-xs text-faint">hours</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

// Who does the work: one row per role, with the person's initials, and a way to change them.
function Team({ e }: { e: EngagementDetail }) {
  const toName = e.roles - e.roles_assigned;
  return (
    <section className="flex flex-col gap-4 rounded-card border border-line bg-card p-6 shadow-card lg:sticky lg:top-6">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2>Team</h2>
        <span className={`border-l border-line pl-3 text-xs font-medium ${toName ? "text-wait-text" : "text-faint"}`}>
          {toName ? `${toName} role${toName === 1 ? "" : "s"} to name` : "Every role named"}
        </span>
      </div>
      <ul className="flex flex-col gap-3">
        {e.team.map((m) => (
          <li key={m.role_code} className="flex items-center gap-3">
            <Avatar name={m.user_name} />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className={`text-sm font-semibold ${m.user_name ? "text-strong" : "text-faint"}`}>{m.user_name ?? "Not assigned yet"}</span>
              <span className="text-xs text-faint">{m.role_name}</span>
            </div>
            <span className="text-xs font-semibold text-muted tabular-nums">{hours(m.allocated_hours)}</span>
          </li>
        ))}
      </ul>
      {e.can_edit && (
        <details className="group rounded-lg border border-line">
          <DisclosureSummary className="px-4 py-3 text-sm font-semibold text-strong">Change the team</DisclosureSummary>
          <div className="flex flex-col gap-3 border-t border-line px-4 py-3">
            {e.team.map((m) => (
              <label key={m.role_code} className="flex flex-col gap-1 text-xs font-medium text-muted">
                {m.role_name} ({m.role_code})
                <TeamPicker engagementId={e.id} roleCode={m.role_code} roleName={m.role_name} userId={m.user_id} people={e.people} />
              </label>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
