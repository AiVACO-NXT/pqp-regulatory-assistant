import { ArrowRight, Megaphone } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { SessionNote } from "./session";
import { ClientReportRows } from "@/components/client-reports";
import { ClientEngagementCard, ClientHero } from "@/components/client-view";
import { when } from "@/components/library-ui";
import { Skeleton } from "@/components/ui";
import { getClientHome, settle } from "@/lib/api";
import { getClientIdentity } from "@/lib/client-identity";

export default function ClientOverviewPage() {
  return (
    <Suspense fallback={<Skeleton lines={8} />}>
      <Overview />
    </Suspense>
  );
}

// The client's overview: the reports new to them first, then every engagement and what PQP has said lately.
async function Overview() {
  const identity = await getClientIdentity();
  const res = identity ? await settle(getClientHome(identity.who)) : null;
  if (!res?.data) return <SessionNote error={res?.error} />;
  const home = res.data;
  const fresh = home.reports.filter((r) => r.new);
  const live = home.engagements.filter((e) => e.status !== "completed");
  const done = home.engagements.filter((e) => e.status === "completed");
  const titles = new Map(home.engagements.map((e) => [e.id, e.title]));
  const updates = home.engagements.flatMap((e) => e.updates.map((u) => ({ ...u, engagement_id: e.id })))
    .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 4);
  return (
    <>
      <ClientHero clientName={home.client_name} contactName={home.contact.name} engagements={home.engagements} unread={home.unread_reports} />

      {fresh.length > 0 && (
        <section aria-labelledby="new-reports" className="overflow-hidden rounded-card border border-brand/30 bg-card shadow-card">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line-soft bg-brand-soft/60 px-6 py-4">
            <h2 id="new-reports">{fresh.length === 1 ? "A new status report for you" : `${fresh.length} new status reports for you`}</h2>
            <p className="text-xs text-muted">Open one to read it, then acknowledge it so PQP knows.</p>
          </div>
          <ClientReportRows reports={fresh} />
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2>Engagements</h2>
        {live.length === 0 && <p className="text-sm text-faint">No live engagements.</p>}
        <div className="grid gap-4 md:grid-cols-2">
          {live.map((e) => <ClientEngagementCard key={e.id} e={e} href={`/client/engagements/${e.id}`} />)}
        </div>
        {done.length > 0 && (
          <>
            <h3 className="mt-2 text-sm font-semibold text-muted">Completed</h3>
            <div className="grid gap-4 md:grid-cols-2">
              {done.map((e) => <ClientEngagementCard key={e.id} e={e} href={`/client/engagements/${e.id}`} />)}
            </div>
          </>
        )}
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="overflow-hidden rounded-card border border-line bg-card shadow-card">
          <div className="flex items-baseline justify-between gap-3 px-6 pb-3 pt-5">
            <h2>Status reports</h2>
            {home.reports.length > 0 && <Link href="/client/reports" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-text hover:underline">All reports<ArrowRight aria-hidden="true" className="size-4" /></Link>}
          </div>
          {home.reports.length === 0
            ? <p className="px-6 pb-6 text-sm text-faint">PQP has not sent a status report yet. When it does, it appears here.</p>
            : <div className="border-t border-line-soft"><ClientReportRows reports={home.reports.slice(0, 5)} /></div>}
        </section>
        <section className="flex flex-col gap-4 rounded-card border border-line bg-card p-6 shadow-card">
          <h2 className="flex items-center gap-2"><Megaphone aria-hidden="true" className="size-[18px] text-brand-text" />Latest updates</h2>
          {updates.length === 0 ? <p className="text-sm text-faint">No updates yet.</p> : (
            <ul className="flex flex-col gap-4">
              {updates.map((u) => (
                <li key={u.id} className="flex flex-col gap-1 border-l-2 border-brand/40 pl-4">
                  <Link href={`/client/engagements/${u.engagement_id}`} className="text-xs font-semibold text-brand-text hover:underline">{titles.get(u.engagement_id)}</Link>
                  <p className="line-clamp-4 whitespace-pre-line text-sm leading-relaxed text-body">{u.body}</p>
                  <span className="text-xs text-faint">{when(u.created_at)} · {u.author_name}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
