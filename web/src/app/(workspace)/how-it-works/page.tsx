import Link from "next/link";
import { Suspense } from "react";

import { LinkArrow } from "@/components/icons";
import { LifecycleFlow } from "@/components/lifecycle-flow";
import { Card, ErrorNote, PageHeader, Skeleton } from "@/components/ui";
import { getAssurance, settle } from "@/lib/api";
import { LIFECYCLES } from "@/lib/lifecycles";

export default function HowItWorksPage(props: PageProps<"/how-it-works">) {
  return (
    <>
      <PageHeader title="How it works">
        Who does each step, from a question to its answer and from a request to a signed document. The AI is used in only a few steps; everything else is fixed rules, and every decision that matters is a person&apos;s.
      </PageHeader>
      <Suspense fallback={<Skeleton lines={7} />}>
        <Views searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

// One lifecycle, chosen by the tab in the address; answering a question is the first.
async function Views({ searchParams }: { searchParams: PageProps<"/how-it-works">["searchParams"] }) {
  const sp = await searchParams;
  const flow = LIFECYCLES.find((l) => l.id === sp.tab) ?? LIFECYCLES[0];
  const first = LIFECYCLES[0].id;
  return (
    <>
      <nav aria-label="How it works views" className="flex gap-x-6 overflow-x-auto border-b border-line">
        {LIFECYCLES.map((l) => {
          const on = flow.id === l.id;
          return (
            <Link key={l.id} href={l.id === first ? "/how-it-works" : `/how-it-works?tab=${l.id}`} aria-current={on ? "page" : undefined} scroll={false}
              className={`-mb-px inline-flex h-11 shrink-0 items-center border-b-2 px-0.5 text-sm ${on
                ? "border-brand font-semibold text-brand-text" : "border-transparent font-medium text-muted hover:text-strong"}`}>
              {l.tab}
            </Link>
          );
        })}
      </nav>
      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <h2>{flow.title}</h2>
          <p className="max-w-3xl text-muted">{flow.summary}</p>
        </div>
        <LifecycleFlow key={flow.id} flow={flow} />
        <p className="text-xs text-faint">Status on 4 December 2026. Steps marked planned are not built yet; dashed arrows go back to an earlier step.</p>
        {flow.id === "question" && (
          <Suspense fallback={<Skeleton lines={3} />}>
            <QuestionCounts />
          </Suspense>
        )}
      </section>
    </>
  );
}

// What the question route has actually done so far, counted from the audit trail.
async function QuestionCounts() {
  const res = await settle(getAssurance());
  if (!res.data) return <ErrorNote>API unreachable: {res.error}</ErrorNote>;
  const c = res.data.stats.counts;
  const n = (key: string) => (c[key] ?? 0).toLocaleString("en-GB");
  const audit = res.data.stats.audit;
  const tiles: { label: string; value: string; note: string; href: string }[] = [
    { label: "Questions screened", value: n("runs"), note: `${n("screen_refused_rules")} refused by a rule with no AI call, ${n("screen_refused_ai")} by the AI screen`, href: "/assurance" },
    { label: "Searches", value: n("retrieved"), note: `${n("permission_exclusions")} with another client's documents filtered out, ${n("not_found")} not found`, href: "/documents" },
    { label: "AI drafts", value: n("ai_drafts"), note: `${n("stopped_by_checks")} stopped by a blocking check, ${n("generation_error")} AI failures refused`, href: "/runs" },
    { label: "Tiers", value: `${n("tier_T1")} · ${n("tier_T2")} · ${n("tier_T3")}`, note: "Tier 1 · tier 2 · tier 3, set by the rules", href: "/q9" },
    { label: "Outcomes", value: `${n("decision_released")} · ${n("decision_held_for_review")} · ${n("decision_refused")}`, note: "Answered · held for a QP · refused", href: "/runs" },
    { label: "QP signatures", value: `${n("review_approved")} · ${n("review_rejected")}`, note: "Approved · rejected, each with a password", href: "/reviews" },
    { label: "Audit trail", value: audit.entries.toLocaleString("en-GB"), note: audit.ok ? "Chain intact, verified just now" : "Chain BROKEN", href: "/audit" },
  ];
  return (
    <Card title="So far, from the audit trail">
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map((t) => (
          <li key={t.label}>
            <Link href={t.href} className="flex h-full flex-col gap-1 rounded-lg border border-line-soft p-3 hover:bg-page">
              <span className="text-xs font-medium text-muted">{t.label} <LinkArrow /></span>
              <span className="text-lg font-semibold tabular-nums text-strong">{t.value}</span>
              <span className="text-xs text-faint">{t.note}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-faint">
        In this demo, questions and retrieved passages are sent to an AI model hosted by Groq. In production the model would run inside the client&apos;s own environment.
      </p>
    </Card>
  );
}
