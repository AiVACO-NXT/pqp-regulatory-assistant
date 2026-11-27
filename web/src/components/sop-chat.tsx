"use client";

import { Check, Copy, Send, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { confirmSopClient, generateSopSession, inviteSopClient, saveSopAnswers, viewSopSession } from "@/app/sop-actions";
import { Actions, Assistant, ByToggle, primary, reveal, secondary, Typing, User, type By } from "@/components/draft-chat-ui";
import { SopDiagram } from "@/components/sop-diagram";
import { Checks, Input, Suggestion } from "@/components/sop-editor";
import { SopPreview } from "@/components/sop-preview";
import { CLASS_TEXT, SOURCE_TEXT, type SopQuestion, type SopRow, type SopSessionView, type SopValue } from "@/lib/sop";
import type { Layout } from "@/lib/sop-layout";

// An SOP being built for one client, as a conversation. The SOP is saved on the server and tied to
// its client from the start: every answer is sent with the client shown here and refused if the SOP
// belongs to another, so one client's answers can never reach another client's SOP. What the client's
// profile already answers is shown once to confirm; every other question is asked in turn, with the
// pack's suggestion offered (never applied). Questions can be sent to the client with a 24-hour
// link; the client's answers come back here, marked as given by the client, for review. Nothing is
// written by AI.

type Kind = "confirm" | "ask";
type Step = { key: string; section: string; kind: Kind; ids: string[] };
type Given = { value: SopValue; by: By; note: string | null };

const SECTIONS = [
  { id: "profile", layers: ["L1", "L2", "L3", "L4"], title: "Company facts" },
  { id: "policies", layers: ["L5"], title: "The client's risk policies" },
  { id: "sop", layers: ["L6"], title: "This SOP" },
];

function kindOf(q: SopQuestion): Kind {
  return q.value !== null && q.source !== "answer" && !q.issue ? "confirm" : "ask";
}

function show(q: SopQuestion): string {
  const v = q.value;
  if (v === null || v === undefined) return "Not answered";
  if (q.type === "bool") return v ? "Yes" : "No";
  if (q.type === "choice") return q.options?.[String(v)] ?? String(v);
  if (q.type === "multi") return (v as string[]).map((x) => q.options?.[x] ?? x).join("; ");
  if (q.type === "table") return `${(v as SopRow[]).length} rows`;
  if (q.type === "roles") {
    const map = v as Record<string, string>;
    return (q.roles ?? []).map((r) => `${r.name}: ${map[r.role] ?? "not given"}`).join("\n");
  }
  if (q.type === "sop_refs") {
    const map = v as Record<string, string>;
    return Object.entries(q.sop_types ?? {}).map(([k, label]) => `${label}: ${map[k] || "not yet written"}`).join("\n");
  }
  return String(v);
}

function Value({ q }: { q: SopQuestion }) {
  if (q.type === "table" && Array.isArray(q.value)) {
    return (
      <table className="mt-0.5 w-full border-collapse text-xs">
        <tbody>
          {(q.value as SopRow[]).map((r, i) => (
            <tr key={i}>{(q.columns ?? []).map((c) => <td key={c.key} className="border border-current/25 px-1.5 py-0.5 align-top">{c.options?.[String(r[c.key])] ?? String(r[c.key] ?? "")}</td>)}</tr>
          ))}
        </tbody>
      </table>
    );
  }
  return <>{show(q)}</>;
}

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function SopChat({ initial, initialLayout }: { initial: SopSessionView; initialLayout: Layout | null }) {
  const [view, setView] = useState(initial);
  const [layout, setLayout] = useState(initialLayout);
  const sessionId = initial.session.id;
  const client = view.client_record;                          // the client never changes for this SOP
  const [kinds, setKinds] = useState<Record<string, Kind>>(() =>
    Object.fromEntries(initial.questions.filter((q) => q.visible).map((q) => [q.id, kindOf(q)])));
  // a reopened SOP starts from what was answered already
  const [done, setDone] = useState<string[]>(() => initial.questions.filter((q) => q.visible && q.source === "answer").map((q) => q.id));
  const [order, setOrder] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [opened, setOpened] = useState<string[]>([]);
  const [by, setBy] = useState<By>("consultant");
  const [note, setNote] = useState<{ id: string; text: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const pending = useRef(false);
  const queued = useRef<Record<string, Given>>({});
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"document" | "flowchart" | "checks">("document");
  const [active, setActive] = useState<string | null>(null);
  const [inviting, setInviting] = useState<{ chosen: string[]; link: string | null; expires: string | null } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, startBusy] = useTransition();
  const latest = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const router = useRouter();

  function apply(next: SopSessionView, nextLayout: Layout | null) {
    setView(next);
    setLayout(nextLayout);
    setKinds((prev) => {
      const add = { ...prev };
      for (const q of next.questions) if (q.visible && !(q.id in add)) add[q.id] = kindOf(q);
      return add;
    });
  }

  useEffect(() => () => {
    latest.current += 1;
    if (timer.current) clearTimeout(timer.current);
  }, []);

  // while the client has an open link, look for its answers every half minute
  const waiting = view.invitation?.status === "open";
  useEffect(() => {
    if (!waiting) return;
    const every = setInterval(async () => {
      if (pending.current) return;
      const res = await viewSopSession(sessionId, client.id);
      if (res.error === undefined && !pending.current) apply(res.view, res.layout);
    }, 30000);
    return () => clearInterval(every);
  }, [waiting, sessionId, client.id]);

  function save(patch: Record<string, Given>) {
    queued.current = { ...queued.current, ...patch };
    pending.current = true;
    setChecking(true);
    setError(null);
    const request = ++latest.current;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const send = queued.current;
      queued.current = {};
      try {
        const res = await saveSopAnswers(sessionId, client.id, send);
        if (res.error !== undefined) setError(res.error);
        else if (request === latest.current) apply(res.view, res.layout);
      } catch {
        setError("The answer could not be saved. Try again.");
      } finally {
        if (request === latest.current) {
          pending.current = false;
          setChecking(false);
          setAdvancing(false);
        }
      }
    }, 350);
  }

  const questions = new Map(view.questions.map((q) => [q.id, q]));
  const steps: Step[] = [];
  for (const s of SECTIONS) {
    const qs = view.questions.filter((q) => q.visible && s.layers.includes(q.layer));
    const confirm = qs.filter((q) => kinds[q.id] === "confirm");
    if (confirm.length) steps.push({ key: `confirm:${s.id}`, section: s.id, kind: "confirm", ids: confirm.map((q) => q.id) });
    for (const q of qs.filter((x) => kinds[x.id] !== "confirm")) steps.push({ key: q.id, section: s.id, kind: "ask", ids: [q.id] });
  }
  const withClient = new Set(waiting ? view.invitation!.questions : []);
  const settled = (s: Step) => s.ids.every((id) => done.includes(id));
  const sentAway = (s: Step) => s.ids.every((id) => withClient.has(id) && questions.get(id)?.value === null);
  const next = steps.find((s) => !settled(s) && !sentAway(s));
  const shownKeys = [...new Set([...order, ...steps.filter((s) => settled(s)).map((s) => s.key)])];
  const history = shownKeys.map((k) => steps.find((s) => s.key === k)).filter((s): s is Step => !!s && settled(s));
  const editable = view.session.can_edit;

  function settle(step: Step) {
    setAdvancing(pending.current);
    setDone((prev) => [...new Set([...prev, ...step.ids])]);
    setOrder((prev) => (prev.includes(step.key) ? prev : [...prev, step.key]));
    setEditing(null);
    setNote(null);
    reveal("sop-chat-end");
  }
  function answer(q: SopQuestion, value: SopValue, step?: Step) {
    const keep = note?.id === q.id ? note.text : view.session.answers[q.id]?.note ?? null;
    save({ [q.id]: { value, by, note: keep || null } });
    if (step) settle(step);
  }
  function pick(id: string) {
    const step = steps.find((s) => s.ids.includes(id));
    if (!step) return;
    if (settled(step)) setEditing(step.key);
    reveal(`turn-${step.key}`);
  }
  function generate() {
    startBusy(async () => {
      const out = await generateSopSession(sessionId, client.id);
      if (out.error !== undefined) setError(out.error);
      else router.push(`/drafts/${out.seq}`);
    });
  }
  function confirmProfile() {
    startBusy(async () => {
      const out = await confirmSopClient(client.id, sessionId);
      if (out.error !== undefined) { setError(out.error); return; }
      const res = await viewSopSession(sessionId, client.id);
      if (res.error === undefined) apply(res.view, res.layout);
    });
  }
  function openInvite() {
    // suggested: the company facts and the client's own decisions that are not answered yet
    const chosen = view.questions.filter((q) => q.visible && q.value === null && (q.policy || ["L1", "L2", "L3", "L4"].includes(q.layer))).map((q) => q.id);
    setInviting({ chosen, link: null, expires: null });
    setCopied(false);
  }
  function createInvite() {
    if (!inviting) return;
    startBusy(async () => {
      const out = await inviteSopClient(sessionId, client.id, inviting.chosen);
      if (out.error !== undefined) { setError(out.error); return; }
      setInviting({ ...inviting, link: `${window.location.origin}/respond/${out.token}`, expires: out.expires_at });
      const res = await viewSopSession(sessionId, client.id);
      if (res.error === undefined) apply(res.view, res.layout);
    });
  }

  const intro: Record<string, string> = {
    profile: `First, ${client.short_name}'s company facts: they decide which requirements and which text apply.`,
    policies: "Next, the client's risk policies. They are the client's own decisions. For each I can suggest industry practice (not SME-validated); accept it, enter the client's own, or send it to the client.",
    sop: "Last, the questions for this SOP.",
  };
  const introduced = new Set<string>();
  const sectionIntro = (section: string) => {
    if (introduced.has(section)) return null;
    introduced.add(section);
    return <p className="text-sm text-muted">{intro[section]}</p>;
  };

  // a turn of the conversation (a plain function, not a component: inputs keep their focus while saving)
  function turn(step: Step, live: boolean) {
    const qs = step.ids.map((id) => questions.get(id)).filter((q): q is SopQuestion => !!q);
    const open = editable && (editing === step.key || (live && opened.includes(step.key)));
    const label = live && <p className="text-xs font-semibold uppercase tracking-wide text-brand-text">{client.short_name} · {view.pack.title}</p>;
    if (step.kind === "confirm") {
      return (
        <Assistant id={`turn-${step.key}`}>
          {label}
          {sectionIntro(step.section)}
          <p className="font-medium text-strong">
            {step.section === "profile" ? `This is what ${client.short_name}'s profile says.` : "These follow from the profile and standard practice."}
            {live && !open ? " Is it right?" : ""}
          </p>
          <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
            {qs.map((q) => (
              <div key={q.id} className="contents">
                <dt className="text-muted">{q.text}</dt>
                <dd className="whitespace-pre-line text-strong">
                  {show(q)}
                  {q.source && <span className="ml-1.5 rounded bg-sunken px-1.5 py-0.5 text-[11px] text-muted">{q.source === "answer" && q.by === "client" ? "Given by the client" : SOURCE_TEXT[q.source]}</span>}
                </dd>
              </div>
            ))}
          </dl>
          {open ? (
            <>
              <div className="flex flex-col divide-y divide-line-soft rounded-lg border border-line-soft">
                {qs.map((q) => (
                  <div key={q.id} className="p-3">
                    <p className="mb-1.5 text-sm font-medium text-strong">{q.text}</p>
                    <Input q={q} onValue={(v) => answer(q, v)} />
                    {q.issue && <p className="mt-1 text-sm font-medium text-fail-text">{q.issue}</p>}
                  </div>
                ))}
              </div>
              <Actions>
                <button type="button" className={primary} disabled={checking || qs.some((q) => q.issue)} onClick={() => settle(step)}>Done</button>
              </Actions>
            </>
          ) : live && editable ? (
            <Actions>
              <button type="button" className={primary} disabled={checking} onClick={() => settle(step)}>That&apos;s right</button>
              <button type="button" className={secondary} onClick={() => setOpened((p) => [...p, step.key])}>Change something</button>
            </Actions>
          ) : null}
        </Assistant>
      );
    }
    const q = qs[0];
    if (!q) return null;
    const offered = q.default && q.default.mode === "offer" && q.value === null && !opened.includes(step.key);
    const chips = q.type === "choice" || q.type === "bool";
    const fromClient = q.source === "answer" && q.by === "client";
    return (
      <Assistant id={`turn-${step.key}`}>
        {label}
        {sectionIntro(step.section)}
        <p className="font-medium text-strong">
          {q.text}
          {!q.required && <span className="font-normal text-muted"> (optional)</span>}
          {q.policy && <span className="ml-2 rounded bg-accent-soft px-1.5 py-0.5 align-middle text-xs font-semibold text-muted">Client decision</span>}
        </p>
        {live && fromClient && <p className="text-sm text-ok-text">The client answered this. Check it, then continue.</p>}
        {q.help && (live || open) && <p className="text-sm text-muted">{q.help}</p>}
        {editable && (live || open) && (offered ? (
          <div className="rounded-lg bg-page p-3 text-sm">
            <p className="font-semibold text-strong">Suggestion ({CLASS_TEXT[q.default!.class] ?? q.default!.class})</p>
            {q.default!.note && <p className="text-xs text-muted">{q.default!.note}</p>}
            <div className="text-sm"><Suggestion q={q} /></div>
            <Actions>
              <button type="button" className={primary} disabled={checking} onClick={() => answer(q, q.default!.value, step)}>Use the suggestion</button>
              <button type="button" className={secondary} onClick={() => setOpened((p) => [...p, step.key])}>Enter the client&apos;s own</button>
            </Actions>
          </div>
        ) : (
          <>
            {fromClient && live && <div className="rounded-lg bg-page p-2.5 text-sm text-strong"><Value q={q} /></div>}
            <Input q={q} onValue={(v) => answer(q, v, chips && !open && !fromClient ? step : undefined)} />
            {q.issue && q.value !== null && <p className="text-sm font-medium text-fail-text">{q.issue}</p>}
            {note?.id === q.id && (
              <input aria-label="Note on this answer" autoFocus placeholder="Note, e.g. client email of 3 March" value={note.text}
                onChange={(e) => setNote({ id: q.id, text: e.target.value })}
                className="rounded-md border border-line px-2 py-1 text-sm" />
            )}
            {(!chips || open || fromClient) && (
              <Actions>
                <button type="button" className={primary} disabled={checking || q.value === null || !!q.issue}
                  onClick={() => { if (note?.id === q.id) answer(q, q.value); settle(step); }}>
                  {open ? "Done" : "Continue"}
                </button>
                {!q.required && q.value === null && !open && (
                  <button type="button" className={secondary} onClick={() => settle(step)}>Skip</button>
                )}
                {note?.id !== q.id && (
                  <button type="button" className="text-xs font-semibold text-brand-text hover:underline"
                    onClick={() => setNote({ id: q.id, text: view.session.answers[q.id]?.note ?? "" })}>
                    Add a note
                  </button>
                )}
              </Actions>
            )}
          </>
        ))}
      </Assistant>
    );
  }

  const issues = view.issues;
  const warnings = view.warnings;
  const selected = view.procedure.nodes.find((n) => n.id === active);
  const laneLabel = new Map(view.procedure.lanes.map((l) => [l.id, l.label]));
  const inv = view.invitation;
  const sections = SECTIONS.map((s) => ({ ...s, qs: view.questions.filter((q) => q.visible && s.layers.includes(q.layer)) }));

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <section aria-label="Conversation" className="flex min-w-0 flex-col gap-3">
        {/* whose SOP this is, always in view */}
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-brand/30 bg-brand-soft px-4 py-2.5 text-sm shadow-card">
          <UserRound aria-hidden className="size-4 text-brand-text" />
          <span className="text-muted">SOP for</span>
          <strong className="text-strong">{client.legal_name}</strong>
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${client.status === "confirmed" ? "bg-ok-bg text-ok-text" : "bg-wait-bg text-wait-text"}`}>
            {client.status === "confirmed" ? "In the client library" : "New client: profile to confirm"}
          </span>
          {editable && (
            <button type="button" onClick={openInvite} className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-brand-text ring-1 ring-inset ring-brand/30 hover:bg-white">
              <Send aria-hidden className="size-3.5" /> Ask the client
            </button>
          )}
        </div>

        {client.status === "pending" && (
          <Assistant>
            <p className="text-sm">
              <strong className="text-strong">{client.short_name}</strong> is a new client, added by {client.created_by_name ?? "a PQP person"}.
              A PQP person other than {client.created_by_name ?? "them"} must confirm its profile (its company facts) before the SOP
              can be generated. Once confirmed, its next SOPs start from this profile.
            </p>
            {client.can_confirm && (
              <Actions>
                <button type="button" className={primary} disabled={busy} onClick={confirmProfile}>Confirm {client.short_name}&apos;s profile</button>
              </Actions>
            )}
          </Assistant>
        )}

        {inviting && (
          <Assistant>
            {inviting.link ? (
              <>
                <p className="font-medium text-strong">Here is the link for {client.short_name}.</p>
                <div className="flex items-center gap-2 rounded-lg bg-page p-2">
                  <code className="min-w-0 flex-1 truncate text-xs text-strong">{inviting.link}</code>
                  <button type="button" className={secondary} onClick={async () => { await navigator.clipboard.writeText(inviting.link!); setCopied(true); }}>
                    {copied ? <><Check aria-hidden className="mr-1 inline size-3.5" />Copied</> : <><Copy aria-hidden className="mr-1 inline size-3.5" />Copy</>}
                  </button>
                </div>
                <p className="text-sm text-muted">
                  Send it from your own email. It opens only these {inviting.chosen.length} questions of this SOP and works until {when(inviting.expires!)} (24 hours);
                  the client can save and come back until then. The link is shown only now, and a new link replaces it.
                </p>
                <Actions><button type="button" className={secondary} onClick={() => setInviting(null)}>Close</button></Actions>
              </>
            ) : (
              <>
                <p className="font-medium text-strong">Which questions should {client.short_name} answer?</p>
                <p className="text-sm text-muted">Suggested: the company facts and the client&apos;s own decisions not answered yet. The client sees only these.</p>
                <div className="flex max-h-80 flex-col gap-3 overflow-y-auto rounded-lg border border-line-soft p-3">
                  {sections.filter((s) => s.qs.length).map((s) => (
                    <fieldset key={s.id}>
                      <legend className="text-xs font-semibold uppercase tracking-wide text-muted">{s.title}</legend>
                      {s.qs.map((q) => (
                        <label key={q.id} className="mt-1 flex items-start gap-2 text-sm text-body">
                          <input type="checkbox" className="mt-1" checked={inviting.chosen.includes(q.id)}
                            onChange={(e) => setInviting({ ...inviting, chosen: e.target.checked ? [...inviting.chosen, q.id] : inviting.chosen.filter((x) => x !== q.id) })} />
                          <span>{q.text}{q.value !== null && <span className="text-xs text-muted"> (answered)</span>}</span>
                        </label>
                      ))}
                    </fieldset>
                  ))}
                </div>
                <Actions>
                  <button type="button" className={primary} disabled={busy || !inviting.chosen.length} onClick={createInvite}>
                    Create a 24-hour link ({inviting.chosen.length})
                  </button>
                  <button type="button" className={secondary} onClick={() => setInviting(null)}>Cancel</button>
                </Actions>
              </>
            )}
          </Assistant>
        )}

        {inv && !inviting?.link && (
          <p className={`rounded-lg px-3 py-2 text-sm ${inv.status === "answered" ? "bg-ok-bg text-ok-text" : inv.status === "open" ? "bg-wait-bg text-wait-text" : "bg-sunken text-muted"}`} aria-live="polite">
            {inv.status === "open" && `Waiting for ${client.short_name} to answer ${inv.questions.length} question${inv.questions.length === 1 ? "" : "s"} (link sent by ${inv.created_by_name}, works until ${when(inv.expires_at)}). Their answers appear here.`}
            {inv.status === "answered" && `${client.short_name} sent their answers on ${when(inv.submitted_at!)}. Review each one below.`}
            {inv.status === "expired" && `The link sent on ${when(inv.created_at)} expired before ${client.short_name} sent their answers. Use "Ask the client" for a new link.`}
          </p>
        )}

        <Assistant>
          <p>
            Let&apos;s draft the <strong className="text-strong">{view.pack.title}</strong> SOP for {client.short_name}. I&apos;ll ask what the
            knowledge pack needs, one question at a time; the draft on the right fills in as we go, and every answer is saved.
          </p>
          <p className="text-sm text-fail-text">{view.pack.notice}</p>
          {editable && <ByToggle by={by} onBy={setBy} />}
        </Assistant>
        {history.map((step) => {
          const qs = step.ids.map((id) => questions.get(id)).filter((q): q is SopQuestion => !!q);
          const changed = qs.filter((q) => q.source === "answer");
          const change = editable ? () => setEditing(step.key) : undefined;
          return (
            <div key={step.key} className="flex flex-col gap-2">
              {turn(step, false)}
              {editing !== step.key && (
                step.kind === "confirm"
                  ? <User onChange={change}>{changed.length ? `Changed: ${changed.map((q) => q.text.replace(/\?$/, "")).join("; ")}` : "That’s right"}</User>
                  : <User onChange={change} by={qs[0]?.source === "answer" ? qs[0].by : null}>
                      {qs[0] && qs[0].value === null ? "Skipped" : qs[0] ? <Value q={qs[0]} /> : null}
                    </User>
              )}
            </div>
          );
        })}
        {view.session.draft_seq ? (
          <Assistant>
            <p className="font-medium text-strong">This SOP has been generated.</p>
            <Link href={`/drafts/${view.session.draft_seq}`} className={`${primary} w-fit`}>Open the draft</Link>
          </Assistant>
        ) : advancing ? <Typing text="Saving" /> : next ? <div key={next.key}>{turn(next, true)}</div> : (
          <Assistant id="turn-finish">
            {waiting && <p className="text-sm text-muted">The questions sent to {client.short_name} are still open.</p>}
            {view.ready ? (
              <>
                <p className="font-medium text-strong">That&apos;s everything the SOP needs.</p>
                {warnings.length > 0 && <p className="text-sm text-muted">{warnings.length} point{warnings.length === 1 ? "" : "s"} to confirm with the client {warnings.length === 1 ? "is" : "are"} listed under Checks.</p>}
                <Actions>
                  <button type="button" className={primary} disabled={busy || checking} onClick={generate}>
                    {busy ? "Generating…" : "Generate the Word draft"}
                  </button>
                </Actions>
                <p className="text-xs text-muted">Generating records every value, who gave it and the pack version, then sends the draft for internal review. PQP then presents the final SOP to the client.</p>
              </>
            ) : (
              <>
                <p className="font-medium text-strong">{waiting ? "Meanwhile, these still stop the draft:" : "Almost there. These still stop the draft:"}</p>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {issues.map((i, k) => <li key={k}><span className="font-semibold text-strong">{i.label}</span>: {i.message}</li>)}
                </ul>
              </>
            )}
          </Assistant>
        )}
        {error && <p role="alert" className="rounded-lg bg-fail-bg px-3 py-2 text-sm text-fail-text">{error}</p>}
        <p id="sop-chat-end" className="text-xs text-muted">
          {checking ? "Saving…" : `Saved ${when(view.session.updated_at)}.`} You can leave and come back from Draft a document.
        </p>
      </section>

      <section aria-label="Draft" className="flex min-w-0 flex-col gap-3 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Draft views">
          {([["document", "Document"], ["flowchart", "Flowchart"], ["checks", `Checks${issues.length ? ` (${issues.length})` : ""}`]] as const).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${tab === id ? "bg-brand-soft text-brand-text ring-1 ring-brand/40" : "text-muted hover:bg-sunken"}`}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-xs text-muted" aria-live="polite">{checking ? "Saving…" : view.ready ? "Ready to generate" : `${issues.length} to resolve`}</span>
        </div>
        {tab === "document" && (
          <SopPreview blocks={view.preview} stamp="DRAFT SOP · NOT COMPLIANCE-READY" onPick={pick} onStep={setActive} activeNode={active} />
        )}
        {tab === "flowchart" && (layout ? (
          <>
            <SopDiagram procedure={view.procedure} layout={layout} active={active} onSelect={setActive} height={480} />
            <div className="rounded-xl border border-line bg-white p-4 text-sm" aria-live="polite">
              {selected ? (
                <>
                  <p className="font-semibold text-strong">{selected.step ? `Step ${selected.step}` : selected.kind === "start" ? "Start" : "End"} · {laneLabel.get(selected.lane)}</p>
                  <p className="mt-1 text-body">{selected.text}</p>
                </>
              ) : (
                <p className="text-muted">Select a step to read its full instruction. Each lane is one of the client&apos;s roles; the procedure reads left to right, dashed lines are loops back.</p>
              )}
            </div>
          </>
        ) : (
          <p className="rounded-xl border border-dashed border-line-strong bg-white p-4 text-sm text-muted">
            The flowchart is drawn once the procedure is complete: it needs the client&apos;s levels of formality first.
          </p>
        ))}
        {tab === "checks" && <Checks evaluation={view} onPick={pick} />}
      </section>
    </div>
  );
}
