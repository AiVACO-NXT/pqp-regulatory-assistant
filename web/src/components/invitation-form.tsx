"use client";

import { useRef, useState, useTransition } from "react";

import { answerInvitation, submitInvitation } from "@/app/respond-actions";
import { Input, Suggestion } from "@/components/sop-editor";
import type { SopInvitationView, SopQuestion, SopValue } from "@/lib/sop";

// The client answers the questions PQP sent: each answer is saved as it is given, so the client can
// leave and come back while the link works. Sending them ends the link; the client then only sees
// that PQP is preparing the SOP.

const primary = "rounded-lg action-primary px-4 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50";

export function InvitationForm({ token, initial }: { token: string; initial: SopInvitationView }) {
  const [view, setView] = useState(initial);
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<{ message: string; issues?: { label: string; issue: string }[] } | null>(null);
  const [sent, setSent] = useState(false);
  const [sending, startSending] = useTransition();
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  function change(q: SopQuestion, value: SopValue, wait = 600) {
    setSaving((s) => ({ ...s, [q.id]: true }));
    clearTimeout(timers.current[q.id]);
    timers.current[q.id] = setTimeout(async () => {
      const res = await answerInvitation(token, q.id, value);
      setSaving((s) => ({ ...s, [q.id]: false }));
      if (res.error !== undefined) setError({ message: res.error });
      else { setError(null); setView(res.view); }
    }, wait);
  }

  function send() {
    startSending(async () => {
      const res = await submitInvitation(token);
      if (res.error !== undefined) setError({ message: res.error, issues: res.issues });
      else setSent(true);
    });
  }

  if (sent) {
    return (
      <section className="rounded-card border border-line bg-white p-6 shadow-card" role="status">
        <h1 className="text-xl font-semibold text-strong">Thank you</h1>
        <p className="mt-2 text-body">Your SOP is being prepared. PQP will present the final SOP.</p>
      </section>
    );
  }
  const busy = Object.values(saving).some(Boolean);
  const until = new Date(view.expires_at).toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  return (
    <>
      <section className="rounded-card border border-line bg-white p-6 shadow-card">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-text">{view.legal_name}</p>
        <h1 className="mt-1 text-2xl font-semibold text-strong">{view.sop} SOP: your answers</h1>
        <p className="mt-2 text-body">
          PQP is preparing this standard operating procedure for {view.client}. Please answer the questions below. Each answer is
          saved as you give it, so you can leave and come back until {until}.
        </p>
      </section>
      {view.questions.map((q, i) => (
        <section key={q.id} className="rounded-card border border-line bg-white p-5 shadow-card">
          <p className="text-xs font-semibold text-muted">Question {i + 1} of {view.questions.length}{q.policy ? " · your company's decision" : ""}</p>
          <h2 className="mt-1 font-semibold text-strong">{q.text}{!q.required && <span className="font-normal text-muted"> (optional)</span>}</h2>
          {q.help && <p className="mt-1 text-sm text-muted">{q.help}</p>}
          {q.default && q.value === null && (
            <div className="mt-3 rounded-lg bg-page p-3 text-sm">
              <p className="font-semibold text-strong">Common practice, if it suits you</p>
              {q.default.note && <p className="text-xs text-muted">{q.default.note}</p>}
              <Suggestion q={q} />
              <button type="button" onClick={() => change(q, q.default!.value, 0)}
                className="mt-2 rounded-md bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand-text ring-1 ring-brand/30">
                Use this
              </button>
            </div>
          )}
          <div className="mt-3"><Input q={q} onValue={(v) => change(q, v)} /></div>
          <p className="mt-2 text-xs text-muted" aria-live="polite">
            {saving[q.id] ? "Saving…" : q.value !== null ? (q.issue ? "" : "Saved") : ""}
          </p>
          {q.issue && q.value !== null && <p className="text-sm font-medium text-fail-text">{q.issue}</p>}
        </section>
      ))}
      {error && (
        <div role="alert" className="rounded-lg bg-fail-bg px-4 py-3 text-sm text-fail-text">
          <p className="font-semibold">{error.message}</p>
          {error.issues?.length ? <ul className="mt-1 list-disc pl-5">{error.issues.map((x) => <li key={x.label}>{x.label}</li>)}</ul> : null}
        </div>
      )}
      <section className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-white p-5 shadow-card">
        <button type="button" className={primary} disabled={busy || sending} onClick={send}>
          {sending ? "Sending…" : "Send my answers to PQP"}
        </button>
        <p className="text-sm text-muted">Once sent, the answers can no longer be changed through this link.</p>
      </section>
    </>
  );
}
