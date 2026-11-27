import type { SopBlock, SopSegment } from "@/lib/sop";

// The SOP preview: the same blocks the API builds the Word file from, so what is previewed is what is
// recorded. Answers show as quiet highlights (click one to jump to its question), missing answers and
// procedures the client has not written yet show as visible gaps, never as invented text.

function Seg({ s, onPick }: { s: SopSegment; onPick?: (field: string) => void }) {
  const base = s.strong ? "font-semibold text-strong" : "";
  if (s.kind === "gap") return <span className="rounded-[3px] bg-fail-bg px-0.5 font-medium text-fail-text">{s.text}</span>;
  if (!s.field) {
    return s.filled === false
      ? <span className="rounded-[3px] bg-accent-soft px-0.5 font-medium text-muted">{s.text}</span>
      : <span className={base}>{s.text}</span>;
  }
  const cls = s.filled
    ? "rounded-[3px] bg-brand-soft px-0.5 text-strong decoration-brand/40 underline-offset-2 hover:underline"
    : "rounded-[3px] bg-accent-soft px-0.5 font-medium text-muted";
  return onPick ? (
    <button type="button" onClick={() => onPick(s.field!)} className={`${cls} text-left`} title="Go to the question">
      {s.text}
    </button>
  ) : (
    <span className={cls}>{s.text}</span>
  );
}

function Line({ segs, onPick }: { segs: SopSegment[]; onPick?: (field: string) => void }) {
  return <>{segs.map((s, i) => <Seg key={i} s={s} onPick={onPick} />)}</>;
}

export function SopPreview({ blocks, stamp, onPick, onStep, activeNode }: {
  blocks: SopBlock[];
  stamp: string;
  onPick?: (field: string) => void;
  onStep?: (node: string) => void;
  activeNode?: string | null;
}) {
  return (
    <article className="relative rounded-xl border border-line bg-white px-5 py-6 font-serif text-[14px] leading-relaxed text-body shadow-card sm:px-8">
      <p className="mb-3 text-right font-sans text-xs font-bold tracking-[0.12em] text-fail-text">{stamp}</p>
      {blocks.map((b, i) => {
        switch (b.kind) {
          case "notice":
            return (
              <p key={i} role="note" className="mb-4 rounded-lg bg-fail-bg px-3 py-2 font-sans text-[13px] font-semibold text-fail-text">
                {b.text}
              </p>
            );
          case "title":
            return (
              <header key={i} className="mb-3 text-center font-sans">
                <h2 className="text-xl font-bold text-strong">{b.text}</h2>
                <p className="text-sm text-muted">{b.sub}</p>
              </header>
            );
          case "control":
            return (
              <table key={i} className="mb-4 w-full border-collapse font-sans text-[12.5px]">
                <tbody>
                  {b.rows.map((r) => (
                    <tr key={r.label}>
                      <th scope="row" className="w-40 border border-line bg-page px-2 py-1 text-left font-semibold text-strong">{r.label}</th>
                      <td className="border border-line px-2 py-1">{r.text}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          case "h2":
            return <h3 key={i} id={b.section ? `sop-${b.section}` : undefined} className="mb-1.5 mt-5 scroll-mt-4 font-sans text-[15px] font-bold text-strong">{b.text}</h3>;
          case "h3":
            return <h4 key={i} className="mb-1 mt-3 font-sans text-sm font-semibold text-strong">{b.text}</h4>;
          case "p":
            return <p key={i} className="mb-2.5"><Line segs={b.segments} onPick={onPick} /></p>;
          case "bullets":
            return (
              <ul key={i} className="mb-2.5 list-disc pl-5">
                {b.items.map((item, j) => <li key={j}><Line segs={item} onPick={onPick} /></li>)}
              </ul>
            );
          case "roles":
            return (
              <ul key={i} className="mb-2.5 list-disc pl-5">
                {b.items.map((r) => (
                  <li key={r.title + r.role}>
                    <span className="font-semibold text-strong">{r.title}</span> ({r.role}): <Line segs={r.duties} />
                    {r.steps.length > 0 && <span className="text-muted"> Steps {r.steps.join(", ")}.</span>}
                  </li>
                ))}
              </ul>
            );
          case "terms":
            return (
              <dl key={i} className="mb-2.5 space-y-1.5">
                {b.items.map((t) => (
                  <div key={t.term}>
                    <dt className="inline font-semibold text-strong">{t.term}: </dt>
                    <dd className="inline">{t.definition} <span className="font-sans text-xs text-muted">({t.source})</span></dd>
                  </div>
                ))}
              </dl>
            );
          case "table":
            return (
              <figure key={i} className="mb-3">
                {b.caption && <figcaption className="mb-1 font-sans text-[12.5px] font-semibold text-strong">{b.caption}</figcaption>}
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse font-sans text-[12.5px]">
                    <thead>
                      <tr>{b.header.map((h) => <th key={h} className="border border-line bg-page px-2 py-1 text-left font-semibold text-strong">{h}</th>)}</tr>
                    </thead>
                    <tbody>
                      {b.rows.map((row, r) => (
                        <tr key={r}>{row.map((c, j) => <td key={j} className="border border-line px-2 py-1 align-top">{c}</td>)}</tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </figure>
            );
          case "steps":
            return (
              <ol key={i} className="mb-2.5 space-y-1.5">
                {b.items.map((s) => {
                  const active = activeNode === s.node;
                  const body = (
                    <>
                      <span className="font-sans font-bold text-strong">{s.step}</span>{" "}
                      <span className="font-semibold text-strong">{s.role}:</span> <Line segs={s.segments} onPick={onPick} />
                      {s.then.length > 0 && <span className="text-muted"> {s.then.join(" ")}</span>}
                    </>
                  );
                  return (
                    <li key={s.node} id={`step-${s.node}`}
                      className={`scroll-mt-4 rounded-md px-1.5 py-0.5 ${active ? "bg-brand-soft ring-1 ring-brand/40" : ""}`}>
                      {onStep ? (
                        <span role="button" tabIndex={0} onClick={() => onStep(s.node)} onKeyDown={(e) => e.key === "Enter" && onStep(s.node)}
                          className="cursor-pointer" title="Show this step in the flowchart">{body}</span>
                      ) : body}
                    </li>
                  );
                })}
              </ol>
            );
          case "diagram":
            return b.status === "ready" && b.svg ? (
              <figure key={i} className="mb-3 font-sans">
                {/* drawn by the API from the stored layout: the same drawing as the Word file */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(b.svg)}`} alt={b.caption}
                  width={b.width} height={b.height} className="h-auto w-full rounded border border-line-soft" />
                <figcaption className="mt-1 text-center text-xs italic text-muted">
                  {b.caption}{b.print_pt ? ` Printed labels: ${b.print_pt} pt on A4.` : ""}
                </figcaption>
              </figure>
            ) : (
              <div key={i} className="mb-3 rounded-lg border border-dashed border-line-strong p-3 font-sans text-sm text-muted">
                The flowchart appears here once the procedure is complete.
                {b.issues?.length ? <span className="block text-xs">{b.issues[0]}</span> : null}
              </div>
            );
        }
      })}
    </article>
  );
}
