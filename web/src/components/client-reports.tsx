import { ChevronRight, FileText } from "lucide-react";
import Link from "next/link";

import { when } from "@/components/library-ui";
import type { ClientReportSummary } from "@/lib/api";
import { OVERALL, period, reportTitle } from "@/lib/reports";

// The status reports PQP has sent, as the client's contacts see them: new ones marked, with each one's period,
// overall status and whether it has been acknowledged.
export function ClientReportRows({ reports, showEngagement = true }: { reports: ClientReportSummary[]; showEngagement?: boolean }) {
  return (
    <ul className="flex flex-col divide-y divide-line-soft">
      {reports.map((r) => (
        <li key={r.id}>
          <Link href={`/client/reports/${r.id}`} className="group flex items-center gap-4 px-6 py-4 hover:bg-page motion-safe:transition-colors">
            <span className={`relative grid size-10 shrink-0 place-items-center rounded-[10px] ${r.withdrawn_at ? "bg-wait-bg text-wait-text" : "bg-brand-soft text-brand-text"}`}>
              <FileText aria-hidden="true" className="size-5" />
              {r.new && <span aria-hidden="true" className="absolute -right-1 -top-1 size-3 rounded-full border-2 border-card bg-brand" />}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-2">
                <span className={`text-sm text-strong group-hover:text-brand-text ${r.new ? "font-bold" : "font-semibold"}`}>{reportTitle(r.number)}</span>
                {r.new && <span className="rounded-full bg-brand px-2 py-0.5 text-[11px] font-bold text-white">New</span>}
                {r.withdrawn_at ? (
                  <span className="rounded-full bg-wait-bg px-2 py-0.5 text-xs font-semibold text-wait-text">Withdrawn</span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted">
                    <span aria-hidden="true" className={`size-2 rounded-full ${OVERALL[r.overall].dot}`} />{OVERALL[r.overall].label}
                  </span>
                )}
              </span>
              {showEngagement && <span className="truncate text-xs font-medium text-body">{r.engagement_title}</span>}
              <span className="text-xs text-faint">{period(r.period_start, r.period_end)} · sent {when(r.sent_at)}</span>
            </span>
            <span className="hidden shrink-0 text-right text-xs sm:block">
              {r.acknowledged_at ? <span className="font-semibold text-ok-text">Acknowledged {when(r.acknowledged_at)}</span>
                : r.to_me && !r.withdrawn_at ? <span className="font-semibold text-brand-text">To acknowledge</span>
                : null}
            </span>
            <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-faint group-hover:translate-x-0.5 group-hover:text-brand-text motion-safe:transition-transform" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
