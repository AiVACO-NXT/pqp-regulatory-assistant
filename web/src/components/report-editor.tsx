"use client";

import { Check, CircleAlert, Send, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { discardReport, saveReport, sendReport, type ReportChanges } from "@/app/engagement-actions";
import { btn, field } from "@/components/library-ui";
import { Spinner } from "@/components/pending";
import { ReportDocument, type ReportTexts } from "@/components/report-document";
import type { ReportDetail, ReportOverall } from "@/lib/api";
import { OVERALL, OVERALL_ORDER } from "@/lib/reports";

type Save = { state: "idle" | "saving" | "saved" | "error"; at?: Date; error?: string };
const KEYS: (keyof ReportTexts)[] = ["summary", "next_steps", "risks", "client_actions"];

// A draft status report: the document itself, its written parts open to edit and saved as you go, and beside it the
// period, the overall status and who it goes to. Sending freezes it exactly as shown.
export function ReportEditor({ report, today }: { report: ReportDetail; today: string }) {
  const router = useRouter();
  const eid = report.engagement.id;
  const [texts, setTexts] = useState<ReportTexts>(() => ({ summary: report.summary, next_steps: report.next_steps, risks: report.risks, client_actions: report.client_actions }));
  const saved = useRef<ReportTexts>({ ...texts });
  const [save, setSave] = useState<Save>({ state: "idle" });
  const [overall, setOverall] = useState<ReportOverall>(report.overall);
  const [start, setStart] = useState(report.period_start);
  const [end, setEnd] = useState(report.period_end);
  const [to, setTo] = useState<Set<number>>(() => new Set(report.contacts.map((c) => c.id)));
  const [confirming, setConfirming] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function persist(changes: ReportChanges): Promise<boolean> {
    setSave({ state: "saving" });
    const out = await saveReport(eid, report.id, changes);
    if (out.error !== undefined) {
      setSave({ state: "error", error: out.error });
      return false;
    }
    setSave({ state: "saved", at: new Date() });
    return true;
  }

  async function flush(): Promise<boolean> {
    if (timer.current) clearTimeout(timer.current);
    const dirty = Object.fromEntries(KEYS.filter((k) => texts[k] !== saved.current[k]).map((k) => [k, texts[k]])) as Partial<ReportTexts>;
    if (!Object.keys(dirty).length) return true;
    const ok = await persist(dirty);
    if (ok) saved.current = { ...saved.current, ...dirty };
    return ok;
  }

  // save the written parts a moment after typing stops, and when a field is left
  useEffect(() => {
    if (KEYS.every((k) => texts[k] === saved.current[k])) return;
    timer.current = setTimeout(() => { void flush(); }, 1200);
    return () => { if (timer.current) clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texts]);

  // warn before leaving the page while a change is still being saved, or typed and not saved yet
  useEffect(() => {
    const unsaved = save.state === "saving" || KEYS.some((k) => texts[k] !== saved.current[k]);
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [save.state, texts]);

  function changePeriod(nextStart: string, nextEnd: string) {
    setStart(nextStart);
    setEnd(nextEnd);
    if (!nextStart || !nextEnd) return;
    if (nextEnd < nextStart) return setSave({ state: "error", error: "The period ends before it starts." });
    if (nextEnd > today) return setSave({ state: "error", error: "The period cannot end after today." });
    startTransition(async () => { await persist({ period_start: nextStart, period_end: nextEnd }); });
  }

  function chooseOverall(value: ReportOverall) {
    setOverall(value);
    startTransition(async () => { await persist({ overall: value }); });
  }

  function send() {
    setError(null);
    startTransition(async () => {
      if (!(await flush())) return;
      const out = await sendReport(eid, report.id, [...to]);
      if (out.error !== undefined) {
        setError(out.error);
        setConfirming(false);
      }
    });
  }

  function discard() {
    startTransition(async () => {
      const out = await discardReport(eid, report.id);
      if (out.error !== undefined) setError(out.error);
      else router.push(`/engagements/${eid}#reports`);
    });
  }

  const missingSummary = !texts.summary.trim();
  const content = { ...report.content, ...texts, overall };
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex min-w-0 flex-col gap-3">
        <ReportDocument content={content} edit={{
          values: texts, disabled: pending && confirming,
          onChange: (k, v) => setTexts((t) => ({ ...t, [k]: v })),
          onBlur: () => { void flush(); },
        }} />
      </div>

      <aside className="flex flex-col gap-4 xl:sticky xl:top-6 print:hidden">
        <SaveLine save={save} />
        <Panel title="Period" note="Hours, finished tasks and updates are counted for these dates.">
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs font-semibold text-muted">From
              <input type="date" value={start} max={end || today} onChange={(e) => changePeriod(e.target.value, end)} className={`${field} h-10`} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-muted">To
              <input type="date" value={end} min={start} max={today} onChange={(e) => changePeriod(start, e.target.value)} className={`${field} h-10`} />
            </label>
          </div>
        </Panel>

        <Panel title="Overall status" note={overall !== report.suggested_overall ? `The hours alone suggest ${OVERALL[report.suggested_overall].label.toLowerCase()}.` : "Suggested from the hours used against those agreed."}>
          <div role="radiogroup" aria-label="Overall status" className="flex flex-col gap-1.5">
            {OVERALL_ORDER.map((value) => {
              const on = overall === value;
              return (
                <button key={value} type="button" role="radio" aria-checked={on} onClick={() => chooseOverall(value)} disabled={pending && !on}
                  className={`flex items-start gap-3 rounded-lg border px-3 py-2.5 text-left motion-safe:transition-colors ${on ? "border-brand bg-brand-soft" : "border-line hover:bg-page"}`}>
                  <span aria-hidden="true" className={`mt-1.5 size-2.5 shrink-0 rounded-full ${OVERALL[value].dot}`} />
                  <span className="flex flex-col">
                    <span className={`text-sm font-semibold ${on ? "text-brand-text" : "text-strong"}`}>{OVERALL[value].label}</span>
                    <span className="text-xs text-muted">{OVERALL[value].note}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </Panel>

        <Panel title="Send to" note={`They see it in their client area as soon as it is sent.`}>
          {report.contacts.length === 0 ? (
            <p className="rounded-lg bg-wait-bg px-3 py-2.5 text-sm text-wait-text">
              No one at {report.engagement.client_name} is in the client area yet.{" "}
              <Link href={`/engagements/clients/${encodeURIComponent(report.engagement.client)}#client-contacts`} className="font-semibold underline">Add a contact</Link> first.
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {report.contacts.map((c) => (
                <li key={c.id}>
                  <label className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-2 hover:bg-page">
                    <input type="checkbox" checked={to.has(c.id)} className="mt-1 size-4 accent-brand"
                      onChange={(e) => setTo((s) => { const n = new Set(s); if (e.target.checked) n.add(c.id); else n.delete(c.id); return n; })} />
                    <span className="flex min-w-0 flex-col">
                      <span className="text-sm font-semibold text-strong">{c.name}</span>
                      <span className="truncate text-xs text-muted">{[c.job_title, c.email].filter(Boolean).join(" · ") || "No email recorded"}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {error && <p role="alert" className="flex gap-2 rounded-lg bg-fail-bg px-3 py-2 text-sm text-fail-text"><CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />{error}</p>}
          {missingSummary && report.contacts.length > 0 && <p className="text-xs text-faint">Write the summary to send the report.</p>}
          <button type="button" onClick={() => { setError(null); setConfirming(true); }} disabled={pending || missingSummary || to.size === 0}
            className={`${btn.primary} w-full`}>
            <Send aria-hidden="true" className="size-4" />Send report
          </button>
        </Panel>

        <div className="flex items-center justify-between gap-2 px-1">
          {discarding ? (
            <span className="flex items-center gap-2 text-sm">
              <span className="text-muted">Discard this draft?</span>
              <button type="button" onClick={discard} disabled={pending} className="font-semibold text-fail-text hover:underline">Discard</button>
              <button type="button" onClick={() => setDiscarding(false)} className="font-semibold text-muted hover:underline">Keep</button>
            </span>
          ) : (
            <button type="button" onClick={() => setDiscarding(true)} className={btn.ghost}><Trash2 aria-hidden="true" className="size-4" />Discard draft</button>
          )}
        </div>
      </aside>

      {confirming && (
        <div role="dialog" aria-modal="true" aria-labelledby="send-title" className="fixed inset-0 z-40 grid place-items-center bg-ink/40 p-4 backdrop-blur-[2px] motion-safe:animate-fade-in"
          onKeyDown={(e) => { if (e.key === "Escape" && !pending) setConfirming(false); }}>
          <div className="flex w-full max-w-md flex-col gap-5 rounded-2xl border border-line bg-card p-6 shadow-lift">
            <div className="flex items-start justify-between gap-4">
              <div className="flex flex-col gap-1">
                <h2 id="send-title">Send the report to {to.size} {to.size === 1 ? "person" : "people"}?</h2>
                <p className="text-sm text-muted">Sending freezes the report exactly as you see it. It can be withdrawn later, with a reason the client sees, but not changed.</p>
              </div>
              <button type="button" onClick={() => setConfirming(false)} disabled={pending} className={btn.ghost} aria-label="Close"><X aria-hidden="true" className="size-4" /></button>
            </div>
            <ul className="flex flex-col divide-y divide-line-soft rounded-xl border border-line">
              {report.contacts.filter((c) => to.has(c.id)).map((c) => (
                <li key={c.id} className="flex flex-col px-4 py-2.5">
                  <span className="text-sm font-semibold text-strong">{c.name}</span>
                  <span className="text-xs text-muted">{[c.job_title, report.engagement.client_name].filter(Boolean).join(", ")}</span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setConfirming(false)} disabled={pending} className={btn.secondary}>Cancel</button>
              <button type="button" onClick={send} disabled={pending} autoFocus className={btn.primary}>
                {pending ? <Spinner className="size-4" /> : <Send aria-hidden="true" className="size-4" />}Send now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Panel({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-card border border-line bg-card p-5 shadow-card">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-base">{title}</h2>
        {note && <p className="text-xs text-faint">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function SaveLine({ save }: { save: Save }) {
  if (save.state === "error") {
    return <p role="alert" className="flex gap-2 rounded-lg bg-fail-bg px-3 py-2 text-sm text-fail-text"><CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />{save.error}</p>;
  }
  return (
    <p className="flex items-center gap-2 px-1 text-xs font-medium text-faint" aria-live="polite">
      {save.state === "saving" ? <><Spinner className="size-3.5" />Saving…</>
        : save.state === "saved" ? <><Check aria-hidden="true" className="size-3.5 text-ok-text" />Saved at {save.at?.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</>
        : "Draft: changes save as you type. Only you and the team see it until it is sent."}
    </p>
  );
}
