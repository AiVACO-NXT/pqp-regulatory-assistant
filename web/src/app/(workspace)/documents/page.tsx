import { Suspense } from "react";

import { DocumentBrowser, TYPE_LABEL, type DocGroup } from "@/components/document-browser";
import { ErrorNote, PageHeader, Skeleton } from "@/components/ui";
import { getDocuments, settle, type DocumentSummary } from "@/lib/api";
import { getCurrentPersona } from "@/lib/persona";

export default function DocumentsPage() {
  return (
    <>
      <PageHeader title="Document library">Controlled documents and every version. Older versions are kept for the record but never quoted.</PageHeader>
      <Suspense fallback={<Skeleton lines={4} />}>
        <Documents />
      </Suspense>
    </>
  );
}

// Whose documents they are: each client's own records, PQP's shared procedures and company information, public regulations.
function groupsOf(docs: DocumentSummary[]): DocGroup[] {
  const byType = (a: DocumentSummary, b: DocumentSummary) =>
    (TYPE_LABEL[a.doc_type] ?? a.doc_type).localeCompare(TYPE_LABEL[b.doc_type] ?? b.doc_type) || a.code.localeCompare(b.code);
  const clients = [...new Set(docs.filter((d) => d.client_name).map((d) => d.client_name as string))].sort();
  return [
    ...clients.map((name) => ({
      key: name, title: name, note: "Client-confidential: only people assigned to this client can see or search these.",
      docs: docs.filter((d) => d.client_name === name).sort(byType),
    })),
    { key: "shared", title: "PQP procedures, policy and company information", note: "Shared by every PQP engagement and by its licensed import and QP certification work.",
      docs: docs.filter((d) => !d.client_name && !d.public).sort(byType) },
    { key: "public", title: "Public regulations and guidelines", note: "Official published texts.",
      docs: docs.filter((d) => d.public).sort(byType) },
  ].filter((g) => g.docs.length);
}

async function Documents() {
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return <ErrorNote>API unreachable: {persona.error}</ErrorNote>;
  const me = persona.data.current;
  const res = await settle(getDocuments(me.id));
  if (!res.data) return <ErrorNote>API unreachable: {res.error}</ErrorNote>;
  const older = res.data.reduce((n, d) => n + d.versions.length - 1, 0);
  return (
    <>
      <p className="text-sm text-muted">
        Showing what {me.name} can see
        {me.clients.length > 1 ? `, for ${me.clients.join(" and ")}` : me.clients.length === 1 ? `, for ${me.clients[0]} only` : ""}
        {older > 0 && ` · ${older} older version${older === 1 ? "" : "s"} kept`}
      </p>
      <DocumentBrowser groups={groupsOf(res.data)} />
    </>
  );
}
