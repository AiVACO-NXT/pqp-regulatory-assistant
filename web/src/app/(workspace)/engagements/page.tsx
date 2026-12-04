import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { Gauge, HealthPill, HERO_BACKGROUND } from "@/components/engagement-ui";
import { LinkPending } from "@/components/pending";
import { EmptyState, ErrorNote, Skeleton } from "@/components/ui";
import { getEngagements, settle, type EngagementSummary } from "@/lib/api";
import { byTime, day, HEALTH, healthOf, progress, round } from "@/lib/engagements";
import { getCurrentPersona } from "@/lib/persona";

const INTRO = "The work each approved statement of work commits PQP to: its tasks and hours, and who does each role.";

export default function EngagementsPage() {
  return (
    <Suspense fallback={<><Hero /><Skeleton lines={3} /></>}>
      <Engagements />
    </Suspense>
  );
}

// The portfolio's dark band: the title, and the figures across every engagement.
function Hero({ list }: { list?: EngagementSummary[] }) {
  const live = list?.filter((e) => e.status !== "completed") ?? [];
  const allocated = live.reduce((n, e) => n + e.allocated_hours, 0);
  const used = live.reduce((n, e) => n + e.used_hours, 0);
  const attention = live.filter((e) => ["warning", "critical"].includes(healthOf(e).health)).length;
  const toName = live.reduce((n, e) => n + e.roles - e.roles_assigned, 0);
  const stats = list ? [
    { k: "Active", v: String(list.filter((e) => e.status === "active").length) },
    { k: "Hours allocated", v: `${round(allocated)} h` },
    { k: "Hours used", v: `${round(used)} h` },
    { k: "Need attention", v: String(attention), warn: attention > 0 },
    { k: "Roles to name", v: String(toName), warn: toName > 0 },
  ] : [];
  return (
    <section className="relative overflow-hidden rounded-2xl p-6 text-white sm:p-8" style={{ background: HERO_BACKGROUND }}>
      <div aria-hidden="true" className="pointer-events-none absolute -right-[8%] -top-[40%] size-[340px] rounded-full"
        style={{ background: "radial-gradient(circle, rgb(69 193 238 / 0.16) 0%, transparent 70%)" }} />
      <div className="relative flex flex-wrap items-start justify-between gap-6">
        <div className="flex max-w-xl flex-col gap-1.5">
          <h1 className="text-white">Engagements</h1>
          <p className="text-sm text-nav-muted">{INTRO}</p>
        </div>
        {stats.length > 0 && (
          <dl className="flex flex-wrap gap-x-7 gap-y-3">
            {stats.map((s) => (
              <div key={s.k} className="flex flex-col gap-0.5">
                <dt className="text-xs font-medium text-nav-muted">{s.k}</dt>
                <dd className={`text-2xl font-semibold leading-tight tabular-nums ${s.warn ? "text-[#fdba74]" : "text-white"}`}>{s.v}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </section>
  );
}

async function Engagements() {
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return <ErrorNote>API unreachable: {persona.error}</ErrorNote>;
  const list = await settle(getEngagements(persona.data.current.id));
  if (!list.data) return <><Hero /><ErrorNote>Engagements could not be loaded: {list.error}</ErrorNote></>;
  return (
    <>
      <Hero list={list.data} />
      {list.data.length === 0 ? (
        <EmptyState>
          No engagements yet. Open an approved statement of work in <Link href="/drafts" className="font-semibold text-brand-text hover:underline">Drafts</Link> and start its engagement.
        </EmptyState>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-4">
          {list.data.map((e) => <EngagementCard key={e.id} e={e} />)}
        </div>
      )}
    </>
  );
}

function EngagementCard({ e }: { e: EngagementSummary }) {
  const { health, label } = healthOf(e);
  const pct = progress(e);
  const toName = e.roles - e.roles_assigned;
  return (
    <Link href={`/engagements/${e.id}`}
      className="group relative flex items-center gap-4 overflow-hidden rounded-card border border-line bg-card py-5 pl-6 pr-5 shadow-card transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift">
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1" style={{ background: HEALTH[health].color }} />
      <LinkPending />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="text-xs font-semibold text-faint">{e.sample ? "Sample" : e.sow_number} · {e.client_name}</p>
        <p className="text-base font-semibold leading-snug text-strong">{e.title}</p>
        <div className="flex flex-wrap items-center gap-2">
          <HealthPill health={health} label={label} />
          {toName > 0 && <span className="text-xs font-medium text-wait-text">{toName} role{toName === 1 ? "" : "s"} to name</span>}
        </div>
        <p className="text-xs text-muted">{day(e.start_date)} to {day(e.end_date)}</p>
        <p className="text-xs text-muted">
          {e.tasks_done} of {e.tasks} tasks done · {round(byTime(e) ? e.used_hours : e.done_hours)} of {round(e.allocated_hours)} h {byTime(e) ? "used" : "finished"}
        </p>
        <span className="flex items-center gap-1 text-xs font-semibold text-brand-text opacity-0 transition-opacity group-hover:opacity-100">
          Open <ArrowRight aria-hidden="true" className="size-3.5" />
        </span>
      </div>
      <Gauge value={pct} health={health} size={92} stroke={9}>
        <span className="text-lg font-semibold leading-none text-strong tabular-nums">{pct}%</span>
        <span className="mt-0.5 text-xs text-faint">{byTime(e) ? "used" : "done"}</span>
      </Gauge>
    </Link>
  );
}
