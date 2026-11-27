"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Pill } from "@/components/ui";
import { REGION_SHORT, STATE_TEXT, STATE_TONE, type LibraryEntry, type RegionState } from "@/lib/library";

// The library: search by words in a pack's title, summary and content, and filter by document type,
// area, approval status, region and date of last review (LIB-03, LIB-04).

const field = "rounded-lg border border-line-strong bg-white px-3 py-2 text-sm text-strong focus:border-brand";
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "Never");

export function LibraryList({ entries }: { entries: LibraryEntry[] }) {
  const [text, setText] = useState("");
  const [type, setType] = useState("");
  const [area, setArea] = useState("");
  const [state, setState] = useState<RegionState | "">("");
  const [region, setRegion] = useState("");
  const [reviewed, setReviewed] = useState("");   // "never" | "30" | "365"
  const [cutoff, setCutoff] = useState(0);         // set when the filter is chosen, not while rendering
  const types = [...new Set(entries.map((e) => e.doc_type))];
  const areas = [...new Set(entries.map((e) => e.area))];
  const regions = [...new Set(entries.flatMap((e) => e.regions))];
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = entries.filter((e) => {
    const haystack = `${e.title} ${e.summary} ${e.code} ${e.search}`.toLowerCase();
    if (words.some((w) => !haystack.includes(w))) return false;
    if (type && e.doc_type !== type) return false;
    if (area && e.area !== area) return false;
    if (region && !e.regions.includes(region)) return false;
    if (state && !Object.entries(e.status).some(([r, s]) => s === state && (!region || r === region))) return false;
    if (reviewed === "never" && e.last_decision) return false;
    if (reviewed && reviewed !== "never" && (!e.last_decision || new Date(e.last_decision).getTime() < cutoff)) return false;
    return true;
  });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-card border border-line bg-white p-4 shadow-card">
        <label className="relative">
          <span className="sr-only">Search the knowledge packs</span>
          <Search aria-hidden className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search titles, wording, questions and requirements"
            className={`${field} w-full pl-9`} />
        </label>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Document type" value={type} onChange={(e) => setType(e.target.value)} className={field}>
            <option value="">All document types</option>
            {types.map((t) => <option key={t}>{t}</option>)}
          </select>
          <select aria-label="Area" value={area} onChange={(e) => setArea(e.target.value)} className={field}>
            <option value="">All areas</option>
            {areas.map((a) => <option key={a}>{a}</option>)}
          </select>
          <select aria-label="Approval status" value={state} onChange={(e) => setState(e.target.value as RegionState | "")} className={field}>
            <option value="">Any approval status</option>
            {(Object.keys(STATE_TEXT) as RegionState[]).map((s) => <option key={s} value={s}>{STATE_TEXT[s]}</option>)}
          </select>
          <select aria-label="Region" value={region} onChange={(e) => setRegion(e.target.value)} className={field}>
            <option value="">All regions</option>
            {regions.map((r) => <option key={r} value={r}>{r === "ALL" ? "One approval for every region" : REGION_SHORT[r] ?? r}</option>)}
          </select>
          <select aria-label="Last review" value={reviewed} onChange={(e) => { setReviewed(e.target.value); setCutoff(Date.now() - Number(e.target.value || 0) * 86400000); }} className={field}>
            <option value="">Any review date</option>
            <option value="30">Reviewed in the last 30 days</option>
            <option value="365">Reviewed in the last year</option>
            <option value="never">Never reviewed</option>
          </select>
        </div>
      </div>
      <p className="text-sm text-muted" aria-live="polite">{shown.length} of {entries.length} packs</p>
      <ul className="flex flex-col gap-3">
        {shown.map((e) => (
          <li key={e.id}>
            <Link href={`/library/${e.id}`} className="block rounded-card border border-line bg-white p-4 shadow-card hover:border-brand/50">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-lg font-semibold text-strong">{e.title}</span>
                <Pill tone="neutral">{e.doc_type}</Pill>
                <Pill tone="neutral">{e.code} · v{e.version} ({e.label})</Pill>
                {e.open_feedback > 0 && <Pill tone="wait">{e.open_feedback} open feedback</Pill>}
              </div>
              <p className="mt-1 text-sm text-muted">{e.summary}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                {e.regions.map((r) => (
                  <Pill key={r} tone={STATE_TONE[e.status[r]]}>{REGION_SHORT[r] ?? r}: {STATE_TEXT[e.status[r]]}</Pill>
                ))}
                <span className="ml-auto text-muted">{e.area} · version since {when(e.since)} · last SME decision {when(e.last_decision)}</span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {!shown.length && <p className="rounded-lg bg-page p-4 text-sm text-muted">No pack matches. Clear a filter or search for other words.</p>}
    </div>
  );
}
