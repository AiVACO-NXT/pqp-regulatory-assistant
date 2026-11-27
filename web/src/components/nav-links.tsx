"use client";

import {
  Activity, BookOpen, ClipboardCheck, FilePlus, FileSearch, Inbox, Layers, LayoutDashboard,
  Link as Connection, ListChecks, MessageSquare, Route, ShieldCheck, TriangleAlert, Users, type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import type { Persona } from "@/lib/api";
import { LinkPending } from "@/components/pending";

type Group = { heading: string; links: { href: string; label: string; icon: LucideIcon; badge?: number }[] };

// Each role sees only what it needs: segregation of duties shows in the menu too.
// Headings and names follow the AiVACO assurance platform: Work, Evidence, Setup.
function groupsFor(role: Persona["role"], waiting: number, teamWaiting: number, draftsWaiting: number): Group[] {
  const drafts = { href: "/drafts", label: "Draft a document", icon: FilePlus };
  const howItWorks = { href: "/how-it-works", label: "How a question is handled", icon: Route };
  const library = { href: "/documents", label: "Document library", icon: BookOpen };
  const packs = { href: "/library", label: "Knowledge packs", icon: Layers };
  const teamInput = { href: "/team-input", label: "Team input", icon: Users, badge: teamWaiting };
  if (role === "qa_analyst") {
    return [
      { heading: "Work", links: [{ href: "/", label: "Ask", icon: MessageSquare }, { href: "/runs", label: "Question records", icon: FileSearch }, drafts, teamInput] },
      { heading: "Evidence", links: [howItWorks, library, packs, { href: "/q9", label: "ICH Q9 alignment", icon: ShieldCheck }] },
    ];
  }
  if (role === "qa_manager") {
    return [
      { heading: "Work", links: [
        { href: "/reviews", label: "Review inbox", icon: Inbox, badge: waiting + draftsWaiting },
        { href: "/", label: "Ask", icon: MessageSquare },
        { href: "/runs", label: "Question records", icon: FileSearch },
        drafts,
        teamInput,
      ] },
      { heading: "Evidence", links: [
        howItWorks, library, packs,
        { href: "/controls", label: "Controls and validation", icon: ClipboardCheck },
        { href: "/q9", label: "ICH Q9 alignment", icon: ShieldCheck },
        { href: "/assurance", label: "Rules and checks", icon: ListChecks },
      ] },
    ];
  }
  if (role === "team_member") {
    return [
      { heading: "Work", links: [teamInput, drafts] },
      { heading: "Evidence", links: [howItWorks, library, packs] },
    ];
  }
  return [
    { heading: "Work", links: [
      { href: "/", label: "Auditor console", icon: LayoutDashboard },
      { href: "/runs", label: "All questions", icon: FileSearch },
      { href: "/drafts", label: "Document drafts", icon: FilePlus },
      teamInput,
    ] },
    { heading: "Evidence", links: [
      howItWorks, library, packs,
      { href: "/controls", label: "Controls and validation", icon: ClipboardCheck },
      { href: "/proof", label: "Proof and value", icon: ClipboardCheck },
      { href: "/q9", label: "ICH Q9 alignment", icon: ShieldCheck },
      { href: "/assurance", label: "Rules and checks", icon: ListChecks },
      { href: "/trust", label: "Trust centre", icon: ShieldCheck },
      { href: "/audit", label: "Audit trail", icon: Route },
    ] },
    { heading: "Setup", links: [
      { href: "/sources", label: "Connected systems", icon: Connection },
      { href: "/risk", label: "Platform risk (FMEA)", icon: TriangleAlert },
      { href: "/status", label: "System status", icon: Activity },
    ] },
  ];
}

export function NavLinks({ role, waiting = 0, teamWaiting = 0, draftsWaiting = 0 }: {
  role: Persona["role"]; waiting?: number; teamWaiting?: number; draftsWaiting?: number;
}) {
  const pathname = usePathname();
  const active = (href: string) => (href === "/" ? pathname === "/" || pathname.startsWith("/c/") : pathname.startsWith(href));
  return (
    <nav aria-label="Workspace" className="flex flex-col gap-5">
      {groupsFor(role, waiting, teamWaiting, draftsWaiting).map((group) => (
        <div key={group.heading} className="flex flex-col gap-0.5">
          <p className="px-3 pb-1.5 text-[11px] font-medium uppercase tracking-[0.14em] text-nav-muted">{group.heading}</p>
          {group.links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active(link.href) ? "page" : undefined}
              className={`flex items-center justify-between rounded-lg border-l-2 px-3 py-2 text-[15px] motion-safe:transition-colors ${
                active(link.href) ? "border-brand-tint bg-ink-2 font-semibold text-nav-text" : "border-transparent text-nav-muted hover:bg-ink-2 hover:text-nav-text"
              }`}
            >
              <LinkPending />
              <span className="flex min-w-0 items-center gap-2.5">
                <link.icon aria-hidden="true" className="size-4 shrink-0" />
                <span>{link.label}</span>
              </span>
              {!!link.badge && (
                <span className="rounded-full bg-brand-tint px-2 py-0.5 text-[11px] font-semibold text-ink">{link.badge}</span>
              )}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}
