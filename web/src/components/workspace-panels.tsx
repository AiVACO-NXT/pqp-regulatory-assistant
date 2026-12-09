"use client";

import { Check, Copy, Eye, KeyRound, UserMinus, UserPlus, UserRoundX } from "lucide-react";
import { useState, useTransition } from "react";

import { addContact, createContactLink, deactivateContact, revokeLink, setMember } from "@/app/engagement-actions";
import { Avatar } from "@/components/engagement-ui";
import { btn, field, when } from "@/components/library-ui";
import { Spinner } from "@/components/pending";
import type { ClientContact, WorkspaceDetail } from "@/lib/api";

// What someone does here: their roles, once each, and on how many engagements.
function memberLine(m: WorkspaceDetail["members"][number]): string {
  if (!m.roles.length) return m.started ? "Started an engagement" : "Added to the workspace";
  const roles = [...new Set(m.roles.map((r) => r.split(", ")[0]))];
  return `${roles.join(", ")} · on ${m.roles.length} engagement team${m.roles.length === 1 ? "" : "s"}`;
}

// Who is on the workspace and why; add someone, or take off someone added by hand.
export function MembersPanel({ w }: { w: WorkspaceDetail }) {
  const [adding, setAdding] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const change = (userId: string, add: boolean) => startTransition(async () => {
    setError(null);
    const out = await setMember(w.client, userId, add);
    if (out.error !== undefined) setError(out.error); else setAdding("");
  });
  return (
    <section className="flex flex-col gap-4 rounded-card border border-line bg-card p-6 shadow-card">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2>People</h2>
        <span className="border-l border-line pl-3 text-xs font-medium text-faint">{w.members.length} on this workspace</span>
      </div>
      <ul className="flex flex-col gap-3">
        {w.members.map((m) => (
          <li key={m.user_id} className="flex items-start gap-3">
            <Avatar name={m.user_name} size={34} />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm font-semibold text-strong">{m.user_name}</span>
              <span className="text-xs text-faint">{memberLine(m)}</span>
            </div>
            {w.can_edit && m.added && !m.on_team && !m.started && (
              <button type="button" disabled={pending} onClick={() => change(m.user_id, false)} className={btn.ghost}
                title={`Take ${m.user_name} off this workspace`}>
                <UserMinus aria-hidden="true" className="size-4" /><span className="sr-only">Take {m.user_name} off</span>
              </button>
            )}
          </li>
        ))}
      </ul>
      {w.can_edit && w.addable.length > 0 && (
        <form className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-4"
          onSubmit={(e) => { e.preventDefault(); if (adding) change(adding, true); }}>
          <label htmlFor="add-member" className="sr-only">Person to add</label>
          <select id="add-member" value={adding} onChange={(e) => setAdding(e.target.value)} className={`${field} h-9 flex-1 py-0`}>
            <option value="">Add someone from PQP…</option>
            {w.addable.map((p) => <option key={p.id} value={p.id}>{p.name}{p.title ? `, ${p.title}` : ""}</option>)}
          </select>
          <button type="submit" disabled={pending || !adding} className={btn.smallPrimary}>
            <UserPlus aria-hidden="true" className="size-4" />Add
          </button>
        </form>
      )}
      <p className="text-xs text-faint">
        Everyone named on one of this client&apos;s engagement teams is on the workspace. Managers and auditors see every workspace.
      </p>
      {error && <p role="alert" className="text-sm text-fail-text">{error}</p>}
    </section>
  );
}

// Where a contact's access stands: their sign-in link, and when they were last in the client area.
function access(c: ClientContact): { text: string; tone: string; dot: string } {
  const l = c.link;
  if (!l) return { text: "No sign-in link yet", tone: "text-muted", dot: "bg-line-strong" };
  if (l.state === "open") return { text: `Sign-in link open until ${when(l.expires_at)}`, tone: "text-ok-text", dot: "bg-ok-text" };
  if (l.state === "expired") return { text: `Sign-in link expired ${when(l.expires_at)}`, tone: "text-wait-text", dot: "bg-wait-text" };
  return { text: "Sign-in link revoked", tone: "text-fail-text", dot: "bg-fail-text" };
}

type Made = { contactId: number; url: string; expiresAt: string };

// A link just made: shown once, to copy and send.
function MadeLink({ made, name, onDone }: { made: Made; name: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(made.url).catch(() => null);
    setCopied(true);
  };
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-ok-text/25 bg-ok-bg p-3">
      <p className="text-sm font-semibold text-ok-text">Sign-in link for {name}. Copy it now: it is not shown again.</p>
      <div className="flex items-center gap-2">
        <input readOnly value={made.url} onFocus={(e) => e.target.select()} aria-label={`Sign-in link for ${name}`}
          className={`${field} h-9 min-w-0 flex-1 py-0 font-mono text-xs`} />
        <button type="button" onClick={copy} className={btn.small}>
          {copied ? <Check aria-hidden="true" className="size-4" /> : <Copy aria-hidden="true" className="size-4" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="text-xs text-ok-text">
        Works for 30 days, until {when(made.expiresAt)}. Email is not connected yet, so send it to {name.split(" ")[0]} yourself.
        A new link replaces this one.
      </p>
      <button type="button" onClick={onDone} className="self-start text-xs font-semibold text-ok-text hover:underline">Done</button>
    </div>
  );
}

type Busy = "link" | "revoke" | "deactivate" | null;

function ContactRow({ c, w, made, onMade, onError }: {
  c: ClientContact; w: WorkspaceDetail; made: Made | null; onMade: (m: Made | null) => void; onError: (e: string | null) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [pending, startTransition] = useTransition();
  const state = access(c);
  const open = c.link?.state === "open";
  const act = (what: Busy, fn: () => Promise<boolean>) => startTransition(async () => {
    onError(null);
    setBusy(what);
    try { await fn(); } finally { setBusy(null); }
  });
  const makeLink = () => act("link", async () => {
    const out = await createContactLink(w.client, c.id);
    if (out.error !== undefined) { onError(out.error); return false; }
    onMade({ contactId: c.id, url: `${window.location.origin}${out.path}`, expiresAt: out.expiresAt });
    return true;
  });
  const revoke = () => act("revoke", async () => {
    const out = await revokeLink(w.client, c.link!.id);
    if (out.error !== undefined) { onError(out.error); return false; }
    if (made?.contactId === c.id) onMade(null);
    return true;
  });
  const deactivate = () => act("deactivate", async () => {
    const out = await deactivateContact(w.client, c.id);
    if (out.error !== undefined) { onError(out.error); return false; }
    if (made?.contactId === c.id) onMade(null);
    setConfirming(false);
    return true;
  });
  const spin = (what: Busy, icon: React.ReactNode) => (busy === what ? <Spinner className="size-4" /> : icon);
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex items-start gap-3">
        <Avatar name={c.name} size={36} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-sm font-semibold text-strong">{c.name}</span>
          {(c.job_title || c.email) && (
            <span className="truncate text-xs text-muted" title={c.email ?? undefined}>{[c.job_title, c.email].filter(Boolean).join(" · ")}</span>
          )}
          <span className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs">
            <span className={`inline-flex items-center gap-1.5 font-semibold ${state.tone}`}>
              <span aria-hidden="true" className={`size-1.5 rounded-full ${state.dot}`} />{state.text}
            </span>
            <span className="text-faint">{c.last_seen_at ? `Last signed in ${when(c.last_seen_at, true)}` : "Not signed in yet"}</span>
          </span>
        </div>
      </div>
      {w.can_edit && !confirming && (
        <div className="flex flex-wrap items-center gap-1.5 pl-12">
          <button type="button" disabled={pending} onClick={makeLink} className={btn.small}
            title={open ? "Make a new link: the open one stops working" : "Make a personal link that signs them in for 30 days"}>
            {spin("link", <KeyRound aria-hidden="true" className="size-4" />)}
            {busy === "link" ? "Making link…" : open ? "New link" : "Make sign-in link"}
          </button>
          {open && (
            <button type="button" disabled={pending} onClick={revoke} className={btn.ghost}>
              {busy === "revoke" && <Spinner className="size-4" />}{busy === "revoke" ? "Revoking…" : "Revoke link"}
            </button>
          )}
          <button type="button" disabled={pending} onClick={() => setConfirming(true)}
            className={`${btn.ghost} ml-auto hover:text-fail-text`} title={`Deactivate ${c.name}`}>
            <UserRoundX aria-hidden="true" className="size-4" />Deactivate<span className="sr-only"> {c.name}</span>
          </button>
        </div>
      )}
      {confirming && (
        <div className="ml-12 flex flex-col gap-2.5 rounded-lg border border-fail-text/25 bg-fail-bg px-3 py-3">
          <p className="text-sm text-fail-text">
            Deactivate {c.name}? Their sign-in link stops working at once. Reports already sent to them stay on record.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" disabled={pending} onClick={() => setConfirming(false)} className={btn.ghost}>Cancel</button>
            <button type="button" disabled={pending} onClick={deactivate}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-fail-text px-3 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60">
              {busy === "deactivate" && <Spinner className="size-4" />}{busy === "deactivate" ? "Deactivating…" : "Deactivate"}
            </button>
          </div>
        </div>
      )}
      {made && made.contactId === c.id && <div className="pl-12"><MadeLink made={made} name={c.name} onDone={() => onMade(null)} /></div>}
    </li>
  );
}

function AddContact({ w, onClose, onError }: { w: WorkspaceDetail; onClose: () => void; onError: (e: string | null) => void }) {
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [email, setEmail] = useState("");
  const [pending, startTransition] = useTransition();
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      onError(null);
      const out = await addContact(w.client, name.trim(), email, title);
      if (out.error !== undefined) { onError(out.error); return; }
      onClose();
    });
  };
  return (
    <form onSubmit={add} className="flex flex-col gap-3 rounded-lg border border-line bg-page p-4">
      <p className="text-sm font-semibold text-strong">Add someone at {w.client_name}</p>
      <div className="grid gap-3">
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          Name
          <input required autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)}
            className={`${field} h-9 py-0`} placeholder="Full name" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          Job title
          <input maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)}
            className={`${field} h-9 py-0`} placeholder="Head of Quality" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          Email
          <input type="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)}
            className={`${field} h-9 py-0`} placeholder="name@company.com" />
        </label>
      </div>
      <div className="flex items-center gap-2">
        <button type="submit" disabled={pending || !name.trim()} className={btn.smallPrimary}>
          {pending ? <Spinner className="size-4" /> : <UserPlus aria-hidden="true" className="size-4" />}{pending ? "Adding…" : "Add contact"}
        </button>
        <button type="button" onClick={onClose} className={btn.ghost}>Cancel</button>
      </div>
    </form>
  );
}

// People at the client who sign in to the client area: they see progress, hours per task, deliverables,
// updates and the status reports sent to them. Never fees, subtasks, notes or time entries.
export function ClientContactsPanel({ w }: { w: WorkspaceDetail }) {
  const active = w.contacts.filter((c) => c.active);
  const former = w.contacts.filter((c) => !c.active);
  const [adding, setAdding] = useState(false);
  const [made, setMade] = useState<Made | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <section id="client-contacts" className="flex scroll-mt-6 flex-col gap-4 rounded-card border border-line bg-card p-6 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2>Client contacts</h2>
            <span className="border-l border-line pl-3 text-xs font-medium text-faint">
              {active.length ? `${active.length} can sign in` : "Nobody yet"}
            </span>
          </div>
          <p className="max-w-prose text-sm text-muted">
            People at {w.client_name} who sign in to the client area to follow progress and read the status reports you send.
            They never see fees, subtasks, notes or time entries.
          </p>
        </div>
        <a href={`/engagements/clients/${encodeURIComponent(w.client)}/client-view`} className={btn.small}>
          <Eye aria-hidden="true" className="size-4" />What they see
        </a>
      </div>
      {active.length > 0 ? (
        <ul className="flex flex-col divide-y divide-line-soft">
          {active.map((c) => <ContactRow key={c.id} c={c} w={w} made={made} onMade={setMade} onError={setError} />)}
        </ul>
      ) : !adding && (
        <div className="flex flex-col items-start gap-1 rounded-lg border border-dashed border-line-strong px-4 py-5">
          <p className="text-sm font-semibold text-strong">No client contacts yet</p>
          <p className="text-sm text-muted">Add the people you report to. You can then send them status reports and a sign-in link.</p>
        </div>
      )}
      {w.can_edit && (adding
        ? <AddContact w={w} onClose={() => setAdding(false)} onError={setError} />
        : (
          <button type="button" onClick={() => { setAdding(true); setError(null); }} className={`${btn.small} self-start`}>
            <UserPlus aria-hidden="true" className="size-4" />Add a contact
          </button>
        ))}
      {former.length > 0 && (
        <details className="group border-t border-line-soft pt-3">
          <summary className="cursor-pointer list-none text-xs font-semibold text-muted hover:text-strong">
            <span className="group-open:hidden">Show</span><span className="hidden group-open:inline">Hide</span>
            {" "}{former.length} former contact{former.length === 1 ? "" : "s"}
          </summary>
          <ul className="mt-3 flex flex-col gap-2">
            {former.map((c) => (
              <li key={c.id} className="flex items-center gap-3 text-sm">
                <UserRoundX aria-hidden="true" className="size-4 shrink-0 text-faint" />
                <span className="text-muted">{c.name}{c.job_title && `, ${c.job_title}`}</span>
                <span className="text-xs text-faint">deactivated {when(c.deactivated_at)}{c.deactivated_by_name && ` by ${c.deactivated_by_name}`}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {error && <p role="alert" className="text-sm text-fail-text">{error}</p>}
    </section>
  );
}
