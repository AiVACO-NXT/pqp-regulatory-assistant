"use client";

import { Download, MessageSquarePlus, Upload } from "lucide-react";
import { useActionState, useState, useTransition } from "react";

import Link from "next/link";

import { addFeedback, compareVersions, decidePack, deleteReference, setFeedbackStatus, workedExample, type DecisionState, type Example } from "@/app/library-actions";
import { DraftPreview } from "@/components/draft-preview";
import { PackChanges } from "@/components/pack-changes";
import { SopPreview } from "@/components/sop-preview";
import { Pill } from "@/components/ui";
import { REGION_SHORT, STATE_TEXT, type LibraryPack, type PackComparison, type PackFeedback } from "@/lib/library";

// One knowledge pack, as an SME reviews it: its template, a worked example per region, the questions
// it asks, the requirements it cites, feedback on any item, reference templates, and the signed
// decision per region. Every action is recorded in the audit log by the API.

const TABS = [
  ["template", "Template"], ["example", "Worked example"], ["questions", "Questions"], ["requirements", "Requirements"],
  ["feedback", "Feedback"], ["references", "Reference templates"], ["approval", "Versions and approval"],
] as const;
type Tab = (typeof TABS)[number][0];

const field = "w-full rounded-lg border border-line-strong bg-white px-3 py-2 text-sm text-strong focus:border-brand";
const primary = "rounded-lg action-primary px-3.5 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50";
const quiet = "rounded-lg px-3 py-1.5 text-sm font-semibold text-brand-text ring-1 ring-inset ring-brand/30 hover:bg-brand-soft disabled:opacity-50";
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const FEEDBACK_TEXT: Record<PackFeedback["status"], string> = { open: "Open", accepted: "Accepted", not_accepted: "Not accepted", resolved: "Resolved" };

function Regions({ regions }: { regions: string[] | null }) {
  return regions
    ? <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold text-muted">{regions.map((r) => REGION_SHORT[r] ?? r).join(", ")} only</span>
    : <span className="rounded bg-sunken px-1.5 py-0.5 text-[11px] text-muted">All regions</span>;
}

export function PackView({ pack, me, initialTab, notice }: {
  pack: LibraryPack; me: string; initialTab?: string; notice?: { error?: string; ok?: string };
}) {
  const [tab, setTab] = useState<Tab>((TABS.find(([id]) => id === initialTab)?.[0]) ?? "template");
  const [commenting, setCommenting] = useState<{ kind: string; id: string; label: string } | null>(null);
  const [preset, setPreset] = useState<PackComparison | null>(null);   // a comparison asked for from a feedback item
  const [, startCompare] = useTransition();
  const compareFrom = (from: number, to: number) => {
    setTab("approval");
    startCompare(async () => {
      const out = await compareVersions(pack.id, from, to);
      if (out.error === undefined) setPreset(out.comparison);
    });
  };
  const counts: Partial<Record<Tab, number>> = { feedback: pack.feedback.filter((f) => f.status === "open").length,
    references: pack.references.filter((r) => !r.deleted_at).length, approval: pack.to_update.length };
  const open = (kind: string, id: string, label: string) => setCommenting({ kind, id, label });
  const Comment = ({ kind, id, label }: { kind: string; id: string; label: string }) => pack.can_act ? (
    <button type="button" onClick={() => open(kind, id, label)} title="Give feedback on this item"
      className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold text-brand-text hover:bg-brand-soft">
      <MessageSquarePlus aria-hidden className="size-3.5" /> Feedback
    </button>
  ) : null;
  const itemFeedback = (kind: string, id: string) => pack.feedback.filter((f) => f.item_kind === kind && f.item_id === id && f.status === "open").length;

  return (
    <div className="flex flex-col gap-4">
      {notice?.error && <p role="alert" className="rounded-lg bg-fail-bg px-3 py-2 text-sm text-fail-text">{notice.error}</p>}
      {notice?.ok && <p role="status" className="rounded-lg bg-ok-bg px-3 py-2 text-sm text-ok-text">{notice.ok}</p>}
      <div role="tablist" aria-label="Pack views" className="flex flex-wrap gap-1.5 border-b border-line pb-2">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${tab === id ? "bg-brand-soft text-brand-text ring-1 ring-brand/40" : "text-muted hover:bg-sunken"}`}>
            {label}{counts[id] ? ` (${counts[id]})` : ""}
          </button>
        ))}
      </div>

      {commenting && <FeedbackForm pack={pack} item={commenting} onDone={() => setCommenting(null)} />}

      {tab === "template" && (
        <section className="flex flex-col gap-4">
          {pack.can_act && (
            <div><button type="button" className={quiet} onClick={() => open("pack", "whole", "The whole pack")}>Give feedback on the whole pack</button></div>
          )}
          {pack.template.sections?.map((s) => (
            <article key={s.id} className={`rounded-card border border-line bg-white p-4 shadow-card ${s.parent ? "ml-6" : ""}`}>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold text-strong">{s.title}</h2>
                <Regions regions={s.regions} />
                {s.generate && <span className="text-xs text-muted">built from: {s.generate}</span>}
                {itemFeedback("section", s.id) > 0 && <Pill tone="wait">{itemFeedback("section", s.id)} open</Pill>}
                <span className="ml-auto"><Comment kind="section" id={s.id} label={s.title} /></span>
              </div>
              {s.when && <p className="mt-1 text-xs text-muted">Included when {s.when}</p>}
              <ul className="mt-2 flex flex-col gap-2">
                {s.blocks.map((b) => (
                  <li key={b.id} className="rounded-lg bg-page p-2.5 text-sm">
                    <div className="flex items-start gap-2">
                      <p className="flex-1 text-body">{b.text}</p>
                      <Comment kind="wording" id={b.id} label={b.text.slice(0, 90)} />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                      <Regions regions={b.regions} />
                      {b.when && <span>Shown when {b.when}</span>}
                      {b.basis.length > 0 && <span>Rests on {b.basis.join(", ")}</span>}
                      {itemFeedback("wording", b.id) > 0 && <Pill tone="wait">{itemFeedback("wording", b.id)} open</Pill>}
                    </div>
                  </li>
                ))}
              </ul>
            </article>
          ))}
          {pack.template.steps && (
            <article className="rounded-card border border-line bg-white p-4 shadow-card">
              <h2 className="font-semibold text-strong">Procedure steps</h2>
              <p className="text-xs text-muted">The flowchart and the numbered steps are built from these. Lanes are roles: {pack.template.roles?.map((r) => r.name).join(", ")}.</p>
              <ul className="mt-2 flex flex-col gap-2">
                {pack.template.steps.map((n) => (
                  <li key={n.id} className="rounded-lg bg-page p-2.5 text-sm">
                    <div className="flex items-start gap-2">
                      <p className="flex-1"><span className="font-semibold text-strong">{n.label ?? n.kind}</span> <span className="text-xs text-muted">({n.kind}, {n.phase})</span><br />{n.text}</p>
                      <Comment kind="step" id={n.id} label={n.label ?? n.id} />
                    </div>
                    <div className="mt-1 flex flex-wrap gap-2 text-xs text-muted"><Regions regions={n.regions} />{n.when && <span>When {n.when}</span>}</div>
                  </li>
                ))}
              </ul>
            </article>
          )}
          {pack.template.body && (
            <article className="rounded-card border border-line bg-white p-4 shadow-card">
              <h2 className="font-semibold text-strong">Template wording</h2>
              <ul className="mt-2 flex flex-col gap-2">
                {pack.template.body.map((b) => (
                  <li key={b.id} className="flex items-start gap-2 rounded-lg bg-page p-2.5 text-sm">
                    <span className="w-16 shrink-0 text-xs text-muted">{b.kind}</span>
                    <p className="flex-1 whitespace-pre-line text-body">{b.text}</p>
                    <Comment kind="wording" id={b.id} label={b.text.slice(0, 90)} />
                  </li>
                ))}
              </ul>
            </article>
          )}
        </section>
      )}

      {tab === "example" && <ExampleView pack={pack} />}

      {tab === "questions" && (
        <section className="flex flex-col gap-2">
          {pack.questions.map((q) => (
            <article key={q.id} className="rounded-card border border-line bg-white p-4 shadow-card text-sm">
              <div className="flex flex-wrap items-start gap-2">
                <p className="flex-1 font-semibold text-strong">{q.text}{!q.required && <span className="font-normal text-muted"> (optional)</span>}</p>
                <Comment kind="question" id={q.id} label={q.text} />
              </div>
              {q.help && <p className="text-muted">{q.help}</p>}
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                <Regions regions={q.regions} />
                <span>{q.type}{q.layer ? ` · layer ${q.layer}` : ""}{q.group ? ` · ${q.group}` : ""}{q.source ? ` · from ${q.source}` : ""}</span>
                {q.policy && <span className="rounded bg-accent-soft px-1.5 py-0.5 font-semibold">Client decision</span>}
                {q.when && <span>Asked when {q.when}</span>}
              </div>
              {q.options && <p className="mt-1 text-xs text-body">Options: {Object.values(q.options).join("; ")}</p>}
              {q.default && (
                <p className="mt-1 text-xs text-body">
                  {q.default.mode === "offer" ? "Suggested (offered, never applied)" : "Default"}, evidence class {q.default.class}
                  {q.default.note ? `: ${q.default.note}` : ""}
                </p>
              )}
            </article>
          ))}
        </section>
      )}

      {tab === "requirements" && (
        <section className="flex flex-col gap-2">
          {!pack.requirements.length && <p className="rounded-lg bg-page p-4 text-sm text-muted">This template cites no regulatory requirements.</p>}
          {pack.requirements.map((r) => (
            <article key={r.id} className="rounded-card border border-line bg-white p-4 shadow-card text-sm">
              <div className="flex flex-wrap items-start gap-2">
                <p className="flex-1 font-semibold text-strong">{r.source_title.split(":")[0]} {r.locator}</p>
                <Comment kind="requirement" id={r.id} label={`${r.source_title.split(":")[0]} ${r.locator}`} />
              </div>
              <blockquote className="mt-1 border-l-2 border-line pl-3 text-body">“{r.quote}”</blockquote>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                <Regions regions={r.regions} /><span>Class {r.class}</span>{r.applies_when && <span>Applies when {r.applies_when}</span>}
              </div>
            </article>
          ))}
        </section>
      )}

      {tab === "feedback" && <FeedbackList pack={pack} onNew={() => open("pack", "whole", "The whole pack")} onCompare={compareFrom} />}
      {tab === "references" && <References pack={pack} />}
      {tab === "approval" && <Approval pack={pack} me={me} preset={preset} />}
    </div>
  );
}

function FeedbackForm({ pack, item, onDone }: { pack: LibraryPack; item: { kind: string; id: string; label: string }; onDone: () => void }) {
  const [body, setBody] = useState("");
  const [proposed, setProposed] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <form className="flex flex-col gap-2 rounded-card border border-brand/40 bg-white p-4 shadow-card"
      onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await addFeedback(pack.id, item.kind, item.id, body, proposed); if (r.error !== undefined) setError(r.error); else onDone(); }); }}>
      <p className="text-sm"><span className="text-muted">Feedback on</span> <span className="font-semibold text-strong">{item.label}</span> <span className="text-xs text-muted">(version {pack.version})</span></p>
      <label className="text-sm"><span className="font-medium text-strong">Your feedback or instruction</span>
        <textarea required minLength={2} rows={3} value={body} onChange={(e) => setBody(e.target.value)} className={field} /></label>
      <label className="text-sm"><span className="font-medium text-strong">Proposed wording</span> <span className="text-muted">(optional)</span>
        <textarea rows={2} value={proposed} onChange={(e) => setProposed(e.target.value)} className={field} /></label>
      <p className="text-xs text-muted">Once posted, the text cannot be changed; only its status can.</p>
      {error && <p role="alert" className="text-sm text-fail-text">{error}</p>}
      <div className="flex gap-2"><button type="submit" disabled={busy || body.trim().length < 2} className={primary}>Post feedback</button>
        <button type="button" onClick={onDone} className={quiet}>Cancel</button></div>
    </form>
  );
}

function FeedbackList({ pack, onNew, onCompare }: { pack: LibraryPack; onNew: () => void; onCompare: (from: number, to: number) => void }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<number, string>>({});
  const act = (id: number, status: string, resolvedIn: number | null = null) => start(async () => {
    const r = await setFeedbackStatus(id, status, reasons[id] ?? "", resolvedIn);
    setError(r.error ?? null);
  });
  return (
    <section className="flex flex-col gap-3">
      {pack.can_act && <div><button type="button" className={quiet} onClick={onNew}>Give feedback on the whole pack</button></div>}
      {error && <p role="alert" className="rounded-lg bg-fail-bg px-3 py-2 text-sm text-fail-text">{error}</p>}
      {!pack.feedback.length && <p className="rounded-lg bg-page p-4 text-sm text-muted">No feedback yet. Use “Feedback” next to any item, or give feedback on the whole pack.</p>}
      {pack.feedback.map((f) => (
        <article key={f.id} className="rounded-card border border-line bg-white p-4 shadow-card text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone={f.status === "open" ? "wait" : f.status === "not_accepted" ? "fail" : "ok"}>{FEEDBACK_TEXT[f.status]}{f.resolved_in ? ` in version ${f.resolved_in}` : ""}</Pill>
            <span className="font-semibold text-strong">{f.item_label}</span>
            <span className="ml-auto text-xs text-muted">{f.author_name} · {when(f.created_at)} · on version {f.version}</span>
          </div>
          <p className="mt-2 whitespace-pre-line text-body">{f.body}</p>
          {f.proposed_text && <p className="mt-1 rounded bg-page p-2 text-body"><span className="text-xs font-semibold text-muted">Proposed wording: </span>{f.proposed_text}</p>}
          {f.item_changed_in ? (
            <p className="mt-1 text-xs text-ok-text">
              This item changed in version {f.item_changed_in}.{" "}
              <button type="button" className="font-semibold underline" onClick={() => onCompare(f.version, f.item_changed_in!)}>
                Compare version {f.version} with {f.item_changed_in}
              </button>
            </p>
          ) : f.item_kind !== "pack" && f.version < pack.version ? (
            <p className="mt-1 text-xs text-muted">This item has not changed since version {f.version}.</p>
          ) : null}
          {f.status_by_name && <p className="mt-1 text-xs text-muted">{FEEDBACK_TEXT[f.status]} by {f.status_by_name}{f.status_at ? `, ${when(f.status_at)}` : ""}{f.status_reason ? `: ${f.status_reason}` : ""}</p>}
          {pack.can_act && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {f.status !== "accepted" && <button type="button" disabled={busy} className={quiet} onClick={() => act(f.id, "accepted")}>Accept</button>}
              {f.status !== "resolved" && pack.version > f.version && (
                <button type="button" disabled={busy} className={quiet} onClick={() => act(f.id, "resolved", pack.version)}>Resolved in version {pack.version}</button>
              )}
              {f.status !== "open" && <button type="button" disabled={busy} className={quiet} onClick={() => act(f.id, "open")}>Reopen</button>}
              {f.status !== "not_accepted" && (
                <>
                  <input aria-label="Reason for not accepting" placeholder="Reason, to not accept" value={reasons[f.id] ?? ""}
                    onChange={(e) => setReasons({ ...reasons, [f.id]: e.target.value })} className={`${field} w-56`} />
                  <button type="button" disabled={busy || !(reasons[f.id] ?? "").trim()} className={quiet} onClick={() => act(f.id, "not_accepted")}>Not accepted</button>
                </>
              )}
            </div>
          )}
        </article>
      ))}
    </section>
  );
}

function References({ pack }: { pack: LibraryPack }) {
  const [deleting, setDeleting] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <section className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        Reference templates are confidential to PQP staff and never shown to clients. Their wording is never copied into
        a pack automatically. Each opening is recorded; a file is kept until someone deletes it, with a reason, and its
        record stays.
      </p>
      {pack.can_act && (
        <form action={`/library/${pack.id}/references`} method="post" encType="multipart/form-data"
          className="flex flex-col gap-2 rounded-card border border-line bg-white p-4 shadow-card">
          <label className="text-sm"><span className="font-medium text-strong">Word or PDF file</span>
            <input name="file" type="file" required accept=".pdf,.docx,.doc,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword"
              className="mt-1 block text-sm" /></label>
          <label className="text-sm"><span className="font-medium text-strong">What to take from it</span>
            <input name="note" maxLength={2000} placeholder="e.g. its risk review section and the layout of its step tables" className={field} /></label>
          <div><button type="submit" className={`${primary} inline-flex items-center gap-1.5`}><Upload aria-hidden className="size-4" /> Upload</button></div>
        </form>
      )}
      {error && <p role="alert" className="rounded-lg bg-fail-bg px-3 py-2 text-sm text-fail-text">{error}</p>}
      {!pack.references.length && <p className="rounded-lg bg-page p-4 text-sm text-muted">No reference templates yet.</p>}
      {pack.references.map((r) => (
        <article key={r.id} className="rounded-card border border-line bg-white p-4 shadow-card text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-strong">{r.filename}</span>
            <span className="text-xs text-muted">{Math.ceil(r.size_bytes / 1024)} KB · uploaded by {r.uploaded_by_name}, {when(r.uploaded_at)}</span>
            {r.deleted_at
              ? <Pill tone="fail">Deleted</Pill>
              : <a href={`/library/references/${r.id}`} className={`${quiet} ml-auto inline-flex items-center gap-1`}><Download aria-hidden className="size-3.5" /> Open</a>}
          </div>
          {r.note && <p className="mt-1 text-body">{r.note}</p>}
          <p className="mt-1 break-all font-mono text-[11px] text-muted">SHA-256 {r.sha256}</p>
          {r.deleted_at && <p className="mt-1 text-xs text-muted">Deleted by {r.deleted_by_name}, {when(r.deleted_at)}: {r.delete_reason}</p>}
          {!r.deleted_at && pack.can_act && (deleting === r.id ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input aria-label="Why the file is deleted" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is it deleted?" className={`${field} w-72`} />
              <button type="button" disabled={busy || reason.trim().length < 3} className={quiet}
                onClick={() => start(async () => { const out = await deleteReference(r.id, reason); if (out.error !== undefined) setError(out.error); else { setDeleting(null); setReason(""); } })}>
                Delete the file
              </button>
              <button type="button" className={quiet} onClick={() => setDeleting(null)}>Cancel</button>
            </div>
          ) : (
            <button type="button" className="mt-2 text-xs font-semibold text-fail-text hover:underline" onClick={() => setDeleting(r.id)}>Delete…</button>
          ))}
        </article>
      ))}
    </section>
  );
}

function ExampleView({ pack }: { pack: LibraryPack }) {
  const [region, setRegion] = useState(pack.regions[0]);
  const [example, setExample] = useState<Example | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const load = (r: string) => {
    setRegion(r);
    start(async () => {
      const out = await workedExample(pack.id, r);
      if (out.error !== undefined) setError(out.error);
      else { setError(null); setExample(out.example); }
    });
  };
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {pack.regions.length > 1 && pack.regions.map((r) => (
          <button key={r} type="button" aria-pressed={region === r && !!example} onClick={() => load(r)}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold ring-1 ring-inset ${region === r && example ? "bg-brand-soft text-brand-text ring-brand/40" : "text-body ring-line hover:bg-sunken"}`}>
            {pack.region_names[r] ?? r}
          </button>
        ))}
        {(!example || pack.regions.length === 1) && (
          <button type="button" disabled={busy} className={primary} onClick={() => load(region)}>{busy ? "Building…" : example ? "Rebuild" : "Show the worked example"}</button>
        )}
        <a href={`/library/${pack.id}/example?region=${region}`} className={`${quiet} ml-auto inline-flex items-center gap-1`}><Download aria-hidden className="size-4" /> Word file ({REGION_SHORT[region] ?? region})</a>
      </div>
      {error && <p role="alert" className="rounded-lg bg-fail-bg px-3 py-2 text-sm text-fail-text">{error}</p>}
      {busy && <p className="text-sm text-muted">Building the worked example…</p>}
      {example && !busy && (
        <>
          <p className="rounded-lg bg-wait-bg px-3 py-2 text-sm text-wait-text">{example.note}</p>
          {example.kind === "sop"
            ? <SopPreview blocks={example.preview} stamp="WORKED EXAMPLE · FICTIONAL CLIENT" />
            : <DraftPreview blocks={example.preview} stamp="WORKED EXAMPLE" />}
        </>
      )}
    </section>
  );
}

const NO_DECISION: DecisionState = { error: null, signature: null };

function Compare({ pack, preset }: { pack: LibraryPack; preset: PackComparison | null }) {
  const numbers = pack.versions.map((v) => v.version_no);
  const [from, setFrom] = useState(preset?.from ?? numbers.at(-2) ?? numbers[0]);
  const [to, setTo] = useState(preset?.to ?? numbers.at(-1) ?? numbers[0]);
  const [result, setResult] = useState<PackComparison | null>(preset);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const run = (a: number, b: number) => start(async () => {
    const out = await compareVersions(pack.id, a, b);
    if (out.error !== undefined) setError(out.error);
    else { setError(null); setResult(out.comparison); }
  });
  if (numbers.length < 2) {
    return <p className="rounded-lg bg-page p-3 text-sm text-muted">Only one version so far. When the pack changes, compare its versions here.</p>;
  }
  return (
    <div className="flex flex-col gap-3 rounded-card border border-line bg-white p-4 shadow-card">
      <h2 className="font-semibold text-strong">Compare two versions</h2>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <select aria-label="From version" value={from} onChange={(e) => setFrom(Number(e.target.value))} className={`${field} w-auto`}>
          {numbers.map((n) => <option key={n} value={n}>Version {n}</option>)}
        </select>
        <span className="text-muted">to</span>
        <select aria-label="To version" value={to} onChange={(e) => setTo(Number(e.target.value))} className={`${field} w-auto`}>
          {numbers.map((n) => <option key={n} value={n}>Version {n}</option>)}
        </select>
        <button type="button" disabled={busy || from === to} className={primary} onClick={() => run(from, to)}>{busy ? "Comparing…" : "Compare"}</button>
      </div>
      {error && <p role="alert" className="text-sm text-fail-text">{error}</p>}
      {result && !busy && (
        <>
          <p className="text-sm text-body">
            Version {result.from} to {result.to}: {result.changes.length} change{result.changes.length === 1 ? "" : "s"}
            {result.regions_changed.length ? `, affecting ${result.regions_changed.map((r) => pack.region_names[r] ?? r).join(", ")}` : ", affecting no region's content"}.
          </p>
          <PackChanges changes={result.changes} />
        </>
      )}
    </div>
  );
}

function Approval({ pack, me, preset }: { pack: LibraryPack; me: string; preset: PackComparison | null }) {
  const [state, formAction, pending] = useActionState(decidePack.bind(null, pack.id, pack.version), NO_DECISION);
  const [decision, setDecision] = useState<"approved" | "changes_requested">("approved");
  const open = pack.regions.filter((r) => pack.status[r] !== "approved");
  return (
    <section className="flex flex-col gap-4">
      {pack.can_act && (
        <form action={formAction} aria-busy={pending} className="flex flex-col gap-3 rounded-card border border-line bg-white p-4 shadow-card">
          <h2 className="font-semibold text-strong">Your decision on version {pack.version}</h2>
          <fieldset className="flex flex-wrap gap-3 text-sm">
            <legend className="mb-1 text-muted">Regions you decide for</legend>
            {pack.regions.map((r) => (
              <label key={r} className="flex items-center gap-1.5">
                <input type="checkbox" name="region" value={r} defaultChecked={open.includes(r)} />
                {pack.region_names[r] ?? r} <span className="text-xs text-muted">({STATE_TEXT[pack.status[r]]})</span>
              </label>
            ))}
          </fieldset>
          <fieldset className="flex flex-wrap gap-3 text-sm">
            <legend className="mb-1 text-muted">Decision</legend>
            <label className="flex items-center gap-1.5"><input type="radio" name="decision" value="approved" checked={decision === "approved"} onChange={() => setDecision("approved")} /> Approve</label>
            <label className="flex items-center gap-1.5"><input type="radio" name="decision" value="changes_requested" checked={decision === "changes_requested"} onChange={() => setDecision("changes_requested")} /> Request changes</label>
          </fieldset>
          <p className="text-sm text-body">
            Signing as <span className="font-semibold text-strong">{me}</span>. {decision === "approved"
              ? "Approve means: content reviewed and approved for drafting for clients in the regions chosen. Drafts for clients whose regions are all approved no longer carry the not-compliance-ready notice."
              : "Request changes means: not approved; the changes needed are recorded with your signature."}
          </p>
          <label className="text-sm"><span className="text-muted">{decision === "approved" ? "Comment (optional)" : "Changes needed (required)"}</span>
            <textarea name="reason" rows={2} maxLength={2000} className={field} /></label>
          <label className="text-sm"><span className="text-muted">Your signing password</span>
            <input name="password" type="password" required autoComplete="current-password" className={field} /></label>
          {state.error && <p role="alert" className="rounded-lg bg-fail-bg px-3 py-2 text-sm text-fail-text">{state.error}</p>}
          {state.signature && <p role="status" className="rounded-lg bg-ok-bg px-3 py-2 text-sm text-ok-text">{state.signature}</p>}
          <div><button type="submit" disabled={pending} className={primary}>{pending ? "Signing…" : "Sign"}</button></div>
        </form>
      )}
      <Compare key={preset ? `${preset.from}-${preset.to}` : "latest"} pack={pack} preset={preset} />
      <div className="flex flex-col gap-2 rounded-card border border-line bg-white p-4 shadow-card">
        <h2 className="font-semibold text-strong">Documents to update ({pack.to_update.length})</h2>
        {pack.to_update.length ? (
          <ul className="flex flex-col divide-y divide-line-soft text-sm">
            {pack.to_update.map((d) => (
              <li key={d.seq} className="flex flex-wrap items-center gap-2 py-2">
                <Link href={`/drafts/${d.seq}`} className="font-semibold text-brand-text hover:underline">{d.number}</Link>
                <span className="text-body">{d.client_name} ({d.regions.map((r) => REGION_SHORT[r] ?? r).join(", ")})</span>
                <span className="ml-auto text-xs text-muted">
                  {d.from_version ? `built from version ${d.from_version}; ${d.count} change${d.count === 1 ? "" : "s"} for its regions in approved version ${d.to_version}` : d.note}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">None: every draft and issued document is built from the latest version approved for its client&apos;s regions.</p>
        )}
      </div>
      <h2 className="font-semibold text-strong">Versions</h2>
      <ol className="flex flex-col gap-3">
        {[...pack.versions].reverse().map((v) => (
          <li key={v.version_no} className="rounded-card border border-line bg-white p-4 shadow-card text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-strong">Version {v.version_no}</span>
              <span className="text-muted">({v.label}) · {when(v.created_at)}</span>
              {v.version_no !== pack.version && <Pill tone="neutral">Superseded</Pill>}
            </div>
            <p className="mt-1 text-body">{v.summary}</p>
            <p className="mt-1 break-all font-mono text-[11px] text-muted">SHA-256 {v.sha256}</p>
            {v.decisions.length > 0 && (
              <ul className="mt-2 flex flex-col gap-1">
                {v.decisions.map((d) => (
                  <li key={d.id} className="text-xs text-body">
                    <span className={`font-semibold ${d.decision === "approved" ? "text-ok-text" : "text-fail-text"}`}>{REGION_SHORT[d.region] ?? d.region}: {d.decision === "approved" ? "approved" : "changes requested"}</span>
                    {" "}by {d.signer_name}, {when(d.signed_at)}{d.carried_from ? ` (carried over from version ${d.carried_from}: this version did not change its content)` : ""}
                    {d.reason ? `. ${d.reason}` : ""} · audit #{d.audit_seq}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
