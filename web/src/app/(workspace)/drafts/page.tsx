import Link from "next/link";
import { Suspense } from "react";

import { DraftChat } from "@/components/draft-chat";
import { DraftList } from "@/components/draft-list";
import { Card, EmptyState, ErrorNote, PageHeader, Pill, Skeleton, formatTime } from "@/components/ui";
import { getDrafts, getDraftTemplates, getSopSessions, getSopTypes, settle } from "@/lib/api";
import { getCurrentPersona } from "@/lib/persona";

// The documents planned next, shown so the scope is visible; not yet available.
const PLANNED = [
  { title: "Audit report and CAPA plan", note: "Observations graded critical, major, other or recommendation; a CAPA row for each." },
  { title: "QP import and release pack", note: "The checklist for the batch's import route, evidence per item with citations, a draft declaration for the QP." },
  { title: "Other SOP types", note: "Deviation management, change control, CAPA and more, each from its own knowledge pack." },
];

export default function DraftsPage() {
  return (
    <>
      <PageHeader title="Draft a document">
        Say what you need and answer the questions the template asks. The draft fills in beside the conversation,
        the template keeps its standard wording, and the Word file goes for review when you generate it.
      </PageHeader>
      <Suspense fallback={<Skeleton lines={3} />}>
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
  const [sop, sow] = await Promise.all([settle(getSopTypes(me.id)), settle(getDraftTemplates(me.id))]);
  if (!sop.data && !sow.data) return <ErrorNote>Drafting is unavailable: {sop.error ?? sow.error}</ErrorNote>;
  return (
    <DraftChat catalogue={{
      person: me.name,
      sop: sop.data ? { types: sop.data.types, clients: sop.data.clients } : null,
      sow: sow.data ? {
        templates: sow.data.templates.filter((t) => !t.problems.length).map((t) => ({ id: t.id, title: t.title, summary: t.summary })),
        clients: sow.data.clients,
      } : null,
      planned: PLANNED,
    }} />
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
    <Card title={`SOPs in progress (${sessions.data.length})`}>
      <ul className="divide-y divide-line-soft">
        {sessions.data.map((s) => (
          <li key={s.id}>
            <Link href={`/drafts/sop/s/${s.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 py-3 hover:bg-page">
              <span className="font-semibold text-strong">{s.client_name}</span>
              <span className="text-body">{s.title} SOP</span>
              {s.client_status === "pending" && <Pill tone="wait">New client, profile to confirm</Pill>}
              {s.invitation && <Pill tone={INVITATION[s.invitation].tone}>{INVITATION[s.invitation].text}</Pill>}
              <span className="ml-auto text-xs text-muted">{s.answered} answered · by {s.created_by_name} · {formatTime(s.updated_at)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

async function Drafts() {
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return null;
  const me = persona.data.current;
  const [templates, drafts] = await Promise.all([settle(getDraftTemplates(me.id)), settle(getDrafts(me.id))]);
  if (!drafts.data) return <ErrorNote>API unreachable: {drafts.error}</ErrorNote>;
  const waiting = drafts.data.filter((d) => d.can_review);
  const others = drafts.data.filter((d) => !d.can_review);
  const broken = templates.data?.templates.filter((t) => t.problems.length) ?? [];

  return (
    <div className="flex flex-col gap-6">
      {broken.map((t) => <ErrorNote key={t.id}>{t.title} has problems and cannot be drafted: {t.problems.join("; ")}</ErrorNote>)}
      {waiting.length > 0 && (
        <Card title={`Waiting for your signature (${waiting.length})`}>
          <DraftList drafts={waiting} />
        </Card>
      )}
      <Card title="Generated documents">
        {others.length ? <DraftList drafts={others} /> : <EmptyState>No drafts yet for the engagements you cover.</EmptyState>}
      </Card>
      {templates.data && <p className="text-xs text-faint">{templates.data.register_notice} {templates.data.rate_label}</p>}
    </div>
  );
}
