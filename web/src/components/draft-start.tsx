"use client";

import { Briefcase, ChevronDown, Clock, FileText, Search, Sparkles } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";

import type { SopPack } from "@/lib/sop";

// The start of a draft as a short conversation: what kind of document, then which one. One search box
// works at every step and suggests documents as you type (like a search engine's suggestions): titles,
// common abbreviations (CAPA, OOS, QRM) and words from each document's summary. No AI: it is instant.

export type StartTemplate = { id: string; title: string; summary: string };
export type StartPick = { kind: "sow"; template: StartTemplate } | { kind: "sop"; pack: SopPack };
export type StartFamily = "sow" | "sop";
type Family = StartFamily;
type Item = { key: string; title: string; summary: string; group: string; pick: StartPick; initials: string };

// what people type for a document, and what it means: each phrase matches when all its words are in the title
const SYNONYMS: Record<string, string[]> = {
  capa: ["corrective preventive"], oos: ["out-of-specification"], oot: ["trend"], di: ["data integrity"],
  csv: ["computerised"], qp: ["qp"], qrm: ["risk"], sow: ["statement work"], cc: ["change control"],
  pm: ["preventive maintenance"], ccs: ["contamination control"], gdp: ["documentation practice", "distribution"],
  ipc: ["in-process"], imp: ["investigational"], pqr: ["product quality review"], apr: ["product quality review"],
  audit: ["audit", "self-inspection"], inspection: ["inspection"], recall: ["recall"],
};
const STOP = new Set(["sop", "sops", "a", "an", "the", "for", "of", "and", "to", "on", "new", "draft", "write", "me",
  "please", "procedure", "procedures", "document", "i", "need", "want", "with"]);
const POPULAR = ["Deviation management", "Corrective and preventive action (CAPA)", "Change control", "Complaints",
  "Quality risk management", "Document control"];

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9-]+/).filter(Boolean);

// how well a document fits what was typed: title words count most, an abbreviation or initials (QRM) as much,
// the summary a little; every typed word has to fit somewhere
function score(item: Item, tokens: string[]): number {
  const title = words(item.title);
  const inTitle = (w: string) => title.some((t) => t === w || t.startsWith(w));
  const summary = item.summary.toLowerCase();
  let total = 0;
  for (const t of tokens) {
    let best = 0;
    if (t.length > 1 && item.initials === t) best = 6;
    if (title.includes(t)) best = Math.max(best, 5);
    else if (inTitle(t)) best = Math.max(best, 4);
    for (const phrase of SYNONYMS[t] ?? []) if (words(phrase).every(inTitle)) best = Math.max(best, 5);
    if (!best && t.length > 3 && summary.includes(t)) best = 1;
    if (!best) return 0;
    total += best;
  }
  return total;
}

function Highlight({ text, tokens }: { text: string; tokens: string[] }) {
  const alts = tokens.flatMap((t) => [t, ...(SYNONYMS[t] ?? []).flatMap(words)]).filter((a) => a.length > 1);
  if (!alts.length) return <>{text}</>;
  const re = new RegExp(`(\\b(?:${alts.map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})[a-z]*)`, "gi");
  return <>{text.split(re).map((part, i) => (i % 2 ? <mark key={i} className="rounded-sm bg-nav-text/60 px-0.5 text-strong">{part}</mark> : part))}</>;
}

export function DraftStart({ templates, sopTypes, areas, planned, clientWords, family, onFamily, onPick, onRoute }: {
  templates: StartTemplate[];
  sopTypes: SopPack[];
  areas: [string, string][];
  planned: { title: string; note: string }[];
  clientWords: string[];                  // client names, ignored when matching documents ("CAPA for Kingsley")
  family: Family | null;                  // the kind of document chosen so far (also set by a typed request)
  onFamily: (family: Family | null) => void;
  onPick: (pick: StartPick, query: string) => void;
  onRoute: (text: string) => void;        // free text with no suggestion chosen: the existing keyword routing
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  const areaOf = (id: string) => areas.find(([code]) => id.startsWith(`${code}-`))?.[1] ?? "Other SOPs";
  const items: Item[] = useMemo(() => [
    ...templates.map((t) => ({ key: `sow:${t.id}`, title: t.title, summary: t.summary, group: "Statement of work",
      pick: { kind: "sow", template: t } as StartPick, initials: "" })),
    ...sopTypes.map((p) => ({ key: `sop:${p.id}`, title: p.title, summary: p.summary, group: `SOP · ${areaOf(p.id)}`,
      pick: { kind: "sop", pack: p } as StartPick, initials: words(p.title).filter((w) => !["and", "of", "the"].includes(w)).map((w) => w[0]).join("") })),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [templates, sopTypes]);

  const ignore = new Set(clientWords.flatMap((c) => words(c)));
  const tokens = words(query).filter((t) => !STOP.has(t) && !ignore.has(t));
  const scoped = items.filter((i) => !family || i.pick.kind === family);
  const ranked = tokens.length
    ? scoped.map((i) => ({ i, s: score(i, tokens) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.i.title.localeCompare(b.i.title))
    : [];
  // a strong match hides the weak ones (summary mentions) instead of burying it among them
  const results = ranked.filter((x) => x.s >= (ranked[0]?.s ?? 0) / 2).slice(0, 8).map((x) => x.i);

  function choose(item: Item) {
    setOpen(false);
    onPick(item.pick, query);
  }
  function submit() {
    if (open && results[active]) return choose(results[active]);
    if (query.trim().length >= 2) onRoute(query.trim());
  }
  function chooseFamily(f: Family | null) {
    onFamily(f);
    setQuery("");
    setActive(0);
    if (f === "sow" && templates.length === 1) onPick({ kind: "sow", template: templates[0] }, "");
    requestAnimationFrame(() => input.current?.focus());
  }

  const placeholder = family === "sop" ? `Search ${sopTypes.length} SOPs, e.g. deviation, CAPA, cleaning validation…`
    : family === "sow" ? "Search statements of work…" : "Search every document, e.g. CAPA SOP for Kingsley, audit statement of work…";

  const search = (
    <form role="search" className="relative" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <label htmlFor="draft-search" className="sr-only">{family === "sop" ? "Which SOP?" : "Which document?"}</label>
      <div className="flex items-center gap-2 rounded-2xl border border-line-strong bg-card px-3 shadow-card focus-within:border-brand">
        <Search aria-hidden="true" className="size-5 shrink-0 text-faint" />
        <input ref={input} id="draft-search" role="combobox" aria-expanded={open && results.length > 0} aria-controls={listId}
          aria-autocomplete="list" aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
          value={query} maxLength={200} autoComplete="off" placeholder={placeholder}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); }}
          onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, results.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            if (e.key === "Escape") setOpen(false);
          }}
          className="h-12 min-w-0 flex-1 bg-transparent text-base text-strong placeholder:text-faint focus:outline-none" />
        {query && <button type="button" onClick={() => { setQuery(""); input.current?.focus(); }} className="text-xs font-semibold text-muted hover:text-strong">Clear</button>}
      </div>
      {open && tokens.length > 0 && (
        <ul id={listId} role="listbox" className="absolute inset-x-0 top-[calc(100%+6px)] z-30 max-h-[26rem] overflow-y-auto rounded-2xl border border-line bg-card py-1.5 shadow-lift">
          {results.length === 0 && (
            <li className="px-4 py-3 text-sm text-muted">No document matches “{query}”. Try another word, or browse below.</li>
          )}
          {results.map((r, i) => {
            const Icon = r.pick.kind === "sow" ? Briefcase : FileText;
            return (
              <li key={r.key} id={`${listId}-${i}`} role="option" aria-selected={i === active}
                onMouseDown={(e) => { e.preventDefault(); choose(r); }} onMouseEnter={() => setActive(i)}
                className={`flex cursor-pointer items-start gap-3 px-4 py-2.5 ${i === active ? "bg-page" : ""}`}>
                <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ink-2" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-strong"><Highlight text={r.title} tokens={tokens} /></span>
                  <span className="block truncate text-xs text-muted">{r.group} · {r.summary}</span>
                </span>
                {i === active && <span className="shrink-0 self-center text-xs text-faint">Enter</span>}
              </li>
            );
          })}
        </ul>
      )}
    </form>
  );

  return (
    <section aria-labelledby="start-draft" className="flex flex-col gap-4">
      <h2 id="start-draft" className="sr-only">Start a draft</h2>
      <Ask>What would you like to draft?</Ask>
      {!family ? (
        <div className="ml-10 flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <FamilyCard icon={Briefcase} title="Statement of work" onClick={() => chooseFamily("sow")}
              text="Scope and price an audit or a consulting project from the client's request." count={`${templates.length} templates`} />
            <FamilyCard icon={FileText} title="SOP" onClick={() => chooseFamily("sop")}
              text="A standard operating procedure for a client, built from an approved knowledge pack." count={`${sopTypes.length} procedures`} />
          </div>
          {planned.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {planned.map((p) => (
                <span key={p.title} title={p.note} className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-line-control px-3 py-1 text-xs text-muted">
                  <Clock aria-hidden="true" className="size-3" /> {p.title} · coming later
                </span>
              ))}
            </div>
          )}
          <p className="text-sm text-muted">Or search for the document directly:</p>
          {search}
        </div>
      ) : (
        <>
          <Answer onChange={() => chooseFamily(null)}>{family === "sop" ? "An SOP" : "A statement of work"}</Answer>
          <Ask>{family === "sop" ? "Which SOP? Start typing, or pick one below." : "Which statement of work?"}</Ask>
          <div className="ml-10 flex flex-col gap-4">
            {family === "sow" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {templates.map((t) => (
                  <FamilyCard key={t.id} icon={Briefcase} title={t.title} text={t.summary} onClick={() => onPick({ kind: "sow", template: t }, "")} />
                ))}
              </div>
            ) : (
              <>
                {search}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-faint">Often drafted</span>
                  {POPULAR.map((title) => sopTypes.find((p) => p.title === title)).filter((p): p is SopPack => !!p).map((p) => (
                    <button key={p.id} type="button" onClick={() => onPick({ kind: "sop", pack: p }, "")}
                      className="rounded-full border border-line-control bg-card px-3 py-1 text-sm font-medium text-strong hover:border-brand hover:bg-brand-soft">
                      {p.title}
                    </button>
                  ))}
                </div>
                <Browse sopTypes={sopTypes} areas={areas} onPick={(p) => onPick({ kind: "sop", pack: p }, "")} />
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function Ask({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden="true" className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-nav text-nav-text"><Sparkles className="size-3.5" /></span>
      <p className="text-lg font-semibold text-strong">{children}</p>
    </div>
  );
}

function Answer({ children, onChange }: { children: React.ReactNode; onChange: () => void }) {
  return (
    <div className="ml-auto flex items-center gap-3 rounded-2xl rounded-br-md border border-line bg-card px-4 py-2 shadow-card">
      <span className="font-medium text-strong">{children}</span>
      <button type="button" onClick={onChange} className="text-xs font-semibold text-brand-text hover:underline">Change</button>
    </div>
  );
}

function FamilyCard({ icon: Icon, title, text, count, onClick }: {
  icon: typeof FileText; title: string; text: string; count?: string; onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick}
      className="group flex items-start gap-3 rounded-card border border-line bg-card p-4 text-left shadow-card transition-colors hover:border-brand hover:bg-brand-soft/40">
      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-sunken text-ink-2 group-hover:bg-card"><Icon aria-hidden="true" className="size-5" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold text-strong">{title}</span>
        <span className="block text-sm text-muted">{text}</span>
        {count && <span className="mt-1 block text-xs font-medium text-faint">{count}</span>}
      </span>
    </button>
  );
}

// every SOP, folded away by area: there when someone wants to look through the list, out of the way otherwise
function Browse({ sopTypes, areas, onPick }: { sopTypes: SopPack[]; areas: [string, string][]; onPick: (p: SopPack) => void }) {
  const groups = [...areas, ["", "Other SOPs"] as [string, string]].map(([code, area]) => ({
    area, packs: sopTypes.filter((p) => (code ? p.id.startsWith(`${code}-`) : !areas.some(([c]) => p.id.startsWith(`${c}-`))))
      .sort((a, b) => a.title.localeCompare(b.title)),
  })).filter((g) => g.packs.length);
  return (
    <details className="group rounded-card border border-line bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-strong">
        Browse all {sopTypes.length} SOPs by area
        <ChevronDown aria-hidden="true" className="size-4 text-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="columns-1 gap-6 border-t border-line-soft px-4 py-3 sm:columns-2 xl:columns-3">
        {groups.map((g) => (
          <div key={g.area} className="mb-3 break-inside-avoid">
            <p className="mb-1 text-xs font-semibold text-ink-2">{g.area}</p>
            <ul className="flex flex-col">
              {g.packs.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => onPick(p)} className="w-full rounded-md px-1.5 py-1 text-left text-sm text-body hover:bg-page hover:text-strong">
                    {p.title}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </details>
  );
}
