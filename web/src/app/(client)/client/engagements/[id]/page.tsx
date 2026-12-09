import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { SessionNote } from "../../session";
import { ClientReportRows } from "@/components/client-reports";
import { EngagementView } from "@/components/client-view";
import { Skeleton } from "@/components/ui";
import { getClientEngagement, settle } from "@/lib/api";
import { getClientIdentity } from "@/lib/client-identity";

export default function ClientEngagementPage(props: PageProps<"/client/engagements/[id]">) {
  return (
    <Suspense fallback={<Skeleton lines={8} />}>
      <Engagement params={props.params} />
    </Suspense>
  );
}

// One engagement as the client sees it: where it stands, the hours on each task, what comes next, PQP's updates and
// its status reports.
async function Engagement({ params }: { params: PageProps<"/client/engagements/[id]">["params"] }) {
  const { id } = await params;
  const eid = Number(id);
  if (!Number.isInteger(eid) || eid < 1) notFound();
  const identity = await getClientIdentity();
  const res = identity ? await settle(getClientEngagement(identity.who, eid)) : null;
  if (!res?.data) {
    if (res?.error?.includes("404")) notFound();
    return <SessionNote error={res?.error} />;
  }
  const e = res.data;
  return (
    <>
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs font-medium text-faint">
        <Link href="/client" className="text-brand-text hover:underline">Overview</Link>
        <span aria-hidden="true">/</span>
        <span className="truncate">{e.title}</span>
      </nav>
      <EngagementView e={e} />
      <section id="reports" className="overflow-hidden rounded-card border border-line bg-card shadow-card">
        <div className="flex flex-col gap-0.5 px-6 pb-3 pt-5">
          <h2>Status reports</h2>
          <p className="text-xs text-faint">What PQP has reported on this engagement, newest first.</p>
        </div>
        {e.reports.length === 0
          ? <p className="px-6 pb-6 text-sm text-faint">No status report on this engagement yet.</p>
          : <div className="border-t border-line-soft"><ClientReportRows reports={e.reports} showEngagement={false} /></div>}
      </section>
    </>
  );
}
