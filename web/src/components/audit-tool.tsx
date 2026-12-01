"use client";

import { Download, FileUp, LoaderCircle } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { btn, field } from "@/components/library-ui";
import { Card, ErrorNote, Pill } from "@/components/ui";
import type { AuditOptions } from "@/lib/api";

async function save(res: Response, fallback: string) {
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallback;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function AuditTool({ options }: { options: AuditOptions }) {
  const [siteType, setSiteType] = useState(options.site_types[0]?.id ?? "");
  const defaults = useMemo(() => options.site_types.find((s) => s.id === siteType)?.areas ?? [], [options, siteType]);
  const [areas, setAreas] = useState<string[]>(defaults);
  const [markets, setMarkets] = useState<string[]>(["GB"]);
  const [qp, setQp] = useState(false);
  const [client, setClient] = useState("");
  const [site, setSite] = useState("");
  const [reference, setReference] = useState("");
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [reporting, setReporting] = useState(false);
  const [reportError, setReportError] = useState<{ message: string; issues: string[] } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const upload = useRef<HTMLInputElement>(null);

  const clientRow = options.clients.find((c) => c.id === client);
  const siteRow = clientRow?.sites.find((s) => s.name === site);
  const euGb = markets.some((m) => m === "EU" || m === "GB");

  function chooseType(id: string) {
    setSiteType(id);
    setAreas(options.site_types.find((s) => s.id === id)?.areas ?? []);
  }
  const toggle = (list: string[], set: (v: string[]) => void, id: string) =>
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  async function makeChecklist() {
    setMaking(true);
    setError(null);
    try {
      const res = await fetch("/audits/checklist", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ site_type: siteType, markets, areas, qp_certification: qp && euGb,
          client: clientRow?.name ?? "", auditee: siteRow?.name ?? "", site: siteRow?.address ?? "", reference }),
      });
      if (!res.ok) { setError((await res.json().catch(() => null))?.error ?? "The checklist could not be made."); return; }
      await save(res, "audit checklist.xlsx");
    } catch {
      setError("The checklist could not be made. Try again.");
    } finally {
      setMaking(false);
    }
  }

  async function makeReport(file: File | undefined) {
    if (!file) return;
    setReporting(true);
    setReportError(null);
    setDone(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/audits/report", { method: "POST", body: form });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setReportError({ message: data?.error ?? "The checklist could not be read.", issues: data?.issues ?? [] });
        return;
      }
      const n = res.headers.get("x-observations");
      await save(res, "audit documents.zip");
      setDone(`Drafted the report, observation letter and CAPA response form${n ? ` (${n} observation${n === "1" ? "" : "s"})` : ""}.`);
    } catch {
      setReportError({ message: "The checklist could not be read. Try again.", issues: [] });
    } finally {
      setReporting(false);
      if (upload.current) upload.current.value = "";
    }
  }

  return (
    <>
      {options.status !== "approved" && (
        <p className="rounded-card border border-wait/30 bg-wait-bg px-4 py-3 text-sm text-wait-text">{options.notice}</p>
      )}
      <Card title="1. Checklist" aside={<Pill tone="neutral">Excel</Pill>}>
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-strong">
              Kind of site
              <select value={siteType} onChange={(e) => chooseType(e.target.value)} className={field}>
                {options.site_types.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
              </select>
            </label>
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-sm font-semibold text-strong">Markets the site supplies</legend>
              <div className="flex flex-wrap gap-4">
                {options.markets.map((m) => (
                  <label key={m} className="flex items-center gap-2 text-sm text-body">
                    <input type="checkbox" className="size-[18px] accent-brand" checked={markets.includes(m)}
                      onChange={() => toggle(markets, setMarkets, m)} /> {m}
                  </label>
                ))}
              </div>
            </fieldset>
            {euGb && (
              <label className="flex items-center gap-2 text-sm text-body">
                <input type="checkbox" className="size-[18px] accent-brand" checked={qp} onChange={() => setQp(!qp)} />
                A Qualified Person at the site certifies batches
              </label>
            )}
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-strong">
              Client (optional)
              <select value={client} onChange={(e) => { setClient(e.target.value); setSite(""); }} className={field}>
                <option value="">None, fill in later</option>
                {options.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            {clientRow && clientRow.sites.length > 0 && (
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-strong">
                Site to audit
                <select value={site} onChange={(e) => setSite(e.target.value)} className={field}>
                  <option value="">Fill in later</option>
                  {clientRow.sites.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
                </select>
              </label>
            )}
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-strong">
              Audit reference (optional)
              <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} className={field}
                placeholder="e.g. BLF-AUD-0142" />
            </label>
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-strong">Areas to audit</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {options.areas.map((a) => (
                <label key={a.id} className="flex items-start gap-2 text-sm text-body">
                  <input type="checkbox" className="mt-0.5 size-[18px] shrink-0 accent-brand" checked={areas.includes(a.id)}
                    onChange={() => toggle(areas, setAreas, a.id)} />
                  <span>{a.title}{defaults.includes(a.id) ? "" : <span className="text-muted"> (not usual for this site)</span>}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        {error && <div className="mt-4"><ErrorNote>{error}</ErrorNote></div>}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button type="button" onClick={makeChecklist} disabled={making || !markets.length || !areas.length} className={btn.primary}>
            {making ? <LoaderCircle aria-hidden="true" className="size-[18px] animate-spin" /> : <Download aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />}
            {making ? "Making the checklist…" : "Download checklist"}
          </button>
          <span className="text-sm text-muted">Every requirement that applies, word for word, with a grade list and the records to ask for.</span>
        </div>
      </Card>

      <Card title="2. Report, observation letter and CAPA response form" aside={<Pill tone="neutral">Word</Pill>}>
        <p className="max-w-2xl text-base leading-relaxed text-body">
          Upload the filled checklist. Each observation quotes the requirement it is graded against and gets a response date
          from its grade. The findings and grades stay exactly as you wrote them.
        </p>
        {reportError && (
          <div className="mt-4 rounded-card border border-fail/30 bg-fail-bg px-4 py-3 text-sm text-fail-text">
            <p className="font-semibold">{reportError.message}</p>
            {reportError.issues.length > 0 && (
              <ul className="mt-2 list-disc pl-5">
                {reportError.issues.slice(0, 20).map((i) => <li key={i}>{i}</li>)}
                {reportError.issues.length > 20 && <li>and {reportError.issues.length - 20} more</li>}
              </ul>
            )}
          </div>
        )}
        {done && <p className="mt-4 rounded-card border border-ok/30 bg-ok-bg px-4 py-3 text-sm text-ok-text">{done}</p>}
        <div className="mt-5">
          <input ref={upload} type="file" accept=".xlsx" className="sr-only" id="audit-upload"
            onChange={(e) => makeReport(e.target.files?.[0])} />
          <label htmlFor="audit-upload" className={`${btn.primary} cursor-pointer`} aria-disabled={reporting}>
            {reporting ? <LoaderCircle aria-hidden="true" className="size-[18px] animate-spin" /> : <FileUp aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />}
            {reporting ? "Drafting…" : "Upload filled checklist"}
          </label>
        </div>
      </Card>
    </>
  );
}
