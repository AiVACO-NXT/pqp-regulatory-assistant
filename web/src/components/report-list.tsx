"use client";

import { ChevronRight, FilePen, FileText, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { startReport } from "@/app/engagement-actions";
import { btn, when } from "@/components/library-ui";
import { Spinner } from "@/components/pending";
import { Pill } from "@/components/ui";
import type { ReportSummary } from "@/lib/api";
import { OVERALL, period, REPORT_STATUS, reportTitle } from "@/lib/reports";

// Write a status report: opens the draft already started, or starts one for the next period.
export function StartReport({ engagementId, hasDraft, className = btn.smallPrimary }: { engagementId: number; hasDraft: boolean; className?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <span className="flex flex-col items-end gap-1">
      <button type="button" disabled={pending} className={className} onClick={() => startTransition(async () => {
        setError(null);
        const out = await startReport(engagementId);
        if (out.error !== undefined) setError(out.error);
        else router.push(`/engagements/${engagementId}/reports/${out.id}`);
      })}>
        {pending ? <Spinner className="size-4" /> : hasDraft ? <FilePen aria-hidden="true" className="size-4" /> : <Plus aria-hidden="true" className="size-4" />}
        {hasDraft ? "Continue the draft" : "Write a status report"}
      </button>
      {error && <span role="alert" className="text-xs text-fail-text">{error}</span>}
    </span>
  );
}

// Reports as rows: the draft first, then the newest sent, each with how far it has got with the client.
export function ReportRows({ reports, titles }: { reports: ReportSummary[]; titles?: Map<number, string> }) {
  return (
    <ul className="flex flex-col divide-y divide-line-soft">
      {reports.map((r) => {
        const acknowledged = r.recipients.filter((x) => x.acknowledged_at).length;
        const opened = r.recipients.filter((x) => x.opened_at).length;
        const status = REPORT_STATUS[r.status];
        return (
          <li key={r.id}>
            <Link href={`/engagements/${r.engagement_id}/reports/${r.id}`} className="group flex items-center gap-4 px-6 py-4 hover:bg-page motion-safe:transition-colors">
              <span className={`grid size-10 shrink-0 place-items-center rounded-[10px] ${r.status === "draft" ? "bg-sunken text-muted" : r.status === "withdrawn" ? "bg-wait-bg text-wait-text" : "bg-brand-soft text-brand-text"}`}>
                {r.status === "draft" ? <FilePen aria-hidden="true" className="size-5" /> : <FileText aria-hidden="true" className="size-5" />}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-strong group-hover:text-brand-text">{reportTitle(r.number)}</span>
                  <Pill tone={status.tone}>{status.label}</Pill>
                  {r.status !== "draft" && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted">
                      <span aria-hidden="true" className={`size-2 rounded-full ${OVERALL[r.overall].dot}`} />{OVERALL[r.overall].label}
                    </span>
                  )}
                </span>
                {titles && <span className="truncate text-xs font-medium text-body">{titles.get(r.engagement_id)}</span>}
                <span className="text-xs text-faint">
                  {period(r.period_start, r.period_end)}
                  {r.status === "draft"
                    ? ` · started by ${r.created_by_name}${r.changed_at ? `, saved ${when(r.changed_at)}` : ""}`
                    : ` · sent ${when(r.sent_at)} by ${r.sent_by_name}`}
                </span>
              </span>
              {r.status !== "draft" && r.recipients.length > 0 && (
                <span className="hidden shrink-0 flex-col items-end gap-0.5 text-right sm:flex">
                  <span className={`text-xs font-semibold ${acknowledged === r.recipients.length ? "text-ok-text" : "text-strong"}`}>
                    {acknowledged}/{r.recipients.length} acknowledged
                  </span>
                  <span className="text-xs text-faint">{opened} opened</span>
                </span>
              )}
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-faint group-hover:translate-x-0.5 group-hover:text-brand-text motion-safe:transition-transform" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
