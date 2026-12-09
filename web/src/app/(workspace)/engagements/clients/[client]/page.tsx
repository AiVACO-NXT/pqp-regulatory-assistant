import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { EngagementCard, EngagementHero, searchData } from "@/components/engagement-cards";
import { EngagementSearch } from "@/components/engagement-search";
import { when } from "@/components/library-ui";
import { ReportRows, StartReport } from "@/components/report-list";
import { ClientContactsPanel, MembersPanel } from "@/components/workspace-panels";
import { ErrorNote, Skeleton } from "@/components/ui";
import { getWorkspace, getWorkspaces, settle, type WorkspaceDetail } from "@/lib/api";
import { getCurrentPersona } from "@/lib/persona";

export default function WorkspacePage(props: PageProps<"/engagements/clients/[client]">) {
  return (
    <Suspense fallback={<Skeleton lines={6} />}>
      <Workspace params={props.params} />
    </Suspense>
  );
}

async function Workspace({ params }: { params: PageProps<"/engagements/clients/[client]">["params"] }) {
  const { client } = await params;
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return <ErrorNote>API unreachable: {persona.error}</ErrorNote>;
  const [res, all] = await Promise.all([
    settle(getWorkspace(persona.data.current.id, decodeURIComponent(client))),
    settle(getWorkspaces(persona.data.current.id)),
  ]);
  if (!res.data) {
    if (res.error?.includes("404")) notFound();
    return <ErrorNote>The workspace could not be loaded: {res.error}</ErrorNote>;
  }
  const w = res.data;
  const live = w.engagements.filter((e) => e.status !== "completed");
  const done = w.engagements.filter((e) => e.status === "completed");
  return (
    <>
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs font-medium text-faint">
        <Link href="/engagements" className="text-brand-text hover:underline">Engagements</Link>
        <span aria-hidden="true">/</span>
        <span>{w.client_name}</span>
      </nav>
      <EngagementHero title={w.client_name} list={w.engagements} eyebrow="Client workspace"
        intro={`${w.engagements.length} engagement${w.engagements.length === 1 ? "" : "s"} for ${w.client_name}, with ${w.members.length} PQP ${w.members.length === 1 ? "person" : "people"} on them.`}>
        {all.data && all.data.length > 0 && (
          <div className="mt-4"><EngagementSearch {...searchData(all.data)} current={w.client} variant="dark" /></div>
        )}
      </EngagementHero>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-5">
          <section className="flex flex-col gap-3">
            <h2>Engagements</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-4">
              {live.map((e) => <EngagementCard key={e.id} e={e} />)}
            </div>
            {live.length === 0 && <p className="text-sm text-faint">No live engagements.</p>}
          </section>
          {done.length > 0 && (
            <section className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-muted">Completed</h3>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-4">
                {done.map((e) => <EngagementCard key={e.id} e={e} />)}
              </div>
            </section>
          )}
          <StatusReports w={w} />
          <LatestUpdates w={w} />
        </div>
        <div className="flex flex-col gap-5">
          {(w.can_edit || w.contacts.length > 0) && <ClientContactsPanel w={w} />}
          <MembersPanel w={w} />
        </div>
      </div>
    </>
  );
}

// Status reports across the client's engagements: the drafts being written, then the latest sent.
function StatusReports({ w }: { w: WorkspaceDetail }) {
  const titles = new Map(w.engagements.map((e) => [e.id, e.title]));
  const live = w.engagements.filter((e) => e.status !== "completed");
  const only = w.can_edit && live.length === 1 ? live[0] : null;
  return (
    <section id="reports" className="flex scroll-mt-6 flex-col overflow-hidden rounded-card border border-line bg-card shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3 px-6 pt-6 pb-4">
        <div className="flex flex-col gap-0.5">
          <h2>Status reports</h2>
          <p className="text-xs text-faint">
            Written from an engagement&apos;s records and sent to the client contacts, who read and acknowledge them in the client area.
          </p>
        </div>
        {only && <StartReport engagementId={only.id} hasDraft={w.reports.some((r) => r.status === "draft" && r.engagement_id === only.id)} />}
      </div>
      {w.reports.length === 0 ? (
        <p className="border-t border-line-soft px-6 py-5 text-sm text-faint">
          No status reports yet.{live.length > 1 && w.can_edit ? " Open an engagement to write one." : ""}
        </p>
      ) : (
        <div className="border-t border-line-soft"><ReportRows reports={w.reports} titles={titles} /></div>
      )}
    </section>
  );
}

// What PQP has told the client lately, across the workspace's engagements.
function LatestUpdates({ w }: { w: WorkspaceDetail }) {
  const titles = new Map(w.engagements.map((e) => [e.id, e.title]));
  return (
    <section className="flex flex-col gap-3 rounded-card border border-line bg-card p-6 shadow-card">
      <div className="flex flex-col gap-0.5">
        <h2>Latest updates to the client</h2>
        <p className="text-xs text-faint">Published from each engagement&apos;s page. The client sees these on their view.</p>
      </div>
      {w.client_updates.length === 0 ? (
        <p className="text-sm text-faint">Nothing published yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line-soft">
          {w.client_updates.map((u) => (
            <li key={u.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
              <span className="text-xs text-faint">
                <Link href={`/engagements/${u.engagement_id}#client-updates`} className="font-semibold text-brand-text hover:underline">{titles.get(u.engagement_id)}</Link>
                {" · "}{u.author_name}, {when(u.created_at)}
              </span>
              <p className="whitespace-pre-line text-sm text-body">{u.body}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
