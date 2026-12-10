"use client";

import { ChevronDown, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { Code, StatusPill } from "@/components/ui";
import type { DocumentSummary } from "@/lib/api";

// The document library as one searchable list: type a word or pick a type to narrow all sections at once;
// long sections (the public regulations) stay folded until someone opens them or searches.

export type DocGroup = { key: string; title: string; note: string; docs: DocumentSummary[] };

export const TYPE_LABEL: Record<string, string> = {
  sop: "SOP", policy: "Policy", specification: "Specification", guideline: "Regulation / guideline",
  deviation: "Deviation record", capa: "CAPA record", quality_agreement: "Quality agreement",
};
const typeLabel = (t: string) => TYPE_LABEL[t] ?? t.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export function DocumentBrowser({ groups }: { groups: DocGroup[] }) {
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const total = groups.reduce((n, g) => n + g.docs.length, 0);
  const types = useMemo(() => [...new Set(groups.flatMap((g) => g.docs.map((d) => d.doc_type)))].sort((a, b) => typeLabel(a).localeCompare(typeLabel(b))), [groups]);
  const needle = q.trim().toLowerCase();
  const filtering = needle !== "" || type !== "";
  const shown = groups.map((g) => ({
    ...g,
    docs: g.docs.filter((d) => (!type || d.doc_type === type) && (!needle || `${d.title} ${d.code} ${d.owner ?? ""} ${typeLabel(d.doc_type)}`.toLowerCase().includes(needle))),
  })).filter((g) => g.docs.length);
  const count = shown.reduce((n, g) => n + g.docs.length, 0);

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-[14rem] flex-1">
          <span className="sr-only">Search documents</span>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by title, code or owner"
            className="h-11 w-full rounded-xl border border-line-strong bg-card pl-10 pr-3 text-base text-strong placeholder:text-faint" />
        </label>
        <label className="flex items-center gap-2 text-sm text-muted">
          <span className="sr-only sm:not-sr-only">Type</span>
          <select value={type} onChange={(e) => setType(e.target.value)}
            className="h-11 rounded-xl border border-line-strong bg-card px-3 text-base text-strong">
            <option value="">All types</option>
            {types.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}
          </select>
        </label>
        <p role="status" className="text-sm text-muted">{filtering ? `${count} of ${total}` : `${total} documents`}</p>
      </div>

      {shown.length === 0 && (
        <p className="rounded-card border border-dashed border-line-strong bg-card px-5 py-8 text-center text-sm text-muted">
          No documents match. Try a different word or type.
        </p>
      )}
      {shown.map((g) => <Section key={g.key} g={g} fold={g.key === "public" && !filtering} />)}
    </>
  );
}

function Section({ g, fold }: { g: DocGroup; fold: boolean }) {
  // folded sections open on click; searching opens everything that has a match
  const [open, setOpen] = useState(false);
  const expanded = !fold || open;
  return (
    <section className="flex flex-col gap-2">
      <button type="button" aria-expanded={expanded} disabled={!fold} onClick={() => setOpen(!open)}
        className="flex items-start justify-between gap-3 text-left disabled:cursor-default">
        <span>
          <h2 className="flex items-baseline gap-2">{g.title} <span className="text-base font-normal text-faint">{g.docs.length}</span></h2>
          <span className="block text-sm text-muted">{g.note}</span>
        </span>
        {fold && <ChevronDown aria-hidden="true" className={`mt-1.5 size-5 shrink-0 text-muted transition-transform ${expanded ? "rotate-180" : ""}`} />}
      </button>
      {expanded && <DocTable docs={g.docs} />}
    </section>
  );
}

function DocTable({ docs }: { docs: DocumentSummary[] }) {
  return (
    <div className="overflow-x-auto rounded-card border border-line bg-card shadow-card">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b border-line text-xs text-faint">
          <tr>
            <th className="px-4 py-3 font-medium">Document</th>
            <th className="px-4 py-3 font-medium">Type</th>
            <th className="px-4 py-3 font-medium">Version</th>
            <th className="px-4 py-3 font-medium">Effective</th>
            <th className="hidden px-4 py-3 font-medium xl:table-cell">Owner</th>
            <th className="hidden px-4 py-3 font-medium xl:table-cell">Sections</th>
            <th className="px-4 py-3 font-medium">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line-soft align-top">
          {docs.map((d) => (
            <tr key={d.code} className="hover:bg-page">
              <td className="px-4 py-3">
                <Link href={`/documents/${encodeURIComponent(d.code)}`} className="font-medium text-strong hover:underline">{d.title}</Link>
                <p><Code className="text-faint">{d.code}</Code></p>
              </td>
              <td className="px-4 py-3 text-xs text-muted">{typeLabel(d.doc_type)}{d.record_state && ` · ${d.record_state}`}</td>
              <td className="px-4 py-3">
                <Code>{d.version}</Code>
                {d.versions.length > 1 && <p className="text-xs text-faint">{d.versions.length - 1} other version(s)</p>}
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-xs text-muted">{d.effective_date ?? "–"}</td>
              <td className="hidden px-4 py-3 text-xs text-muted xl:table-cell">{d.owner ?? "–"}</td>
              <td className="hidden px-4 py-3 text-xs text-muted xl:table-cell">{d.sections}</td>
              <td className="px-4 py-3"><StatusPill status={d.status} regulatory={d.regulatory_status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
