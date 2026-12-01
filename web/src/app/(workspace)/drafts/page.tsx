import Link from "next/link";
import { Suspense } from "react";

import { DraftChat } from "@/components/draft-chat";
import { DraftList, draftTitles } from "@/components/draft-list";
import { LinkPending } from "@/components/pending";
import { EmptyState, ErrorNote, PageHeader, Pill, Skeleton, formatTime } from "@/components/ui";
import { getDrafts, getDraftTemplates, getSopSessions, getSopTypes, settle, type DraftStatus } from "@/lib/api";
import { DRAFT_STATUS } from "@/lib/drafts";
import { getCurrentPersona } from "@/lib/persona";

// The documents planned next, shown so the scope is visible; not yet available.
const PLANNED = [
  { title: "Audit report and CAPA plan", note: "Observations graded critical, major, other or recommendation; a CAPA row for each." },
  { title: "QP import and release pack", note: "The checklist for the batch's import route, evidence per item with citations, a draft declaration for the QP." },
  { title: "More SOP types", note: "Release, import and clinical supply next (QP certification, IMP import), then the laboratory, validation, materials and distribution SOPs, each from its own knowledge pack." },
];

export default function DraftsPage() {
  return (
    <>
      <PageHeader title="Drafts">Pick what to draft and who it is for. For a statement of work, tell the assistant what the client asked; for an SOP, answer its questions. Then send the Word draft for review.</PageHeader>
      <Suspense fallback={<Skeleton lines={2} />}>
        <Start />
      </Suspense>
      <Suspense fallback={<Skeleton lines={2} />}>
        <InProgress />
      </Suspense>
      <Suspense fallback={<Skeleton lines={4} />}>
        <Drafts />
      </Suspense>
    </>
  );
}

async function Start() {
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return <ErrorNote>API unreachable: {persona.error}</ErrorNote>;
  const me = persona.data.current;
  const [sop, sow, inProgress] = await Promise.all([
    settle(getSopTypes(me.id)), settle(getDraftTemplates(me.id)), settle(getSopSessions(me.id)),
  ]);
  if (!sop.data && !sow.data) return <ErrorNote>Drafting is unavailable: {sop.error ?? sow.error}</ErrorNote>;
  return (
    <>
      {!sop.data && <ErrorNote>SOP templates could not be loaded, so only statements of work are offered: {sop.error}</ErrorNote>}
      {!sow.data && <ErrorNote>Statement of work templates could not be loaded, so only SOPs are offered: {sow.error}</ErrorNote>}
      <DraftChat catalogue={{
        person: me.name,
        sop: sop.data ? { types: sop.data.types, clients: sop.data.clients, inProgress: inProgress.data ?? [] } : null,
        sow: sow.data ? {
          templates: sow.data.templates.filter((t) => !t.problems.length).map((t) => ({ id: t.id, title: t.title, summary: t.summary })),
          clients: sow.data.clients,
          rateNotice: sow.data.rate_label,
        } : null,
        planned: PLANNED,
      }} />
    </>
  );
}

function Group({ title, count, tone, children }: { title: string; count: number; tone: "wait" | "ok" | "fail" | "neutral"; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <div className="flex items-center gap-2.5">
        <h2>{title}</h2>
        <Pill tone={tone}>{count}</Pill>
      </div>
      {children}
    </section>
  );
}

// SOPs being prepared, saved as they are answered: anyone at PQP may pick one up.
const INVITATION: Record<string, { tone: "wait" | "ok" | "neutral"; text: string }> = {
  open: { tone: "wait", text: "Waiting for the client" },
  answered: { tone: "ok", text: "Client answered" },
  expired: { tone: "neutral", text: "Client link expired" },
};

async function InProgress() {
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return null;
  const sessions = await settle(getSopSessions(persona.data.current.id));
  if (!sessions.data?.length) return null;
  return (
    <Group title="In progress" count={sessions.data.length} tone="neutral">
      <ul className="divide-y divide-line-soft overflow-hidden rounded-card border border-line bg-card">
        {sessions.data.map((s) => (
          <li key={s.id}>
            <Link href={`/drafts/sop/s/${s.id}`} className="relative flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3.5 hover:bg-page">
              <LinkPending />
              <span className="font-semibold text-strong">{s.title} SOP</span>
              <span className="text-body">{s.client_name}</span>
              {s.invitation && <Pill tone={INVITATION[s.invitation].tone}>{INVITATION[s.invitation].text}</Pill>}
              <span className="ml-auto text-sm text-muted">{s.answered} answered · {s.created_by_name}, {formatTime(s.updated_at)}</span>
              <span className="text-sm font-semibold text-brand-text">Continue</span>
            </Link>
          </li>
        ))}
      </ul>
    </Group>
  );
}

// Drafts grouped by where they stand, the ones that need someone first.
const ORDER: DraftStatus[] = ["rejected", "pending_review", "approved"];
const GROUP_TITLE: Record<DraftStatus, string> = {
  rejected: "Returned for changes",
  pending_review: DRAFT_STATUS.pending_review.label,
  approved: DRAFT_STATUS.approved.label,
};

async function Drafts() {
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return null;
  const me = persona.data.current;
  const [templates, titles, drafts] = await Promise.all([
    settle(getDraftTemplates(me.id)), draftTitles(me.id), settle(getDrafts(me.id)),
  ]);
  if (!drafts.data) return <ErrorNote>API unreachable: {drafts.error}</ErrorNote>;
  const mine = drafts.data.filter((d) => d.can_review);
  const others = drafts.data.filter((d) => !d.can_review);
  const broken = templates.data?.templates.filter((t) => t.problems.length) ?? [];

  return (
    <>
      {broken.map((t) => <ErrorNote key={t.id}>{t.title} has problems and cannot be drafted: {t.problems.join("; ")}</ErrorNote>)}
      {mine.length > 0 && (
        <Group title="Waiting for your signature" count={mine.length} tone="wait">
          <DraftList drafts={mine} titles={titles} status={false} />
        </Group>
      )}
      {ORDER.map((status) => {
        const rows = others.filter((d) => d.status === status);
        return rows.length > 0 && (
          <Group key={status} title={GROUP_TITLE[status]} count={rows.length} tone={DRAFT_STATUS[status].tone}>
            <DraftList drafts={rows} titles={titles} status={false} />
          </Group>
        );
      })}
      {!drafts.data.length && <EmptyState>No drafts yet for the engagements you cover.</EmptyState>}
    </>
  );
}
