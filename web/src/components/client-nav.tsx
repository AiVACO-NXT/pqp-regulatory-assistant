"use client";

import { FileText, LayoutDashboard } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { LinkPending } from "@/components/pending";
import type { ClientMe } from "@/lib/api";
import { HEALTH, healthOf } from "@/lib/engagements";

// The client area's navigation: the overview, the reports (with how many are new) and each engagement.
export function ClientNav({ me }: { me: ClientMe }) {
  const pathname = usePathname();
  const item = (href: string, active: boolean) =>
    `flex min-h-10 items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-semibold motion-safe:transition-colors ${
      active ? "bg-nav-2 text-nav-text" : "text-nav-muted hover:bg-nav-hover hover:text-nav-text"}`;
  const live = me.engagements.filter((e) => e.status !== "completed");
  const done = me.engagements.filter((e) => e.status === "completed");
  return (
    <nav aria-label="Client area" className="flex flex-col gap-5">
      <div className="flex flex-col gap-0.5">
        <Link href="/client" aria-current={pathname === "/client" ? "page" : undefined} className={item("/client", pathname === "/client")}>
          <LinkPending />
          <span className="flex items-center gap-2.5"><LayoutDashboard aria-hidden="true" className="size-4 shrink-0" />Overview</span>
        </Link>
        <Link href="/client/reports" aria-current={pathname.startsWith("/client/reports") ? "page" : undefined}
          className={item("/client/reports", pathname.startsWith("/client/reports"))}>
          <LinkPending />
          <span className="flex items-center gap-2.5"><FileText aria-hidden="true" className="size-4 shrink-0" />Status reports</span>
          {me.unread_reports > 0 && (
            <span className="rounded-full bg-brand px-2 py-0.5 text-xs font-semibold text-white" aria-label={`${me.unread_reports} new`}>{me.unread_reports}</span>
          )}
        </Link>
      </div>
      {[["Engagements", live], ["Completed", done]].map(([heading, list]) => (list as ClientMe["engagements"]).length > 0 && (
        <div key={heading as string} className="flex flex-col gap-0.5">
          <p className="px-3 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-nav-muted">{heading as string}</p>
          {(list as ClientMe["engagements"]).map((e) => {
            const href = `/client/engagements/${e.id}`;
            const active = pathname === href;
            const { health, label } = healthOf(e);
            return (
              <Link key={e.id} href={href} aria-current={active ? "page" : undefined} title={`${e.title}: ${label}`}
                className={`${item(href, active)} items-start`}>
                <LinkPending />
                <span className="flex min-w-0 items-start gap-2.5">
                  <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: HEALTH[health].color }} />
                  <span className="line-clamp-2 font-medium leading-snug">{e.title}</span>
                </span>
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
