"use client";

import { Check, CircleAlert, Copy, Eye, FileDown, Mail, MailCheck, Printer, Undo2 } from "lucide-react";
import { useState, useSyncExternalStore, useTransition } from "react";

import { withdrawReport } from "@/app/engagement-actions";
import { btn, field, when } from "@/components/library-ui";
import type { ReportDetail } from "@/lib/api";
import { OVERALL, period, reportTitle } from "@/lib/reports";

// Beside a sent report: who it went to and whether each has opened and acknowledged it, the email to let them
// know it is there (email is not connected yet, so PQP sends it), the Word and PDF versions, and withdrawing it.
export function ReportDelivery({ report, wordHref }: { report: ReportDetail; wordHref: string }) {
  const acknowledged = report.recipients.filter((r) => r.acknowledged_at).length;
  const opened = report.recipients.filter((r) => r.opened_at).length;
  return (
    <aside className="flex flex-col gap-4 xl:sticky xl:top-6 print:hidden">
      <section className="flex flex-col gap-4 rounded-card border border-line bg-card p-5 shadow-card">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-base">Delivery</h2>
          <p className="text-xs text-faint">
            Sent {when(report.sent_at, true)} by {report.sent_by_name}. {acknowledged} of {report.recipients.length} acknowledged, {opened} opened.
          </p>
        </div>
        <ol className="flex flex-col gap-3">
          {report.recipients.map((r) => (
            <li key={r.contact_id} className="flex flex-col gap-2 rounded-xl border border-line-soft px-3.5 py-3">
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-semibold text-strong">{r.name}</span>
                <span className="truncate text-xs text-muted" title={r.email ?? undefined}>{r.job_title ?? r.email ?? "Client contact"}</span>
              </span>
              <Receipt r={r} />
              {r.comment && <p className="rounded-lg bg-page px-3 py-2 text-sm italic text-body">&ldquo;{r.comment}&rdquo;</p>}
            </li>
          ))}
        </ol>
      </section>

      {report.status === "sent" && <TellThem report={report} />}

      <section className="flex flex-col gap-2 rounded-card border border-line bg-card p-5 shadow-card">
        <h2 className="text-base">Copies</h2>
        <a href={wordHref} className={`${btn.secondary} w-full justify-start`}><FileDown aria-hidden="true" className="size-4" />Download as Word</a>
        <button type="button" onClick={() => window.print()} className={`${btn.secondary} w-full justify-start`}><Printer aria-hidden="true" className="size-4" />Print or save as PDF</button>
      </section>

      {report.can_edit && report.status === "sent" && <Withdraw report={report} />}
    </aside>
  );
}

function Receipt({ r }: { r: ReportDetail["recipients"][number] }) {
  if (r.acknowledged_at) {
    return <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-ok-bg px-2.5 py-0.5 text-xs font-semibold text-ok-text"><MailCheck aria-hidden="true" className="size-3.5" />Acknowledged {when(r.acknowledged_at, true)}</span>;
  }
  if (r.opened_at) {
    return <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand-text"><Eye aria-hidden="true" className="size-3.5" />Opened {when(r.opened_at, true)}, not acknowledged yet</span>;
  }
  return <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-sunken px-2.5 py-0.5 text-xs font-semibold text-muted">Not opened yet</span>;
}

// The email PQP sends to say the report is there, ready to copy or open in an email app.
const noSubscription = () => () => {};

function TellThem({ report }: { report: ReportDetail }) {
  const [copied, setCopied] = useState(false);
  const c = report.content;
  // the site's address is known only in the browser: empty while the server renders, filled in once hydrated
  const origin = useSyncExternalStore(noSubscription, () => window.location.origin, () => "");
  const subject = `PQP ${reportTitle(c.number).toLowerCase()}: ${c.engagement.title}`;
  const firstNames = report.recipients.map((r) => r.name.split(/\s+/)[0]);
  const lead = c.summary.split(/\n{2,}/)[0].trim();
  const body = [
    `Dear ${firstNames.length > 2 ? "all" : firstNames.join(" and ")},`,
    "",
    `${reportTitle(c.number)} for ${c.engagement.title}, covering ${period(c.period.start, c.period.end)}, is now in your PQP client area:`,
    `${origin}/client/reports/${report.id}`,
    "",
    `Overall status: ${OVERALL[c.overall].label}.`,
    lead.length > 420 ? `${lead.slice(0, 417)}…` : lead,
    "",
    "If your sign-in link has expired, reply to this email and we will send you a new one.",
    "",
    "Kind regards,",
    c.sent_by?.name ?? "",
    c.sent_by?.title ? `${c.sent_by.title}, PQP Group` : "PQP Group",
  ].join("\n");
  const emails = report.recipients.map((r) => r.email).filter(Boolean).join(",");
  const mailto = `mailto:${emails}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch { /* the text stays selectable below */ }
  }
  return (
    <section className="flex flex-col gap-3 rounded-card border border-line bg-card p-5 shadow-card">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-base">Let them know</h2>
        <p className="text-xs text-faint">Email is not connected yet: send this note yourself so they know the report is there.</p>
      </div>
      <details className="group rounded-lg border border-line-soft bg-page">
        <summary className="cursor-pointer list-none px-3 py-2 text-xs font-semibold text-brand-text">Show the email</summary>
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap border-t border-line-soft px-3 py-2 font-sans text-xs leading-relaxed text-body">{`Subject: ${subject}\n\n${body}`}</pre>
      </details>
      <div className="flex flex-col gap-2">
        <button type="button" onClick={copy} className={`${btn.secondary} w-full justify-start`}>{copied ? <Check aria-hidden="true" className="size-4 text-ok-text" /> : <Copy aria-hidden="true" className="size-4" />}{copied ? "Copied to the clipboard" : "Copy the email"}</button>
        <a href={mailto} className={`${btn.secondary} w-full justify-start`}><Mail aria-hidden="true" className="size-4" />Open in your email app</a>
      </div>
    </section>
  );
}

function Withdraw({ report }: { report: ReportDetail }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${btn.ghost} self-start`}>
        <Undo2 aria-hidden="true" className="size-4" />Withdraw this report
      </button>
    );
  }
  return (
    <form className="flex flex-col gap-3 rounded-card border border-wait-text/30 bg-wait-bg p-5"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          const out = await withdrawReport(report.engagement.id, report.id, reason);
          if (out.error !== undefined) setError(out.error);
        });
      }}>
      <div className="flex flex-col gap-0.5">
        <h2 className="text-base">Withdraw {reportTitle(report.number).toLowerCase()}</h2>
        <p className="text-xs text-wait-text">It stays on record and in the client area, marked withdrawn with your reason. Send a corrected report after.</p>
      </div>
      <label htmlFor="withdraw-reason" className="sr-only">Why it is withdrawn</label>
      <textarea id="withdraw-reason" required value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500}
        placeholder="Why it is withdrawn: the client sees this" className={field} />
      {error && <p role="alert" className="flex gap-2 text-sm text-fail-text"><CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className={btn.small}>Cancel</button>
        <button type="submit" disabled={pending || !reason.trim()} className={btn.smallPrimary}>Withdraw</button>
      </div>
    </form>
  );
}
