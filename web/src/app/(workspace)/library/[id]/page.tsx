import Link from "next/link";
import { Suspense } from "react";

import { LinkArrow } from "@/components/icons";
import { PackView } from "@/components/pack-view";
import { ErrorNote, PageHeader, Pill, Skeleton } from "@/components/ui";
import { getLibraryPack, settle } from "@/lib/api";
import { REGION_SHORT, STATE_TEXT, STATE_TONE } from "@/lib/library";
import { getCurrentPersona } from "@/lib/persona";

export default function PackPage(props: PageProps<"/library/[id]">) {
  return (
    <>
      <Link href="/library" className="text-sm font-medium text-brand-text hover:underline"><LinkArrow direction="left" /> Knowledge packs</Link>
      <Suspense fallback={<Skeleton lines={8} />}>
        <Pack params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Pack({ params, searchParams }: { params: PageProps<"/library/[id]">["params"]; searchParams: PageProps<"/library/[id]">["searchParams"] }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return <ErrorNote>API unreachable: {persona.error}</ErrorNote>;
  const pack = await settle(getLibraryPack(persona.data.current.id, id));
  if (!pack.data) return <ErrorNote>This knowledge pack could not be opened: {pack.error}</ErrorNote>;
  const p = pack.data;
  return (
    <>
      <PageHeader eyebrow={`${p.doc_type} · ${p.code}`} title={p.title}>{p.summary}</PageHeader>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Version {p.version} ({p.label})</span>
        {p.regions.map((r) => <Pill key={r} tone={STATE_TONE[p.status[r]]}>{REGION_SHORT[r] ?? r}: {STATE_TEXT[p.status[r]]}</Pill>)}
      </div>
      <PackView key={`${p.id}:${p.version}`} pack={p} me={persona.data.current.name} initialTab={typeof sp.tab === "string" ? sp.tab : undefined}
        notice={typeof sp.error === "string" ? { error: sp.error } : typeof sp.uploaded === "string" ? { ok: `Uploaded ${sp.uploaded}.` } : undefined} />
    </>
  );
}
