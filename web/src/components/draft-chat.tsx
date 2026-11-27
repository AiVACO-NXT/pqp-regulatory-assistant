"use client";

import { ArrowUp, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { evaluateDraft } from "@/app/actions";
import { createSopClient, startSopSession } from "@/app/sop-actions";
import { Actions, Assistant, Chips, primary, secondary, Typing, User } from "@/components/draft-chat-ui";
import { SowChat } from "@/components/sow-chat";
import type { DraftEvaluation } from "@/lib/api";
import type { SopClient, SopPack } from "@/lib/sop";

// Drafting starts as a conversation: what the person is looking for, which document, which client,
// then that document's own questions. A typed request is matched to the documents by keywords (no
// AI): "QRM SOP for Kingsley" goes straight to the questions.

type Client = { id: string; name: string; short_name: string; status?: SopClient["status"] };
type Template = { id: string; title: string; summary: string };
export type DraftCatalogue = {
  person: string;
  sow: { templates: Template[]; clients: Client[] } | null;
  sop: { types: SopPack[]; clients: SopClient[] } | null;
  planned: { title: string; note: string }[];
};
type Family = "sow" | "sop" | "all";
type Choice = { kind: "sow"; template: Template } | { kind: "sop"; pack: SopPack };
type Started = { kind: "sow"; evaluation: DraftEvaluation };
const NEW_CLIENT = "__new";

const FAMILY_TEXT: Record<Family, string> = {
  sow: "A statement of work",
  sop: "A standard operating procedure",
  all: "Show me everything you can draft",
};
const GENERIC = new Set(["quality", "management", "procedure", "standard", "operating", "the", "and", "for", "of"]);

// words in a title that pick it out ("risk" for Quality risk management), and its initials ("qrm")
function keywords(title: string): string[] {
  const words = title.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  return [...words.filter((w) => w.length > 3 && !GENERIC.has(w)), words.map((w) => w[0]).join("")];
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
    setError(null);
  }

  function chooseFamily(f: Family) {
    setFamily(f);
    // with one document of the kind there is nothing to choose: go straight to the client
    if (f === "sop" && sopTypes.length === 1) setChoice({ kind: "sop", pack: sopTypes[0] });
    if (f === "sow" && templates.length === 1) setChoice({ kind: "sow", template: templates[0] });
  }

  function start(c: Choice, who: Client) {
    setChoice(c);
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
    const t = ` ${raw.toLowerCase()} `;
    const pack = sopTypes.find((p) => keywords(p.title).some((k) => t.includes(` ${k} `) || t.includes(` ${k}`)));
    const template = templates.find((x) => keywords(x.title).some((k) => t.includes(` ${k}`)));
    const sow = /\bsow\b|statement of work|\baudit\b|\bquote\b/.test(t);
    const sop = /\bsops?\b|procedure|standard operating/.test(t) || !!pack;
    const all = /\ball\b|everything|\bother\b|\blist\b|what can/.test(t);
    const kind: Family | null = sow && !pack ? "sow" : sop ? "sop" : all ? "all" : template ? "sow" : null;
    setTyped({ text: raw, reply: kind ? null : "I can draft an audit statement of work or a quality risk management SOP so far. Choose one below, or ask for everything I can draft." });
    if (!kind) return;
    setFamily(kind);
    const c: Choice | null = kind === "sop" && (pack ?? (sopTypes.length === 1 ? sopTypes[0] : null))
      ? { kind: "sop", pack: (pack ?? sopTypes[0])! }
      : kind === "sow" && (template ?? (templates.length === 1 ? templates[0] : null))
        ? { kind: "sow", template: (template ?? templates[0])! }
        : null;
    if (!c) return;
    setChoice(c);
    const who = clientsFor(c).find((x) => [x.short_name, x.name, x.id].some((n) => t.includes(n.toLowerCase())));
    if (who) start(c, who);
  }

  const picked = choice?.kind === "sop" ? choice.pack.title : choice?.kind === "sow" ? choice.template.title : null;
  const opening = (
    <>
      <Assistant>
        <p className="font-medium text-strong">What are you looking for?</p>
        {canDraft ? (
          <Chips label="Kind of document" chosen={family} disabled={!!family}
            onPick={chooseFamily}
            options={[
              { key: "sow", label: "Statement of work (SOW)", note: templates.map((x) => x.title).join(", ") || "None available" },
              { key: "sop", label: "Standard operating procedure (SOP)", note: sopTypes.map((p) => p.title).join(", ") || "None available" },
              { key: "all", label: "All documents", note: "What can be drafted now and what is planned" },
            ]} />
        ) : (
          <p className="text-sm text-muted">{catalogue.person} reads drafts but does not write them: drafting is open to the people on a client&apos;s engagement.</p>
        )}
      </Assistant>
      {typed && <User>{typed.text}</User>}
      {typed?.reply && <Assistant><p>{typed.reply}</p></Assistant>}
      {family && (!typed || typed.reply) && <User>{FAMILY_TEXT[family]}</User>}

      {family === "all" && (
        <Assistant>
          <p className="font-medium text-strong">This is what I can draft now. Choose one to start:</p>
          <Chips label="Document" disabled={!!choice} chosen={choice ? (choice.kind === "sop" ? choice.pack.id : choice.template.id) : null}
            onPick={(key) => {
              const pack = sopTypes.find((p) => p.id === key);
              const template = templates.find((x) => x.id === key);
              if (pack) setChoice({ kind: "sop", pack });
              else if (template) setChoice({ kind: "sow", template });
            }}
            options={[
              ...templates.map((x) => ({ key: x.id, label: x.title, note: x.summary })),
              ...sopTypes.map((p) => ({ key: p.id, label: `${p.title} SOP`, note: `${p.summary} Knowledge pack pending SME approval.` })),
            ]} />
          <p className="text-sm font-medium text-strong">Planned, not yet available:</p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
            {catalogue.planned.map((n) => <li key={n.title}><span className="font-semibold text-strong">{n.title}</span>: {n.note}</li>)}
          </ul>
        </Assistant>
      )}
      {family === "sop" && (
        <Assistant>
          {sopTypes.length === 1 ? (
            <p>So far I can draft one kind of SOP: <strong className="text-strong">{sopTypes[0].title}</strong>. Other SOP types are planned.</p>
          ) : (
            <>
              <p className="font-medium text-strong">Which SOP?</p>
              <Chips label="SOP" disabled={!!choice} chosen={choice?.kind === "sop" ? choice.pack.id : null}
                onPick={(key) => setChoice({ kind: "sop", pack: sopTypes.find((p) => p.id === key)! })}
                options={sopTypes.map((p) => ({ key: p.id, label: p.title, note: p.summary }))} />
            </>
          )}
        </Assistant>
      )}
      {family === "sow" && templates.length > 1 && (
        <Assistant>
          <p className="font-medium text-strong">Which statement of work?</p>
          <Chips label="Template" disabled={!!choice} chosen={choice?.kind === "sow" ? choice.template.id : null}
            onPick={(key) => setChoice({ kind: "sow", template: templates.find((x) => x.id === key)! })}
            options={templates.map((x) => ({ key: x.id, label: x.title, note: x.summary }))} />
        </Assistant>
      )}
      {choice && (family === "all" || (family === "sop" && sopTypes.length > 1) || (family === "sow" && templates.length > 1)) && <User>{picked}</User>}
      {choice && (
        <Assistant>
          <p className="font-medium text-strong">Which client is it for?</p>
          {choice.kind === "sop" && <p className="text-sm text-muted">An existing client from PQP&apos;s client library, or a new client.</p>}
          {clientsFor(choice).length || choice.kind === "sop" ? (
            <Chips label="Client" disabled={!!client || starting} chosen={client?.id ?? (adding ? NEW_CLIENT : null)}
              onPick={(key) => key === NEW_CLIENT ? setAdding({ legal: "", short: "" })
                : start(choice, clientsFor(choice).find((x) => x.id === key)!)}
              options={[
                ...clientsFor(choice).map((x) => ({ key: x.id, label: x.short_name,
                  note: x.status === "pending" ? `${x.name} · new client, profile to confirm` : x.name })),
                ...(choice.kind === "sop" ? [{ key: NEW_CLIENT, label: "A new client", note: "Add it to the client library" }] : []),
              ]} />
          ) : (
            <p className="text-sm text-muted">{catalogue.person} is not on any client engagement that can draft this document.</p>
          )}
        </Assistant>
      )}
      {adding && choice?.kind === "sop" && !client && (
        <Assistant>
          <p className="font-medium text-strong">Who is the new client?</p>
          <form className="grid gap-2 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); addClient(choice); }}>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-strong">Legal name</span>
              <input required minLength={2} maxLength={200} value={adding.legal} autoFocus placeholder="e.g. Northwind Biologics Ltd"
                onChange={(e) => setAdding({ ...adding, legal: e.target.value })}
                className="rounded-lg border border-line-strong bg-white px-3 py-2 text-[15px] text-strong focus:border-brand" />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-strong">Short name</span>
              <input required minLength={2} maxLength={60} value={adding.short} placeholder="e.g. Northwind"
                onChange={(e) => setAdding({ ...adding, short: e.target.value })}
                className="rounded-lg border border-line-strong bg-white px-3 py-2 text-[15px] text-strong focus:border-brand" />
            </label>
            <div className="sm:col-span-2">
              <Actions>
                <button type="submit" className={primary} disabled={starting || adding.legal.trim().length < 2 || adding.short.trim().length < 2}>
                  Add the client and start
                </button>
                <button type="button" className={secondary} onClick={() => setAdding(null)}>Cancel</button>
              </Actions>
              <p className="mt-1 text-xs text-muted">The client joins the library as new. You or the client then give its company facts in the SOP, and a PQP person other than you confirms them.</p>
            </div>
          </form>
        </Assistant>
      )}
      {client && <User>{client.name}</User>}
    </>
  );

  if (started && choice && client) {
    const restart = (
      <div className="flex justify-end">
        <button type="button" onClick={reset} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-text hover:bg-brand-soft">
          <RotateCcw aria-hidden className="size-3.5" /> Start again
        </button>
      </div>
    );
    return started.kind === "sow" && choice.kind === "sow" ? (
      <SowChat key={`${choice.template.id}:${client.id}`} template={choice.template} client={client} initial={started.evaluation}
        opening={<>{restart}{opening}</>} />
    ) : null;
  }

  return (
    <section aria-label="Start a draft" className="flex max-w-3xl flex-col gap-3">
      {(family || typed) && (
        <div className="flex justify-end">
          <button type="button" onClick={reset} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-text hover:bg-brand-soft">
            <RotateCcw aria-hidden className="size-3.5" /> Start again
          </button>
        </div>
      )}
      {opening}
      {starting && <Typing text={`Loading ${client?.short_name ?? "the client"}'s details`} />}
      {error && <p role="alert" className="rounded-lg bg-fail-bg px-3 py-2 text-sm text-fail-text">{error}</p>}
      {canDraft && !family && (
        <form onSubmit={(e) => { e.preventDefault(); if (text.trim().length >= 2) { route(text.trim()); setText(""); } }}
          className="flex items-end gap-2 rounded-card border border-line bg-white p-2 focus-within:border-brand">
          <label htmlFor="draft-request" className="sr-only">Or type what you need</label>
          <input id="draft-request" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} autoComplete="off"
            placeholder="Or type what you need, e.g. “QRM SOP for Kingsley”"
            className="min-h-11 min-w-0 flex-1 rounded-lg bg-transparent px-3 py-2.5 text-[15px] text-strong placeholder:text-faint" />
          <button type="submit" disabled={text.trim().length < 2}
            className="inline-flex items-center gap-1.5 rounded-lg action-primary px-4 py-2.5 text-sm font-semibold disabled:opacity-50">
            <ArrowUp aria-hidden className="size-4" /> Send
          </button>
        </form>
      )}
    </section>
  );
}
