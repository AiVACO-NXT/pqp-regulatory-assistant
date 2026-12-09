import { Undo2 } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { when } from "@/components/library-ui";
import { ReportDelivery } from "@/components/report-delivery";
import { ReportDocument } from "@/components/report-document";
import { ReportEditor } from "@/components/report-editor";
import { ErrorNote, Pill, Skeleton } from "@/components/ui";
import { getReport, settle } from "@/lib/api";
import { getCurrentPersona } from "@/lib/persona";
import { REPORT_STATUS, reportTitle } from "@/lib/reports";

export default function ReportPage(props: PageProps<"/engagements/[id]/reports/[rid]">) {
  return (
    <Suspense fallback={<Skeleton lines={8} />}>
      <Report params={props.params} />
    </Suspense>
  );
}

// One status report: a draft opens as the document to write, with its period, status and recipients beside it; a
// sent report shows exactly what the client received, with each recipient's receipt.
async function Report({ params }: { params: PageProps<"/engagements/[id]/reports/[rid]">["params"] }) {
  const { id, rid } = await params;
  const [eid, reportId] = [Number(id), Number(rid)];
  if (!Number.isInteger(eid) || !Number.isInteger(reportId) || eid < 1 || reportId < 1) notFound();
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return <ErrorNote>API unreachable: {persona.error}</ErrorNote>;
  const res = await settle(getReport(persona.data.current.id, eid, reportId));
  if (!res.data) {
    if (res.error?.includes("404")) notFound();
    return <ErrorNote>The report could not be loaded: {res.error}</ErrorNote>;
  }
  const r = res.data;
  const status = REPORT_STATUS[r.status];
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs font-medium text-faint print:hidden">
        <Link href="/engagements" className="text-brand-text hover:underline">Engagements</Link>
        <span aria-hidden="true">/</span>
        <Link href={`/engagements/clients/${encodeURIComponent(r.engagement.client)}`} className="text-brand-text hover:underline">{r.engagement.client_name}</Link>
        <span aria-hidden="true">/</span>
        <Link href={`/engagements/${eid}#reports`} className="max-w-[24rem] truncate text-brand-text hover:underline">{r.engagement.title}</Link>
        <span aria-hidden="true">/</span>
        <span>{reportTitle(r.number)}</span>
      </nav>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 print:hidden">
        <Pill tone={status.tone}>{status.label}</Pill>
        <p className="text-sm text-muted">
          {r.status === "draft"
            ? r.can_edit ? "Write the parts in the dashed boxes; the figures, tasks and dates come from the engagement's records." : "A draft: only PQP's team sees it until it is sent."
            : "Exactly as the client received it. Later time entries never change a sent report."}
        </p>
      </div>
      {r.status === "draft" && r.can_edit ? <ReportEditor report={r} today={today} /> : (
        <div className={`grid items-start gap-6 ${r.status === "draft" ? "" : "xl:grid-cols-[minmax(0,1fr)_20rem]"}`}>
          <div className="flex min-w-0 flex-col gap-4">
            {r.status === "withdrawn" && (
              <p className="flex gap-3 rounded-xl border border-wait-text/25 bg-wait-bg px-4 py-3 text-sm text-wait-text">
                <Undo2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <span><span className="font-semibold">Withdrawn {when(r.withdrawn_at)}.</span> {r.withdraw_reason}</span>
              </p>
            )}
            <ReportDocument content={r.content} fingerprint={r.content_sha256} />
          </div>
          {r.status !== "draft" && <ReportDelivery report={r} wordHref={`/engagements/${eid}/reports/${reportId}/word`} />}
        </div>
      )}
    </>
  );
}
