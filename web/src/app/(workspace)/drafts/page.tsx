import Link from "next/link";
import { Suspense } from "react";

import { DisclosureSummary } from "@/components/icons";
import { DraftList } from "@/components/draft-list";
import { LinkPending } from "@/components/pending";
import { Card, EmptyState, ErrorNote, PageHeader, Pill, Skeleton } from "@/components/ui";
import { getDrafts, getDraftTemplates, getSopTypes, settle } from "@/lib/api";
import { getCurrentPersona } from "@/lib/persona";

// The two documents planned next, shown so the scope is visible; not yet available.
const NEXT = [
  { title: "Audit report and CAPA plan", note: "Observations graded critical, major, other or recommendation; a CAPA row for each." },
  { title: "QP import and release pack", note: "The checklist for the batch's import route, evidence per item with citations, a draft declaration for the QP." },
];

export default function DraftsPage() {
  return (
    <>
      <PageHeader title="Draft a document">
        Choose a template and client, check the prefilled fields, then generate a Word draft for QP review.
        The template keeps its standard wording.
      </PageHeader>
      <Suspense fallback={<Skeleton lines={2} />}>
        <SopTypesSection />
      </Suspense>
      <Suspense fallback={<Skeleton lines={4} />}>
        <Drafts />
      </Suspense>
    </>
  );
}

// SOPs are drafted from knowledge packs (procedure, flowchart and checks from the client's answers).
async function SopTypesSection() {
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return null;
  const me = persona.data.current;
  const sop = await settle(getSopTypes(me.id));
  if (!sop.data) return <ErrorNote>SOP drafting is unavailable: {sop.error}</ErrorNote>;
  return (
    <section aria-labelledby="sop-heading" className="flex flex-col gap-3">
      <h2 id="sop-heading" className="text-xl font-semibold text-strong">Standard operating procedures</h2>
      <div className="grid gap-4 md:grid-cols-2">
        {sop.data.types.map((t) => (
          <Card key={t.id} className="flex flex-col gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-semibold">{t.title}</h3>
                <Pill tone="neutral">{t.id} · v{t.version}</Pill>
                <Pill tone="wait">{t.status === "approved" ? "SME-approved" : "Pending SME approval"}</Pill>
              </div>
              <p className="mt-1 text-sm text-muted">{t.summary}</p>
              <p className="mt-1 text-xs text-fail-text">{t.notice}</p>
            </div>
            {sop.data.clients.length ? (
              <div className="mt-auto flex flex-col gap-2">
                {sop.data.clients.map((c) => (
                  <Link key={c.id} href={`/drafts/sop/new?type=${t.id}&client=${c.id}`}
                    className="relative rounded-lg action-primary px-3 py-2 text-center text-sm font-semibold motion-safe:active:scale-[0.98]">
                    <LinkPending />
                    Draft for {c.short_name}
                  </Link>
                ))}
              </div>
            ) : (
              <p className="mt-auto text-sm text-muted">{me.name} reads drafts but does not write them.</p>
            )}
          </Card>
        ))}
      </div>
    </section>
  );
}

async function Drafts() {
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return <ErrorNote>API unreachable: {persona.error}</ErrorNote>;
  const me = persona.data.current;
  const [templates, drafts] = await Promise.all([settle(getDraftTemplates(me.id)), settle(getDrafts(me.id))]);
  if (!templates.data || !drafts.data) return <ErrorNote>API unreachable: {templates.error ?? drafts.error}</ErrorNote>;
  const { clients } = templates.data;
  const waiting = drafts.data.filter((d) => d.can_review);
  const others = drafts.data.filter((d) => !d.can_review);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 md:grid-cols-2">
        {templates.data.templates.map((t) => (
          <Card key={t.id} className="flex flex-col gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold">{t.title}</h2>
                <Pill tone="neutral">v{t.version} · {t.status}</Pill>
              </div>
              <p className="mt-1 text-sm text-muted">{t.summary}</p>
            </div>
            {t.problems.length > 0 ? (
              <ErrorNote>This template has problems: {t.problems.join("; ")}</ErrorNote>
            ) : clients.length ? (
              <div className="mt-auto flex flex-col gap-2">
                {clients.map((c) => (
                  <Link key={c.id} href={`/drafts/new?template=${t.id}&client=${c.id}`}
                    className="relative rounded-lg action-primary px-3 py-2 text-center text-sm font-semibold motion-safe:active:scale-[0.98]">
                    <LinkPending />
                    Draft for {c.short_name}
                  </Link>
                ))}
              </div>
            ) : (
              <p className="mt-auto text-sm text-muted">{me.name} reads drafts but does not write them.</p>
            )}
          </Card>
        ))}
      </div>
      <details className="rounded-card border border-line bg-white p-4">
        <DisclosureSummary className="font-medium text-strong">Planned document templates</DisclosureSummary>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {NEXT.map((n) => (
            <li key={n.title} className="rounded-lg bg-page p-3">
              <h2 className="font-semibold text-strong">{n.title}</h2>
              <p className="mt-1 text-sm text-muted">{n.note}</p>
            </li>
          ))}
        </ul>
      </details>

      {waiting.length > 0 && (
        <Card title={`Waiting for your signature (${waiting.length})`}>
          <DraftList drafts={waiting} />
        </Card>
      )}
      <Card title="Generated documents">
        {others.length ? <DraftList drafts={others} /> : <EmptyState>No drafts yet for the engagements you cover.</EmptyState>}
      </Card>
      <p className="text-xs text-faint">{templates.data.register_notice} {templates.data.rate_label}</p>
    </div>
  );
}
