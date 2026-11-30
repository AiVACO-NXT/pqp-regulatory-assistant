"use client";

import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { evaluateDraft } from "@/app/actions";
import { createSopClient, startSopSession } from "@/app/sop-actions";
import { Chips, Typing } from "@/components/draft-chat-ui";
import { btn, field, panel } from "@/components/library-ui";
import { SowChat } from "@/components/sow-chat";
import type { DraftEvaluation } from "@/lib/api";
import type { SopClient, SopPack, SopSessionSummary } from "@/lib/sop";

// Starting a draft: type what you need or pick a template, then the client, then that document's own
// questions. A typed request is matched to the documents by keywords (no AI): "QRM SOP for Kingsley"
// goes straight to the questions.

type Client = { id: string; name: string; short_name: string; status?: SopClient["status"] };
type Template = { id: string; title: string; summary: string };
export type DraftCatalogue = {
  person: string;
  sow: { templates: Template[]; clients: Client[]; rateNotice?: string } | null;
  sop: { types: SopPack[]; clients: SopClient[]; inProgress: SopSessionSummary[] } | null;
  planned: { title: string; note: string }[];
};
type Family = "sow" | "sop" | "all";
type Choice = { kind: "sow"; template: Template } | { kind: "sop"; pack: SopPack };
type Started = { kind: "sow"; evaluation: DraftEvaluation };
const NEW_CLIENT = "__new";

const GENERIC = new Set(["quality", "management", "procedure", "standard", "operating", "the", "and", "for", "of"]);

// The areas of the quality system the SOP codes start with (docs/sop-drafting-engine.md, section 4.1).
const AREAS: [string, string][] = [
  ["QS", "Quality system governance"], ["DC", "Documentation"], ["EV", "Events, investigations and improvement"],
  ["AU", "Audits and external oversight"], ["PE", "Personnel"], ["RL", "Release"],
  ["FE", "Facilities, equipment and computerised systems"], ["MA", "Materials"], ["PR", "Production and process control"],
  ["PK", "Packaging and labelling"], ["LB", "Laboratory"], ["DS", "Storage and distribution"], ["CT", "Clinical supply interface"],
];

// lower case, words only, padded: " qrm sop for kingsley "
const plain = (text: string) => ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;

// Words in a title that pick it out ("risk" for Quality risk management; "agreement" also matches
// "agreements"), and for a title of two words or more its initials ("qrm"), which must stand alone:
// a single letter or a prefix would match any word ("c" in "can").
function matches(title: string, t: string): number {
  const words = title.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const stems = words.filter((w) => w.length > 3 && !GENERIC.has(w)).map((w) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w));
  const initials = words.length > 1 ? [words.map((w) => w[0]).join("")] : [];
  return stems.filter((k) => t.includes(` ${k}`)).length + initials.filter((k) => t.includes(` ${k} `)).length;
}

export function DraftChat({ catalogue }: { catalogue: DraftCatalogue }) {
  const [family, setFamily] = useState<Family | null>(null);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [client, setClient] = useState<Client | null>(null);
  const [started, setStarted] = useState<Started | null>(null);
  const [typed, setTyped] = useState<{ text: string; reply: string | null } | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [starting, startStarting] = useTransition();
  const [adding, setAdding] = useState<{ legal: string; short: string } | null>(null);
  // the same SOP for the same client is already in progress: continue it, or start another on purpose
  const [existing, setExisting] = useState<{ session: SopSessionSummary; who: Client } | null>(null);
  const router = useRouter();

  const sopTypes = catalogue.sop?.types ?? [];
  const templates = catalogue.sow?.templates ?? [];
  const clientsFor = (c: Choice | null) => (c?.kind === "sop" ? catalogue.sop?.clients : c?.kind === "sow" ? catalogue.sow?.clients : []) ?? [];
  const canDraft = (catalogue.sop?.clients.length ?? 0) + (catalogue.sow?.clients.length ?? 0) > 0;

  function reset() {
    setFamily(null);
    setChoice(null);
    setClient(null);
    setStarted(null);
    setTyped(null);
    setAdding(null);
    setExisting(null);
    setError(null);
  }

  function start(c: Choice, who: Client, anew = false) {
    setChoice(c);
    const open = c.kind === "sop" && !anew
      ? catalogue.sop?.inProgress.find((x) => x.type === c.pack.id && x.client === who.id) : undefined;
    if (open) { setExisting({ session: open, who }); return; }
    setExisting(null);
    setClient(who);
    setError(null);
    startStarting(async () => {
      try {
        if (c.kind === "sop") {
          // an SOP is saved from the start and tied to this client for good
          const res = await startSopSession(c.pack.id, who.id);
          if (res.error !== undefined) setError(res.error);
          else router.push(`/drafts/sop/s/${res.id}`);
        } else {
          const res = await evaluateDraft(c.template.id, who.id, {});
          if (res.error !== undefined) setError(res.error);
          else setStarted({ kind: "sow", evaluation: res.evaluation });
        }
      } catch {
        setError("The draft could not be started. Try again.");
      }
    });
  }

  function addClient(c: Choice) {
    if (!adding) return;
    setError(null);
    startStarting(async () => {
      const made = await createSopClient(adding.legal.trim(), adding.short.trim());
      if (made.error !== undefined) { setError(made.error); return; }
      setAdding(null);
      start(c, made.client);
    });
  }

  // a typed request: the kind of document, the document itself and the client, where it names them
  function route(raw: string) {
    const t = plain(raw);
    // the SOP type whose title shares the most words with the request ("change control" is change
    // control, not document control)
    const pack = sopTypes.map((p) => ({ p, n: matches(p.title, t) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n)[0]?.p;
    const template = templates.find((x) => matches(x.title, t) > 0);
    const sow = /\bsow\b|statement of work|\baudit\b|\bquote\b/.test(t);
    const sop = /\bsops?\b|procedure|standard operating/.test(t) || !!pack;
    const all = /\ball\b|everything|\bother\b|\blist\b|what can/.test(t);
    const kind: Family | null = sow && !pack ? "sow" : sop ? "sop" : all ? "all" : template ? "sow" : null;
    setTyped({ text: raw, reply: !kind ? "No template matches that yet. Pick one below."
      : kind === "all" ? "Everything that can be drafted is below; what comes next is listed under it." : null });
    if (!kind) return;
    setFamily(kind);
    const c: Choice | null = kind === "sop" && (pack ?? (sopTypes.length === 1 ? sopTypes[0] : null))
      ? { kind: "sop", pack: (pack ?? sopTypes[0])! }
      : kind === "sow" && (template ?? (templates.length === 1 ? templates[0] : null))
        ? { kind: "sow", template: (template ?? templates[0])! }
        : null;
    if (!c) {
      if (kind !== "all") setTyped({ text: raw, reply: kind === "sop" ? "Which SOP? Pick one below." : "Which statement of work? Pick one below." });
      return;
    }
    setChoice(c);
    // the client, named as a whole word or words ("for Kingsley", not "king")
    const who = clientsFor(c).find((x) => [x.short_name, x.name, x.id].some((n) => plain(n).trim() && t.includes(plain(n))));
    if (who) start(c, who);
  }

  const picked = choice?.kind === "sop" ? `${choice.pack.title} SOP` : choice?.kind === "sow" ? choice.template.title : null;
  // the templates in groups: statements of work, then SOPs by area of the quality system, by title
  const groups: { title: string; options: { key: string; label: string; choice: Choice }[] }[] = [
    { title: "Statements of work", options: templates.map((x) => ({ key: x.id, label: x.title, choice: { kind: "sow", template: x } as Choice })) },
    ...[...AREAS, ["", "Other SOPs"] as [string, string]].map(([code, area]) => ({
      title: code ? `SOPs · ${area}` : area,
      options: sopTypes.filter((p) => (code ? p.id.startsWith(`${code}-`) : !AREAS.some(([c]) => p.id.startsWith(`${c}-`))))
        .sort((a, b) => a.title.localeCompare(b.title))
        .map((p) => ({ key: p.id, label: p.title, choice: { kind: "sop", pack: p } as Choice })),
    })),
  ].filter((g) => g.options.length && (family !== "sop" || g.title !== "Statements of work") && (family !== "sow" || g.title === "Statements of work"));
  const pick = (c: Choice) => { setFamily(c.kind); setChoice(c); setTyped(null); setError(null); };
  const startAgain = (
    <button type="button" onClick={reset} className={btn.ghost}>
      <RotateCcw aria-hidden className="size-3.5" /> Start again
    </button>
  );
  const notes = (
    <>
      {starting && <Typing text={client ? `Loading ${client.short_name}'s details` : "Adding the client"} />}
      {error && <p role="alert" className="rounded-lg bg-fail-bg px-3 py-2 text-sm text-fail-text">{error}</p>}
    </>
  );

  if (started && choice && client) {
    return started.kind === "sow" && choice.kind === "sow" ? (
      <SowChat key={`${choice.template.id}:${client.id}`} template={choice.template} client={client} initial={started.evaluation}
        opening={(
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-white px-5 py-3">
            <div className="flex flex-col gap-0.5">
              <p className="text-base"><span className="font-semibold text-strong">{picked}</span> <span className="text-muted">for {client.name}</span></p>
              {catalogue.sow?.rateNotice && <p className="text-xs text-muted">{catalogue.sow.rateNotice}</p>}
            </div>
            {startAgain}
          </div>
        )} />
    ) : null;
  }

  // A template is chosen: the client is the one thing left before the questions start.
  if (choice) {
    const clients = clientsFor(choice);
    return (
      <section aria-labelledby="new-draft" className={`${panel} flex flex-col gap-5 p-5 sm:p-6`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <p className="text-xs font-semibold text-faint">New draft</p>
            <h2 id="new-draft">{picked}</h2>
          </div>
          {startAgain}
        </div>
        {clients.length || choice.kind === "sop" ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold text-strong">Which client is it for?</p>
            <Chips label="Client" disabled={!!client || starting} chosen={client?.id ?? existing?.who.id ?? (adding ? NEW_CLIENT : null)}
              onPick={(key) => { setExisting(null); if (key === NEW_CLIENT) setAdding({ legal: "", short: "" }); else { setAdding(null); start(choice, clients.find((x) => x.id === key)!); } }}
              options={[
                ...clients.map((x) => ({ key: x.id, label: x.short_name,
                  note: x.name })),
                ...(choice.kind === "sop" ? [{ key: NEW_CLIENT, label: "A new client", note: "Add it to the client library" }] : []),
              ]} />
          </div>
        ) : (
          <p className="text-sm text-muted">{catalogue.person} is not on any client engagement that can draft this document.</p>
        )}
        {existing && choice.kind === "sop" && !client && (
          <div role="status" className="flex flex-col gap-3 border-t border-line-soft pt-4">
            <p className="text-sm text-body">
              A {choice.pack.title} SOP for <span className="font-semibold text-strong">{existing.who.short_name}</span> is already in
              progress: {existing.session.answered} answered so far, started by {existing.session.created_by_name}.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className={btn.primary} onClick={() => router.push(`/drafts/sop/s/${existing.session.id}`)}>Continue it</button>
              <button type="button" className={btn.secondary} disabled={starting} onClick={() => start(choice, existing.who, true)}>Start a new one</button>
            </div>
          </div>
        )}
        {adding && choice.kind === "sop" && !client && (
          <form className="grid gap-3 border-t border-line-soft pt-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); addClient(choice); }}>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-strong">Legal name</span>
              <input required minLength={2} maxLength={200} value={adding.legal} autoFocus placeholder="e.g. Northwind Biologics Ltd"
                onChange={(e) => setAdding({ ...adding, legal: e.target.value })} className={`h-11 ${field}`} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-strong">Short name</span>
              <input required minLength={2} maxLength={60} value={adding.short} placeholder="e.g. Northwind"
                onChange={(e) => setAdding({ ...adding, short: e.target.value })} className={`h-11 ${field}`} />
            </label>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <div className="flex flex-wrap items-center gap-3">
                <button type="submit" className={btn.primary} disabled={starting || adding.legal.trim().length < 2 || adding.short.trim().length < 2}>
                  Add the client and start
                </button>
                <button type="button" className={btn.secondary} onClick={() => setAdding(null)}>Cancel</button>
              </div>
              <p className="text-xs text-muted">The client joins the library straight away. The company facts you give for its first SOP are kept for the next one.</p>
            </div>
          </form>
        )}
        {notes}
      </section>
    );
  }

  return (
    <section aria-labelledby="start-draft" className={`${panel} flex flex-col gap-4 p-5 sm:p-6`}>
      <h2 id="start-draft">Start a draft</h2>
      {canDraft ? (
        <>
          <form onSubmit={(e) => { e.preventDefault(); if (text.trim().length >= 2) { route(text.trim()); setText(""); } }}
            className="flex flex-wrap items-end gap-3">
            <label className="flex min-w-0 flex-[1_1_20rem] flex-col gap-1.5 text-sm font-medium text-body">
              What do you need?
              <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} autoComplete="off"
                placeholder="e.g. QRM SOP for Kingsley" className={`h-11 text-base ${field}`} />
            </label>
            <button type="submit" disabled={text.trim().length < 2} className={btn.primary}>Start</button>
          </form>
          {typed?.reply && <p role="status" className="text-sm text-wait-text">{typed.reply}</p>}
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-muted">Or pick a template:</span>
              {(family === "sop" || family === "sow") && (
                <button type="button" onClick={() => { setFamily(null); setTyped(null); }} className="text-sm font-medium text-brand-text hover:underline">
                  Show every template
                </button>
              )}
            </div>
            {groups.map((g) => (
              <div key={g.title} className="flex flex-col gap-1.5">
                <p className="text-xs font-semibold text-faint">{g.title}</p>
                <div className="flex flex-wrap gap-2">
                  {g.options.map((o) => (
                    <button key={o.key} type="button" onClick={() => pick(o.choice)}
                      className="min-h-11 rounded-lg border border-line-control bg-white px-3.5 py-2 text-left text-sm font-semibold text-strong hover:border-brand hover:bg-brand-soft">
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {catalogue.planned.length > 0 && (
              <button type="button" aria-expanded={family === "all"} onClick={() => setFamily(family === "all" ? null : "all")}
                className="w-fit text-sm font-medium text-brand-text hover:underline">
                What else is planned
              </button>
            )}
          </div>
          {family === "all" && (
            <ul className="flex flex-col gap-1.5 border-t border-line-soft pt-3 text-sm text-muted">
              {catalogue.planned.map((n) => <li key={n.title}><span className="font-semibold text-strong">{n.title}</span>: {n.note}</li>)}
            </ul>
          )}
          {notes}
        </>
      ) : (
        <p className="text-sm text-muted">{catalogue.person} reads drafts but does not write them: drafting is open to the people on a client&apos;s engagement.</p>
      )}
    </section>
  );
}
