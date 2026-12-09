"use client";

import { CircleAlert, CircleCheck, FileDown, MailCheck, Printer } from "lucide-react";
import { useState, useTransition } from "react";

import { acknowledgeReport } from "@/app/client-actions";
import { btn, field, when } from "@/components/library-ui";
import { Spinner } from "@/components/pending";
import type { ClientReport } from "@/lib/api";

// Beside a report in the client area: confirm it has been read (with a note for PQP if wished), see who else it went
// to, and take a copy.
export function ReportSidePanel({ report, wordHref }: { report: ClientReport; wordHref: string }) {
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const canAcknowledge = report.to_me && !report.acknowledged_at && !report.withdrawn_at;
  return (
    <aside className="flex flex-col gap-4 xl:sticky xl:top-6 print:hidden">
      {canAcknowledge && (
        <form className="flex flex-col gap-3 rounded-card border border-brand/30 bg-card p-5 shadow-card"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            startTransition(async () => {
              const out = await acknowledgeReport(report.id, comment);
              if (out.error !== undefined) setError(out.error);
            });
          }}>
          <div className="flex flex-col gap-0.5">
            <h2 className="text-base">Acknowledge this report</h2>
            <p className="text-xs text-muted">Let PQP know you have read it. Your acknowledgement is recorded with the date.</p>
          </div>
          <label htmlFor="ack-comment" className="text-xs font-semibold text-muted">A note for PQP <span className="font-normal text-faint">(optional)</span></label>
          <textarea id="ack-comment" rows={3} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)}
            placeholder="Questions, agreement with the next steps, or anything PQP should know" className={field} />
          {error && <p role="alert" className="flex gap-2 text-sm text-fail-text"><CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />{error}</p>}
          <button type="submit" disabled={pending} className={`${btn.primary} w-full`}>
            {pending ? <Spinner className="size-4" /> : <MailCheck aria-hidden="true" className="size-4" />}Acknowledge
          </button>
        </form>
      )}
      {report.acknowledged_at && (
        <section className="flex flex-col gap-2 rounded-card border border-ok-text/25 bg-ok-bg p-5">
          <p className="flex items-center gap-2 text-sm font-semibold text-ok-text"><CircleCheck aria-hidden="true" className="size-4" />You acknowledged this on {when(report.acknowledged_at)}</p>
          {report.comment && <p className="text-sm italic text-body">&ldquo;{report.comment}&rdquo;</p>}
        </section>
      )}
      <section className="flex flex-col gap-3 rounded-card border border-line bg-card p-5 shadow-card">
        <h2 className="text-base">Sent to</h2>
        <ul className="flex flex-col gap-2.5">
          {report.recipients.map((r) => (
            <li key={r.name} className="flex items-start justify-between gap-3 text-sm">
              <span className="flex min-w-0 flex-col">
                <span className="font-semibold text-strong">{r.name}{r.me && <span className="font-normal text-faint"> (you)</span>}</span>
                {r.job_title && <span className="text-xs text-muted">{r.job_title}</span>}
              </span>
              {r.acknowledged_at
                ? <span className="shrink-0 text-xs font-semibold text-ok-text">Acknowledged</span>
                : <span className="shrink-0 text-xs text-faint">Not yet</span>}
            </li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-2 rounded-card border border-line bg-card p-5 shadow-card">
        <h2 className="text-base">Copies</h2>
        <a href={wordHref} className={`${btn.secondary} w-full justify-start`}><FileDown aria-hidden="true" className="size-4" />Download as Word</a>
        <button type="button" onClick={() => window.print()} className={`${btn.secondary} w-full justify-start`}><Printer aria-hidden="true" className="size-4" />Print or save as PDF</button>
      </section>
    </aside>
  );
}
