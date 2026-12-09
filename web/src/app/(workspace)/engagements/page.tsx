import Link from "next/link";
import { Suspense } from "react";

import { ClientList } from "@/components/client-list";
import { AttentionList, EngagementTabs, PortfolioStats, searchData } from "@/components/engagement-cards";
import { EngagementSearch } from "@/components/engagement-search";
import { EmptyState, ErrorNote, PageHeader, Skeleton } from "@/components/ui";
import { getWorkspaces, settle } from "@/lib/api";
import { getCurrentPersona } from "@/lib/persona";

export default function EngagementsPage() {
  return (
    <>
      <Header />
      <Suspense fallback={<Skeleton lines={5} />}>
        <Portfolio />
      </Suspense>
    </>
  );
}

function Header() {
  return (
    <PageHeader eyebrow="Portfolio" title="Engagements" actions={<EngagementTabs active="workspaces" />}>
      Every client&apos;s workspace: the engagements its approved statements of work commit PQP to, who is on them, and how the hours are going.
    </PageHeader>
  );
}

async function Portfolio() {
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return <ErrorNote>API unreachable: {persona.error}</ErrorNote>;
  const res = await settle(getWorkspaces(persona.data.current.id));
  if (!res.data) return <ErrorNote>Workspaces could not be loaded: {res.error}</ErrorNote>;
  if (res.data.length === 0) {
    return (
      <EmptyState>
        No client workspaces for you yet. You join a client&apos;s workspace when you are named on one of its engagement teams, or when someone on it adds you.
        To start one, open an approved statement of work in <Link href="/drafts" className="font-semibold text-brand-text hover:underline">Drafts</Link> and start its engagement.
      </EmptyState>
    );
  }
  const { clients, engagements } = searchData(res.data);
  return (
    <>
      <EngagementSearch clients={clients} engagements={engagements} />
      <PortfolioStats list={res.data.flatMap((w) => w.engagements)} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <ClientList workspaces={res.data} />
        <aside className="flex flex-col gap-5 lg:sticky lg:top-6">
          <AttentionList list={res.data} />
        </aside>
      </div>
    </>
  );
}
