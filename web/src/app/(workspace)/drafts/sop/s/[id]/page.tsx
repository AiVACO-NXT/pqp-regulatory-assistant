import Link from "next/link";
import { Suspense } from "react";

import { viewSopSession } from "@/app/sop-actions";
import { LinkArrow } from "@/components/icons";
import { SopChat } from "@/components/sop-chat";
import { ErrorNote, PageHeader, Skeleton } from "@/components/ui";

// An SOP in progress for one client: the conversation, the draft, the client's invitation.
export default function SopSessionPage(props: PageProps<"/drafts/sop/s/[id]">) {
  return (
    <>
      <Link href="/drafts" className="text-sm font-medium text-brand-text hover:underline"><LinkArrow direction="left" /> Draft a document</Link>
      <Suspense fallback={<Skeleton lines={8} />}>
        <Session params={props.params} />
      </Suspense>
    </>
  );
}

async function Session({ params }: { params: PageProps<"/drafts/sop/s/[id]">["params"] }) {
  const { id } = await params;
  const opened = await viewSopSession(id);
  if (opened.error !== undefined) return <ErrorNote>{opened.error}</ErrorNote>;
  const { view, layout } = opened;
  return (
    <>
      <PageHeader eyebrow={view.client_record.legal_name} title={`${view.pack.title} SOP`}>
        Started by {view.session.created_by_name}. Answer here, or send questions to the client; every answer records who gave it.
      </PageHeader>
      <SopChat key={view.session.id} initial={view} initialLayout={layout} />
    </>
  );
}
