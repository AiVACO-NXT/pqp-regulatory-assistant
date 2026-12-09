"use client";

import { ArrowRight, BriefcaseBusiness, CornerDownLeft, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { Monogram } from "@/components/engagement-ui";
import { HEALTH, type Health } from "@/lib/engagements";

export type SearchClient = {
  client: string; name: string; health: Health; open: number; completed: number; used: number; allocated: number; isMember: boolean;
};
export type SearchEngagement = {
  id: number; title: string; client: string; clientName: string; health: Health; label: string; pct: number; ref: string;
};

type Item = { kind: "client"; c: SearchClient } | { kind: "engagement"; e: SearchEngagement };

const ORDER: Health[] = ["critical", "warning", "healthy", "idle", "complete"];

// Jump to any client workspace or engagement. A field that opens a palette over the page (also with ⌘K or /):
// type to filter, arrow keys to move, Enter to open. Scales to any number of clients without growing the page.
export function EngagementSearch({ clients, engagements, current, variant = "bar" }: {
  clients: SearchClient[]; engagements: SearchEngagement[]; current?: string; variant?: "bar" | "dark";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName) || e.target.isContentEditable);
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) { e.preventDefault(); setOpen(true); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = before; };
  }, [open]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hit = (...xs: string[]) => !q || xs.some((x) => x.toLowerCase().includes(q));
    const cs = clients.filter((c) => hit(c.name, c.client))
      .sort((a, b) => ORDER.indexOf(a.health) - ORDER.indexOf(b.health) || a.name.localeCompare(b.name)).slice(0, q ? 8 : 6);
    const es = engagements.filter((e) => hit(e.title, e.clientName, e.ref))
      .sort((a, b) => ORDER.indexOf(a.health) - ORDER.indexOf(b.health) || b.pct - a.pct).slice(0, q ? 10 : 5);
    return { cs, es };
  }, [clients, engagements, query]);
  const items: Item[] = [...groups.cs.map((c) => ({ kind: "client" as const, c })), ...groups.es.map((e) => ({ kind: "engagement" as const, e }))];

  useEffect(() => { list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" }); }, [active]);

  const close = () => { setOpen(false); setQuery(""); setActive(0); };
  const go = (item: Item | undefined) => {
    if (!item) return;
    close();
    router.push(item.kind === "client" ? `/engagements/clients/${encodeURIComponent(item.c.client)}` : `/engagements/${item.e.id}`);
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(items.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); go(items[active]); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
  };
  const chosen = clients.find((c) => c.client === current);

  return (
    <>
      {variant === "bar" ? (
        <button type="button" onClick={() => setOpen(true)}
          className="group flex h-14 w-full items-center gap-3 rounded-2xl border border-line bg-card px-5 text-left shadow-card transition-[box-shadow,border-color] hover:border-brand/50 hover:shadow-lift">
          <Search aria-hidden="true" className="size-5 text-faint group-hover:text-brand-text" />
          <span className="flex-1 text-[15px] text-faint">Jump to a client or an engagement…</span>
          <Kbd>⌘</Kbd><Kbd>K</Kbd>
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)}
          className="flex h-10 items-center gap-2.5 rounded-full border border-white/15 bg-white/10 pl-2 pr-4 text-sm font-semibold text-white backdrop-blur transition-colors hover:bg-white/20">
          {chosen ? <Monogram name={chosen.name} size={26} /> : <Search aria-hidden="true" className="ml-1 size-4" />}
          <span>Switch client</span>
          <span className="ml-1 rounded border border-white/25 px-1.5 text-xs font-medium text-white/70">⌘K</span>
        </button>
      )}

      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-ink/40 px-4 pt-[12vh] backdrop-blur-sm motion-safe:animate-fade-in"
          onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
          <div role="dialog" aria-modal="true" aria-label="Search clients and engagements"
            className="flex max-h-[70vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-card shadow-[0_24px_64px_-12px_#000e3c59] ring-1 ring-line">
            <div className="flex items-center gap-3 border-b border-line-soft px-5">
              <Search aria-hidden="true" className="size-5 text-brand-text" />
              <input ref={input} role="combobox" aria-expanded="true" aria-controls={listId} aria-label="Search"
                aria-activedescendant={items[active] ? `${listId}-${active}` : undefined}
                value={query} onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={keys}
                placeholder="Search clients and engagements" className="h-16 min-w-0 flex-1 bg-transparent text-lg text-strong shadow-none outline-none placeholder:text-faint" />
              <button type="button" onClick={close} className="rounded-md border border-line px-2 py-1 text-xs font-semibold text-muted hover:text-strong">Esc</button>
            </div>
            <ul ref={list} id={listId} role="listbox" aria-label="Results" className="flex-1 overflow-y-auto p-2">
              {items.length === 0 && (
                <li className="flex flex-col items-center gap-1 px-4 py-12 text-center">
                  <span className="text-sm font-semibold text-strong">Nothing matches “{query}”</span>
                  <span className="text-xs text-faint">Try a client&apos;s short name, an engagement title or a statement of work number.</span>
                </li>
              )}
              {groups.cs.length > 0 && <Heading>{query ? "Clients" : "Client workspaces"}</Heading>}
              {groups.cs.map((c, i) => (
                <Row key={c.client} id={`${listId}-${i}`} index={i} active={active === i} onHover={setActive} onPick={() => go({ kind: "client", c })}>
                  <Monogram name={c.name} size={36} />
                  <span className="flex min-w-0 flex-1 flex-col leading-tight">
                    <span className="flex items-center gap-2 truncate text-sm font-semibold text-strong">
                      {c.name}{c.client === current && <span className="rounded bg-sunken px-1.5 py-0.5 text-[11px] font-semibold text-muted">Current</span>}
                    </span>
                    <span className="text-xs text-faint">
                      {c.open} open{c.completed ? ` · ${c.completed} completed` : ""} · {Math.round(c.used)} of {Math.round(c.allocated)} h{!c.isMember && " · not a member"}
                    </span>
                  </span>
                  <HealthDot health={c.health} />
                </Row>
              ))}
              {groups.es.length > 0 && <Heading>{query ? "Engagements" : "Needing attention first"}</Heading>}
              {groups.es.map((e, j) => {
                const i = groups.cs.length + j;
                return (
                  <Row key={e.id} id={`${listId}-${i}`} index={i} active={active === i} onHover={setActive} onPick={() => go({ kind: "engagement", e })}>
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-sunken text-muted">
                      <BriefcaseBusiness aria-hidden="true" className="size-4" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col leading-tight">
                      <span className="truncate text-sm font-semibold text-strong">{e.title}</span>
                      <span className="truncate text-xs text-faint">{e.clientName} · {e.ref}</span>
                    </span>
                    <span className="text-xs font-semibold tabular-nums" style={{ color: HEALTH[e.health].color }}>{e.label} · {e.pct}%</span>
                  </Row>
                );
              })}
            </ul>
            <div className="flex items-center gap-4 border-t border-line-soft bg-page px-5 py-2.5 text-xs text-faint">
              <span className="flex items-center gap-1.5"><Kbd>↑</Kbd><Kbd>↓</Kbd>to move</span>
              <span className="flex items-center gap-1.5"><Kbd><CornerDownLeft aria-hidden="true" className="size-3" /></Kbd>to open</span>
              <span className="ml-auto">{clients.length} client{clients.length === 1 ? "" : "s"} · {engagements.length} engagement{engagements.length === 1 ? "" : "s"}</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return <li role="presentation" className="px-3 pb-1.5 pt-3 text-[11px] font-semibold uppercase tracking-wider text-faint first:pt-1">{children}</li>;
}

function Row({ id, index, active, onHover, onPick, children }: {
  id: string; index: number; active: boolean; onHover: (i: number) => void; onPick: () => void; children: React.ReactNode;
}) {
  return (
    <li id={id} data-index={index} role="option" aria-selected={active} onMouseMove={() => onHover(index)}
      onMouseDown={(e) => { e.preventDefault(); onPick(); }}
      className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 ${active ? "bg-brand-soft" : ""}`}>
      {children}
      <ArrowRight aria-hidden="true" className={`size-4 shrink-0 text-brand-text transition-opacity ${active ? "opacity-100" : "opacity-0"}`} />
    </li>
  );
}

function HealthDot({ health }: { health: Health }) {
  return (
    <span className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: HEALTH[health].color }}>
      <span aria-hidden="true" className="size-2 rounded-full" style={{ background: HEALTH[health].color }} />
      {health === "healthy" ? "On track" : HEALTH[health].label}
    </span>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-line bg-card px-1.5 font-sans text-xs font-semibold text-muted shadow-[0_1px_0_#d3dcea]">{children}</kbd>;
}
