import { Undo2 } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { SessionNote } from "../../session";
import { ReportSidePanel } from "@/components/client-acknowledge";
import { when } from "@/components/library-ui";
import { ReportDocument } from "@/components/report-document";
import { Skeleton } from "@/components/ui";
import { getClientReport, settle } from "@/lib/api";
import { getClientIdentity } from "@/lib/client-identity";
import { reportTitle } from "@/lib/reports";

export default function ClientReportPage(props: PageProps<"/client/reports/[id]">) {
  return (
    <Suspense fallback={<Skeleton lines={10} />}>
      <Report params={props.params} />
    </Suspense>
  );
}

// One status report as the contact received it. Opening it tells PQP it has been read; acknowledging confirms it.
async function Report({ params }: { params: PageProps<"/client/reports/[id]">["params"] }) {
  const { id } = await params;
  const rid = Number(id);
  if (!Number.isInteger(rid) || rid < 1) notFound();
  const identity = await getClientIdentity();
  const res = identity ? await settle(getClientReport(identity.who, rid)) : null;
  if (!res?.data) {
    if (res?.error?.includes("404")) notFound();
    return <SessionNote error={res?.error} />;
  }
  const r = res.data;
  return (
    <>
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs font-medium text-faint print:hidden">
        <Link href="/client/reports" className="text-brand-text hover:underline">Status reports</Link>
        <span aria-hidden="true">/</span>
        <Link href={`/client/engagements/${r.engagement_id}`} className="max-w-[24rem] truncate text-brand-text hover:underline">{r.engagement_title}</Link>
        <span aria-hidden="true">/</span>
        <span>{reportTitle(r.number)}</span>
      </nav>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-4">
          {r.withdrawn_at && (
            <p className="flex gap-3 rounded-xl border border-wait-text/25 bg-wait-bg px-4 py-3 text-sm text-wait-text">
              <Undo2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span><span className="font-semibold">PQP withdrew this report on {when(r.withdrawn_at)}.</span> {r.withdraw_reason}</span>
            </p>
          )}
          <ReportDocument content={r.content} />
        </div>
        <ReportSidePanel report={r} wordHref={`/client/reports/${rid}/word`} />
      </div>
    </>
  );
}
