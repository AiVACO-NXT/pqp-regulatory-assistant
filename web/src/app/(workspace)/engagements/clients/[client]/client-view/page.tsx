import { Eye } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ClientViewBody } from "@/components/client-view";
import { ErrorNote, Skeleton } from "@/components/ui";
import { getClientPreview, settle } from "@/lib/api";
import { getCurrentPersona } from "@/lib/persona";

// PQP's preview of what a client contact sees in the client area, before giving anyone access.
export default function ClientPreviewPage(props: PageProps<"/engagements/clients/[client]/client-view">) {
  return (
    <Suspense fallback={<Skeleton lines={6} />}>
      <Preview params={props.params} />
    </Suspense>
  );
}

async function Preview({ params }: { params: PageProps<"/engagements/clients/[client]/client-view">["params"] }) {
  const { client } = await params;
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return <ErrorNote>API unreachable: {persona.error}</ErrorNote>;
  const res = await settle(getClientPreview(persona.data.current.id, decodeURIComponent(client)));
  if (!res.data) {
    if (res.error?.includes("404")) notFound();
    return <ErrorNote>The client view could not be loaded: {res.error}</ErrorNote>;
  }
  return (
    <>
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs font-medium text-faint">
        <Link href="/engagements" className="text-brand-text hover:underline">Engagements</Link>
        <span aria-hidden="true">/</span>
        <Link href={`/engagements/clients/${client}`} className="text-brand-text hover:underline">{res.data.client_name}</Link>
        <span aria-hidden="true">/</span>
        <span>Client view</span>
      </nav>
      <p className="flex items-center gap-2 rounded-lg bg-brand-soft px-4 py-3 text-sm text-brand-text">
        <Eye aria-hidden="true" className="size-4 shrink-0" />
        A preview of what a contact at {res.data.client_name} sees in the client area, besides the status reports sent to them. Subtasks, notes, time entries, who booked which hours and every fee stay inside PQP.
      </p>
      <ClientViewBody view={res.data} />
    </>
  );
}
