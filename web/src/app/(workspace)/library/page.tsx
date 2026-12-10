import { Route, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { LibraryList } from "@/components/library-list";
import { btn, LibraryHeader } from "@/components/library-ui";
import { ErrorNote, Skeleton } from "@/components/ui";
import { getLibrary, settle } from "@/lib/api";
import type { LibraryEntry } from "@/lib/library";
import { getCurrentPersona } from "@/lib/persona";

const INTRO = "The approved templates PQP drafts from. An SME signs off each region before a draft can use it.";

export default function LibraryPage() {
  return (
    <Suspense fallback={<><LibraryHeader title="Knowledge packs">{INTRO}</LibraryHeader><Skeleton lines={5} /></>}>
      <Packs />
    </Suspense>
  );
}

async function Packs() {
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return <ErrorNote>API unreachable: {persona.error}</ErrorNote>;
  const packs = await settle(getLibrary(persona.data.current.id));
  if (!packs.data) return <ErrorNote>The library is unavailable: {packs.error}</ErrorNote>;
  const entries = packs.data;
  const next = entries.find((e) => e.regions.some((r) => e.status[r] === "in_review"));
  return (
    <>
      <LibraryHeader title="Knowledge packs" actions={<>
        <Link href="/how-it-works?tab=pack" className={btn.secondary}>
          <Route aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
          How a pack is approved
        </Link>
        {next && (
          <Link href={`/library/${next.id}`} className={btn.primary}>
            <ShieldCheck aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
            Start reviewing
          </Link>
        )}
      </>}>
        {INTRO}
      </LibraryHeader>
      <Summary entries={entries} />
      <LibraryList entries={entries} />
    </>
  );
}

// Where the library stands, as three figures.
function Summary({ entries }: { entries: LibraryEntry[] }) {
  const states = entries.flatMap((e) => e.regions.map((r) => e.status[r]));
  const count = (s: string) => states.filter((x) => x === s).length;
  const back = count("changes_requested");
  const stats = [
    { k: "Packs", v: String(entries.length) },
    { k: "Sign-offs done", v: `${count("approved")} of ${states.length}` },
    { k: "Waiting for SME review", v: String(count("in_review")) },
    { k: "Sent back for changes", v: String(back), warn: back > 0 },
  ];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line shadow-card sm:grid-cols-4">
      {stats.map((s) => (
        <div key={s.k} className="flex flex-col gap-1 bg-card px-5 py-4">
          <dt className="text-xs font-medium text-muted">{s.k}</dt>
          <dd className={`text-2xl font-semibold leading-tight tabular-nums ${s.warn ? "text-fail-text" : "text-strong"}`}>{s.v}</dd>
        </div>
      ))}
    </dl>
  );
}
