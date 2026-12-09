"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { AvatarStack, Monogram } from "@/components/engagement-ui";
import { LinkPending } from "@/components/pending";
import type { WorkspaceSummary } from "@/lib/api";
import { HEALTH, healthOf, round, type Health } from "@/lib/engagements";

const ORDER: Health[] = ["critical", "warning", "healthy", "idle", "complete"];
type Filter = "all" | "attention" | "mine";

const worst = (w: WorkspaceSummary): Health => {
  const live = w.engagements.filter((e) => e.status !== "completed");
  const hs = (live.length ? live : w.engagements).map((e) => healthOf(e).health);
  return ORDER.find((h) => hs.includes(h)) ?? "idle";
};

// Every client workspace as one compact row: its mark, its engagements' health as segments, hours against plan
// and its people. Filter to those needing attention or your own; open a row for the workspace.
export function ClientList({ workspaces }: { workspaces: WorkspaceSummary[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const rows = workspaces.map((w) => ({ w, health: worst(w) }))
    .sort((a, b) => ORDER.indexOf(a.health) - ORDER.indexOf(b.health) || a.w.client_name.localeCompare(b.w.client_name));
  const attention = rows.filter((r) => r.health === "critical" || r.health === "warning");
  const mine = rows.filter((r) => r.w.is_member);
  // A filter is offered only when it would narrow the list: with few clients, all three often match the same rows.
  const chips = ([["all", "All clients", rows.length], ["attention", "Needs attention", attention.length], ["mine", "Yours", mine.length]] as [Filter, string, number][])
    .filter(([k, , n]) => k === "all" || (n > 0 && n < rows.length));
  const active = chips.some(([k]) => k === filter) ? filter : "all";
  const shown = active === "attention" ? attention : active === "mine" ? mine : rows;
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-card shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3 pt-5">
        <h2 className="text-base">Client workspaces</h2>
        {chips.length > 1 ? (
          <div role="group" aria-label="Show" className="flex gap-1">
            {chips.map(([k, label, n]) => (
              <button key={k} type="button" aria-pressed={active === k} onClick={() => setFilter(k)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors ${active === k ? "bg-ink text-white" : "text-muted hover:bg-sunken hover:text-strong"}`}>
                {label}<span className={`tabular-nums ${active === k ? "text-white/70" : "text-faint"}`}>{n}</span>
              </button>
            ))}
          </div>
        ) : (
          <span className="text-xs tabular-nums text-faint">{rows.length} {rows.length === 1 ? "client" : "clients"}</span>
        )}
      </div>
      <div className="hidden grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_7rem_1rem] gap-6 border-y border-line-soft bg-page px-5 py-2 text-[11px] font-semibold uppercase tracking-wider text-faint md:grid">
        <span>Client</span><span>Engagements</span><span>Hours on live work</span><span>People</span><span />
      </div>
      {shown.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-faint">{active === "attention" ? "No client needs attention right now." : "You are not on any client's workspace yet."}</p>
      ) : (
        <ul className="divide-y divide-line-soft">
          {shown.map(({ w, health }) => <ClientRow key={w.client} w={w} health={health} />)}
        </ul>
      )}
    </section>
  );
}

function ClientRow({ w, health }: { w: WorkspaceSummary; health: Health }) {
  const live = w.engagements.filter((e) => e.status !== "completed");
  const allocated = live.reduce((n, e) => n + e.allocated_hours, 0);
  const used = live.reduce((n, e) => n + e.used_hours, 0);
  const pct = allocated ? Math.round((used / allocated) * 100) : 0;
  const bar = pct > 100 || health === "critical" ? HEALTH.critical.color : health === "warning" ? HEALTH.warning.color : HEALTH.healthy.color;
  return (
    <li>
      <Link href={`/engagements/clients/${encodeURIComponent(w.client)}`}
        className="group relative grid grid-cols-[minmax(0,1fr)_1rem] items-center gap-x-6 gap-y-3 px-5 py-4 transition-colors hover:bg-page md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_7rem_1rem]">
        <LinkPending />
        <span className="flex min-w-0 items-center gap-3.5">
          <Monogram name={w.client_name} size={42} />
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="flex items-center gap-2">
              <span className="truncate text-[15px] font-semibold text-strong group-hover:text-brand-text">{w.client_name}</span>
              {!w.is_member && <span className="rounded bg-sunken px-1.5 py-0.5 text-[11px] font-semibold text-muted">Not a member</span>}
            </span>
            <span className="mt-1 flex items-center gap-1.5 text-xs font-semibold" style={{ color: HEALTH[health].color }}>
              <span aria-hidden="true" className="size-1.5 rounded-full" style={{ background: HEALTH[health].color }} />
              {health === "healthy" ? "On track" : HEALTH[health].label}
            </span>
          </span>
        </span>
        <span className="col-start-1 flex flex-col gap-1.5 md:col-start-auto">
          <span className="flex gap-1" aria-hidden="true">
            {w.engagements.map((e) => (
              <span key={e.id} title={`${e.title}: ${healthOf(e).label}`} className="h-1.5 flex-1 rounded-full" style={{ background: HEALTH[healthOf(e).health].color, opacity: e.status === "completed" ? 0.35 : 1 }} />
            ))}
          </span>
          <span className="text-xs text-muted">
            <span className="font-semibold text-strong">{live.length}</span> open{w.engagements.length > live.length && <> · {w.engagements.length - live.length} completed</>}
          </span>
        </span>
        <span className="col-start-1 flex flex-col gap-1.5 md:col-start-auto">
          <span className="h-1.5 overflow-hidden rounded-full bg-sunken">
            <span className="block h-full rounded-full" style={{ width: `${Math.min(100, pct)}%`, background: bar }} />
          </span>
          <span className="text-xs tabular-nums text-muted"><span className="font-semibold text-strong">{round(used)}</span> of {round(allocated)} h · {pct}%</span>
        </span>
        <span className="col-start-1 md:col-start-auto"><AvatarStack names={w.members.map((m) => m.user_name)} max={3} /></span>
        <ChevronRight aria-hidden="true" className="row-start-1 size-4 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-brand-text md:row-start-auto" />
      </Link>
    </li>
  );
}
