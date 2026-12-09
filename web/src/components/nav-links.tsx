"use client";

import {
  BriefcaseBusiness, ClipboardList, Coins, GraduationCap, ListTodo,
  Activity, BookOpen, ClipboardCheck, FilePlus, FileSearch, Inbox, Layers, LayoutDashboard,
  Link as Connection, ListChecks, MessageSquare, Route, ShieldCheck, TriangleAlert, Users, type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import type { Persona } from "@/lib/api";
import { LinkPending } from "@/components/pending";

type Group = { heading: string; links: { href: string; label: string; icon: LucideIcon; badge?: number }[] };

// Each role sees only what it needs: segregation of duties shows in the menu too.
// Headings follow the AiVACO assurance platform (Work, Evidence, Setup), with the documents people
// draft from and answer from gathered under Library.
function groupsFor(role: Persona["role"], waiting: number, teamWaiting: number, draftsWaiting: number): Group[] {
  const drafts = { href: "/drafts", label: "Drafts", icon: FilePlus };
  const audits = { href: "/audits", label: "Audits", icon: ClipboardList };
  const engagements = { href: "/engagements", label: "Engagements", icon: BriefcaseBusiness };
  const myWork = { href: "/engagements/my-work", label: "My work", icon: ListTodo };
  const howItWorks = { href: "/how-it-works", label: "How it works", icon: Route };
  const libraryGroup = { heading: "Library", links: [
    { href: "/documents", label: "Document library", icon: BookOpen },
    { href: "/library", label: "Knowledge packs", icon: Layers },
    { href: "/training", label: "Training", icon: GraduationCap },
    { href: "/settings/rates", label: "Rates", icon: Coins },
  ] };
  const teamInput = { href: "/team-input", label: "Team input", icon: Users, badge: teamWaiting };
  const questionRecords = { href: "/runs", label: "Question records", icon: FileSearch };
  const q9 = { href: "/q9", label: "ICH Q9 alignment", icon: ShieldCheck };
  if (role === "client") return [];   // a client contact has the client area's own navigation
  if (role === "qa_analyst") {
    return [
      { heading: "Work", links: [{ href: "/", label: "Ask", icon: MessageSquare }, drafts, engagements, myWork, audits, teamInput] },
      libraryGroup,
      { heading: "Evidence", links: [questionRecords, howItWorks, q9] },
    ];
  }
  if (role === "qa_manager") {
    return [
      { heading: "Work", links: [
        { href: "/reviews", label: "Review inbox", icon: Inbox, badge: waiting + draftsWaiting },
        { href: "/", label: "Ask", icon: MessageSquare },
        drafts,
        engagements,
        myWork,
        audits,
        teamInput,
      ] },
      libraryGroup,
      { heading: "Evidence", links: [
        questionRecords,
        howItWorks,
        { href: "/controls", label: "Controls and validation", icon: ClipboardCheck },
        q9,
        { href: "/assurance", label: "Rules and checks", icon: ListChecks },
      ] },
    ];
  }
  if (role === "team_member") {
    return [
      { heading: "Work", links: [teamInput, drafts, engagements, myWork, audits] },
      libraryGroup,
      { heading: "Evidence", links: [howItWorks] },
    ];
  }
  return [
    { heading: "Work", links: [
      { href: "/", label: "Auditor console", icon: LayoutDashboard },
      { href: "/runs", label: "All questions", icon: FileSearch },
      drafts,
      engagements,
      teamInput,
    ] },
    libraryGroup,
    { heading: "Evidence", links: [
      howItWorks,
      { href: "/controls", label: "Controls and validation", icon: ClipboardCheck },
      { href: "/proof", label: "Proof and value", icon: ClipboardCheck },
      q9,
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
  const groups = groupsFor(role, waiting, teamWaiting, draftsWaiting);
  const hrefs = groups.flatMap((g) => g.links.map((l) => l.href));
  // the most specific link wins: My work, not Engagements, on /engagements/my-work
  const active = (href: string) => (href === "/" ? pathname === "/" || pathname.startsWith("/c/")
    : pathname.startsWith(href) && !hrefs.some((h) => h.length > href.length && h.startsWith(href) && pathname.startsWith(h)));
  return (
    <nav aria-label="Workspace" className="flex flex-col gap-5">
      {groups.map((group) => (
        <div key={group.heading} className="flex flex-col gap-0.5">
          <p className="px-3 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-nav-muted">{group.heading}</p>
          {group.links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              // clicking Drafts always starts from the first question, even when already on the page
              onClick={() => { if (link.href === "/drafts") window.dispatchEvent(new Event("drafts:restart")); }}
              aria-current={active(link.href) ? "page" : undefined}
              className={`flex min-h-10 items-center justify-between rounded-lg px-3 py-2 text-sm font-semibold motion-safe:transition-colors ${
                active(link.href) ? "bg-nav-2 text-nav-text" : "text-nav-muted hover:bg-nav-hover hover:text-nav-text"
              }`}
            >
              <LinkPending />
              <span className="flex min-w-0 items-center gap-2.5">
                <link.icon aria-hidden="true" className="size-4 shrink-0" />
                <span>{link.label}</span>
              </span>
              {!!link.badge && (
                <span className="rounded-full bg-brand px-2 py-0.5 text-xs font-semibold text-white">{link.badge}</span>
              )}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}
