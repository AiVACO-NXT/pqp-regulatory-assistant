import { Download, FilePlus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { btn, LibraryHeader } from "@/components/library-ui";
import { ErrorNote, Pill, Skeleton } from "@/components/ui";
import { getTrainingTopics, settle, type TrainingTopic } from "@/lib/api";
import { getCurrentPersona } from "@/lib/persona";

const INTRO = "Editable PowerPoint decks with speaker notes, a quiz and a training record.";

export default function TrainingPage() {
  return (
    <Suspense fallback={<><LibraryHeader title="Training">{INTRO}</LibraryHeader><Skeleton lines={6} /></>}>
      <Topics />
    </Suspense>
  );
}

async function Topics() {
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return <ErrorNote>API unreachable: {persona.error}</ErrorNote>;
  const topics = await settle(getTrainingTopics(persona.data.current.id));
  if (!topics.data) return <ErrorNote>Training decks are unavailable: {topics.error}</ErrorNote>;
  return (
    <>
      <LibraryHeader title="Training">{INTRO}</LibraryHeader>
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2>Core GxP topics</h2>
          <span className="text-sm text-muted">The same for every client</span>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {topics.data.map((t) => <Topic key={t.id} t={t} />)}
        </ul>
      </section>
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-line bg-card p-5 shadow-card sm:p-6">
        <div className="flex max-w-xl flex-col gap-1">
          <h2>Training on a client&apos;s SOP</h2>
          <p className="text-sm text-muted">
            Every SOP draft has its own deck. Open the draft and choose <strong className="font-semibold text-strong">Training deck</strong>.
          </p>
        </div>
        <Link href="/drafts" className={btn.secondary}>
          <FilePlus aria-hidden="true" className="size-[18px]" strokeWidth={1.75} /> Go to drafts
        </Link>
      </section>
    </>
  );
}

function Topic({ t }: { t: TrainingTopic }) {
  return (
    <li className="flex flex-col gap-3 rounded-card border border-line bg-card p-5 shadow-card">
      <div className="flex items-start justify-between gap-2">
        <span className="rounded-md bg-sunken px-2 py-0.5 font-mono text-xs font-medium text-muted">{t.id}</span>
        {t.status !== "approved" && <Pill tone="wait">Pending SME review</Pill>}
      </div>
      <div className="flex flex-1 flex-col gap-1">
        <h3 className="text-base font-semibold text-strong">{t.title}</h3>
        <p className="text-sm text-body">{t.subtitle}</p>
        <p title={t.audience} className="line-clamp-2 text-xs text-muted">For {t.audience.charAt(0).toLowerCase() + t.audience.slice(1)}</p>
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-muted tabular-nums">{t.minutes} min · {t.questions} quiz questions</span>
        <a href={`/training/${t.id}`} className={btn.small}>
          <Download aria-hidden="true" className="size-4" strokeWidth={1.75} /> PowerPoint
        </a>
      </div>
    </li>
  );
}
