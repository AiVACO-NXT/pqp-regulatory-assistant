"use client";

import { Megaphone } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";

import { publishUpdate, withdrawUpdate } from "@/app/engagement-actions";
import { Avatar } from "@/components/engagement-ui";
import { when } from "@/components/library-ui";
import type { EngagementDetail } from "@/lib/api";

// What PQP tells the client about this engagement: write and publish an update, see what was published, withdraw one.
export function ClientUpdates({ e }: { e: EngagementDetail }) {
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [pending, startTransition] = useTransition();
  const publish = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!body.trim()) return;
    startTransition(async () => {
      setError(null);
      const out = await publishUpdate(e.id, body.trim());
      if (out.error !== undefined) { setError(out.error); return; }
      setBody("");
    });
  };
  const withdraw = (id: number) => startTransition(async () => {
    setError(null);
    const out = await withdrawUpdate(e.id, id);
    if (out.error !== undefined) setError(out.error);
    setConfirming(null);
  });
  const published = e.client_updates.filter((u) => !u.withdrawn_at);
  const withdrawn = e.client_updates.filter((u) => u.withdrawn_at);
  return (
    <section id="client-updates" className="flex flex-col gap-4 rounded-card border border-line bg-card p-6 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="flex items-center gap-2"><Megaphone aria-hidden="true" className="size-5 text-brand-text" />Updates to the client</h2>
          <p className="text-sm text-muted">
            A short note in your own words on where the work stands and why. The newest shows at the top of the client&apos;s view; team notes on tasks never do.
          </p>
        </div>
        <Link href={`/engagements/clients/${encodeURIComponent(e.client)}/client-view`} className="text-sm font-semibold text-brand-text hover:underline">
          See the client&apos;s view
        </Link>
      </div>
      {e.can_edit && (
        <form onSubmit={publish} className="flex flex-col gap-2">
          <label htmlFor="client-update" className="sr-only">Update to the client</label>
          <textarea id="client-update" rows={3} maxLength={4000} value={body} onChange={(ev) => setBody(ev.target.value)}
            placeholder="We finished the validation plan and sent it to your QA team for review. Next week we start the test scripts. We're waiting on your user list for the access review."
            className="w-full resize-y rounded-lg border border-line-control bg-card px-3 py-2 text-sm text-strong placeholder:text-faint" />
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={pending || !body.trim()}
              className="inline-flex h-9 items-center gap-1.5 rounded-full action-primary px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40">
              <Megaphone aria-hidden="true" className="size-4" />{pending ? "Publishing…" : "Publish to the client"}
            </button>
            <span className="text-xs text-faint">Shown to the client at once, signed with your name. Recorded in the audit trail.</span>
          </div>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-fail-text">{error}</p>}
      {published.length === 0 ? <p className="text-sm text-faint">Nothing published yet.</p> : (
        <ul className="flex flex-col divide-y divide-line-soft">
          {published.map((u, i) => (
            <li key={u.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
              <Avatar name={u.author_name} size={30} />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex flex-wrap items-center gap-x-2 text-xs text-faint">
                  <span className="font-semibold text-strong">{u.author_name}</span>{when(u.created_at, true)}
                  {i === 0 && <span className="rounded bg-brand-soft px-1.5 py-0.5 font-semibold text-brand-text">Latest</span>}
                </span>
                <p className="whitespace-pre-line text-sm text-body">{u.body}</p>
              </div>
              {e.can_edit && (confirming === u.id ? (
                <span className="flex shrink-0 items-start gap-1">
                  <button type="button" disabled={pending} onClick={() => withdraw(u.id)} className="h-7 rounded-full bg-fail-text px-3 text-xs font-semibold text-white">Withdraw</button>
                  <button type="button" onClick={() => setConfirming(null)} className="h-7 rounded-full px-2 text-xs font-semibold text-muted">Keep</button>
                </span>
              ) : (
                <button type="button" onClick={() => setConfirming(u.id)} className="h-7 shrink-0 rounded-full px-2 text-xs font-semibold text-muted hover:bg-sunken hover:text-strong">Withdraw</button>
              ))}
            </li>
          ))}
        </ul>
      )}
      {withdrawn.length > 0 && (
        <p className="text-xs text-faint">
          {withdrawn.length} withdrawn update{withdrawn.length === 1 ? "" : "s"} kept on record: {withdrawn.map((u) => `${when(u.created_at)} by ${u.author_name}, withdrawn by ${u.withdrawn_by_name}`).join("; ")}.
        </p>
      )}
    </section>
  );
}
