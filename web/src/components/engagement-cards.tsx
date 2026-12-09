import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { Gauge, HealthPill, HERO_BACKGROUND } from "@/components/engagement-ui";
import { LinkPending } from "@/components/pending";
import type { SearchClient, SearchEngagement } from "@/components/engagement-search";
import type { EngagementSummary, WorkspaceSummary } from "@/lib/api";
import { byTime, day, HEALTH, healthOf, progress, round, type Health } from "@/lib/engagements";

// The dark band at the top of the engagement pages: a title, a line under it, and figures across the engagements.
export function EngagementHero({ title, intro, list, eyebrow, children }: {
  title: string; intro: string; list?: EngagementSummary[]; eyebrow?: React.ReactNode; children?: React.ReactNode;
}) {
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
    // only the glow is clipped, so the workspace switcher's list can open below the band
    <section className="relative z-10 rounded-2xl p-6 text-white sm:p-8" style={{ background: HERO_BACKGROUND }}>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
        <div className="absolute -right-[8%] -top-[40%] size-[340px] rounded-full"
          style={{ background: "radial-gradient(circle, rgb(69 193 238 / 0.16) 0%, transparent 70%)" }} />
      </div>
      <div className="relative flex flex-wrap items-start justify-between gap-6">
        <div className="flex max-w-xl flex-col gap-1.5">
          {eyebrow && <div className="text-xs font-semibold text-nav-muted">{eyebrow}</div>}
          <h1 className="text-white">{title}</h1>
          <p className="text-sm text-nav-muted">{intro}</p>
          {children}
        </div>
        {stats.length > 0 && (
          <dl className="flex flex-wrap gap-x-7 gap-y-3">
            {stats.map((s) => (
              <div key={s.k} className="flex flex-col gap-0.5">
                <dt className="text-xs font-medium text-nav-muted">{s.k}</dt>
                <dd className={`font-display font-bold tracking-[-0.01em] tabular-nums text-2xl leading-tight ${s.warn ? "text-[#fdba74]" : "text-white"}`}>{s.v}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </section>
  );
}

export function EngagementCard({ e }: { e: EngagementSummary }) {
  const { health, label } = healthOf(e);
  const pct = progress(e);
  const toName = e.roles - e.roles_assigned;
  return (
    <Link href={`/engagements/${e.id}`}
      className="group relative flex items-center gap-4 overflow-hidden rounded-card border border-line bg-card py-5 pl-6 pr-5 shadow-card transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift">
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1" style={{ background: HEALTH[health].color }} />
      <LinkPending />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="text-xs font-semibold text-faint">{e.sample ? "Sample" : e.sow_number}</p>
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

// The order health labels are worst-first in, for a workspace's summary.
const WORST: Health[] = ["critical", "warning", "healthy", "idle", "complete"];

// A workspace's health: the worst among its live engagements (or among all, once every one is completed).
export function workspaceHealth(w: WorkspaceSummary): Health {
  const live = w.engagements.filter((e) => e.status !== "completed");
  const healths = (live.length ? live : w.engagements).map((e) => healthOf(e).health);
  return WORST.find((h) => healths.includes(h)) ?? "idle";
}

// What the search palette offers: every client workspace and every engagement in them.
export function searchData(list: WorkspaceSummary[]): { clients: SearchClient[]; engagements: SearchEngagement[] } {
  return {
    clients: list.map((w) => {
      const live = w.engagements.filter((e) => e.status !== "completed");
      return {
        client: w.client, name: w.client_name, health: workspaceHealth(w), open: live.length,
        completed: w.engagements.length - live.length, used: live.reduce((n, e) => n + e.used_hours, 0),
        allocated: live.reduce((n, e) => n + e.allocated_hours, 0), isMember: w.is_member,
      };
    }),
    engagements: list.flatMap((w) => w.engagements.map((e) => {
      const h = healthOf(e);
      return { id: e.id, title: e.title, client: w.client, clientName: w.client_name, health: h.health, label: h.label,
               pct: progress(e), ref: e.sample ? "Sample" : e.sow_number };
    })),
  };
}

// The portfolio's figures in one quiet strip: live work, hours against plan, what needs attention, roles to name.
export function PortfolioStats({ list }: { list: EngagementSummary[] }) {
  const live = list.filter((e) => e.status !== "completed");
  const active = list.filter((e) => e.status === "active").length;
  const allocated = live.reduce((n, e) => n + e.allocated_hours, 0);
  const used = live.reduce((n, e) => n + e.used_hours, 0);
  const pct = allocated ? Math.round((used / allocated) * 100) : 0;
  const attention = live.filter((e) => ["warning", "critical"].includes(healthOf(e).health)).length;
  const toName = live.reduce((n, e) => n + e.roles - e.roles_assigned, 0);
  const tile = "flex flex-col gap-1.5 bg-card px-6 py-5";
  return (
    <section aria-label="Portfolio figures" className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line-soft shadow-card lg:grid-cols-4">
      <div className={tile}>
        <span className="text-xs font-medium text-muted">Active engagements</span>
        <span className="font-display font-bold tracking-[-0.01em] tabular-nums text-3xl text-strong">{active}</span>
        <span className="text-xs text-faint">{live.length - active ? `${live.length - active} on hold · ` : ""}{list.length - live.length} completed</span>
      </div>
      <div className={tile}>
        <span className="text-xs font-medium text-muted">Hours used on live work</span>
        <span className="font-display font-bold tracking-[-0.01em] tabular-nums text-3xl text-strong">{round(used)}<span className="text-base font-medium text-faint"> / {round(allocated)} h</span></span>
        <span className="mt-1 h-1.5 overflow-hidden rounded-full bg-sunken">
          <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.min(100, pct)}%` }} />
        </span>
      </div>
      <div className={tile}>
        <span className="text-xs font-medium text-muted">Need attention</span>
        <span className={`flex items-center gap-2 font-display font-bold tracking-[-0.01em] tabular-nums text-3xl ${attention ? "text-fail-text" : "text-strong"}`}>
          {attention}{attention > 0 && <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-fail-text" />}
        </span>
        <span className="text-xs text-faint">At 75% or more of their hours</span>
      </div>
      <div className={tile}>
        <span className="text-xs font-medium text-muted">Roles to name</span>
        <span className={`font-display font-bold tracking-[-0.01em] tabular-nums text-3xl ${toName ? "text-wait-text" : "text-strong"}`}>{toName}</span>
        <span className="text-xs text-faint">On live engagement teams</span>
      </div>
    </section>
  );
}

// Live engagements nearing or over their hours, across every workspace: one line each, worst first.
export function AttentionList({ list }: { list: WorkspaceSummary[] }) {
  const rows = list.flatMap((w) => w.engagements.filter((e) => e.status === "active").map((e) => ({ w, e, h: healthOf(e) })))
    .filter((r) => r.h.health === "critical" || r.h.health === "warning")
    .sort((a, b) => progress(b.e) - progress(a.e));
  return (
    <section className="flex flex-col rounded-2xl border border-line bg-card shadow-card">
      <div className="flex items-center justify-between px-5 pb-3 pt-5">
        <h2 className="text-base">Needs attention</h2>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${rows.length ? "bg-fail-bg text-fail-text" : "bg-ok-bg text-ok-text"}`}>{rows.length}</span>
      </div>
      {rows.length === 0 ? <p className="px-5 pb-5 text-sm text-faint">Nothing is nearing its hours.</p> : (
        <ul className="flex flex-col px-2 pb-2">
          {rows.map(({ w, e, h }) => {
            const pct = progress(e);
            return (
              <li key={e.id}>
                <Link href={`/engagements/${e.id}`} className="group flex flex-col gap-2 rounded-xl px-3 py-3 hover:bg-page">
                  <span className="flex items-start justify-between gap-3">
                    <span className="flex min-w-0 flex-col leading-tight">
                      <span className="text-sm font-semibold text-strong group-hover:text-brand-text">{e.title}</span>
                      <span className="mt-0.5 text-xs text-faint">{w.client_name}</span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums" style={{ color: HEALTH[h.health].color }}>{pct}%</span>
                  </span>
                  <span className="h-1 overflow-hidden rounded-full bg-sunken">
                    <span className="block h-full rounded-full" style={{ width: `${Math.min(100, pct)}%`, background: HEALTH[h.health].color }} />
                  </span>
                  <span className="text-xs text-muted">{h.label} · {round(e.used_hours)} of {round(e.allocated_hours)} h</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// Switch between the client workspaces and the person's own work.
export function EngagementTabs({ active }: { active: "workspaces" | "mine" }) {
  const tabs = [
    { key: "workspaces", href: "/engagements", label: "Client workspaces" },
    { key: "mine", href: "/engagements/my-work", label: "My work" },
  ] as const;
  return (
    <nav aria-label="Engagement views" className="inline-flex gap-1 rounded-xl bg-sunken p-1">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} aria-current={active === t.key ? "page" : undefined}
          className={`inline-flex h-9 items-center rounded-lg px-4 text-sm font-semibold transition-colors ${active === t.key ? "bg-card text-strong shadow-card" : "text-muted hover:text-strong"}`}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
