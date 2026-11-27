import { Suspense } from "react";

import { LibraryList } from "@/components/library-list";
import { ErrorNote, PageHeader, Skeleton } from "@/components/ui";
import { getLibrary, settle } from "@/lib/api";
import { getCurrentPersona } from "@/lib/persona";

export default function LibraryPage() {
  return (
    <>
      <PageHeader title="Knowledge packs">
        Every document template PQP drafts from, with a worked example, the questions it asks and the requirements it
        cites. Review a pack as an SME: give feedback on any part of it, upload a reference template, and approve it for
        the regions you can judge.
      </PageHeader>
      <Suspense fallback={<Skeleton lines={5} />}>
        <Packs />
      </Suspense>
    </>
  );
}

async function Packs() {
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return <ErrorNote>API unreachable: {persona.error}</ErrorNote>;
  const packs = await settle(getLibrary(persona.data.current.id));
  if (!packs.data) return <ErrorNote>The library is unavailable: {packs.error}</ErrorNote>;
  return <LibraryList entries={packs.data} />;
}
