import type { PreviewBlock, Segment } from "@/lib/api";

// The Word preview uses quiet highlights for editable fields and placeholders.
// The same blocks build the Word file on the server, so what is previewed is what is signed.
function Seg({ s, onPick }: { s: Segment; onPick?: (field: string) => void }) {
  if (!s.field) return <>{s.text}</>;
  const cls = s.filled
    ? "rounded-[3px] bg-brand-soft px-0.5 text-strong decoration-brand/40 underline-offset-2 hover:underline"
    : "rounded-[3px] bg-accent-soft px-0.5 font-medium text-muted";
  return onPick ? (
    <button type="button" onClick={() => onPick(s.field!)} className={`${cls} text-left`} title="Go to this field">
      {s.text}
    </button>
  ) : (
    <span className={cls}>{s.text}</span>
  );
}

function Line({ segs, onPick }: { segs: Segment[]; onPick?: (field: string) => void }) {
  return <>{segs.map((s, i) => <Seg key={i} s={s} onPick={onPick} />)}</>;
}

export function DraftPreview({ blocks, stamp, onPick }: {
  blocks: PreviewBlock[];
  stamp: string;
  onPick?: (field: string) => void;
}) {
  const stampTone = stamp === "APPROVED" ? "text-ok-text"
    : stamp === "DRAFT · REJECTED" ? "text-fail-text"
    : onPick ? "text-muted" : "text-wait-text";
  return (
    <article className="relative rounded-xl border border-line bg-white px-6 py-7 font-serif text-[14px] leading-relaxed text-body shadow-card sm:px-9">
      <p className={`mb-4 text-right font-sans text-xs font-bold tracking-[0.12em] ${stampTone}`}>
        {stamp}
      </p>
      {blocks.map((b, i) => {
        switch (b.kind) {
          case "h1":
            return <h2 key={i} className="mb-2 text-center font-sans text-lg font-bold text-strong"><Line segs={b.segments} onPick={onPick} /></h2>;
          case "h2":
            return <h3 key={i} className="mb-1.5 mt-5 font-sans text-[15px] font-bold text-strong"><Line segs={b.segments} onPick={onPick} /></h3>;
          case "h3":
            return <h4 key={i} className="mb-1 mt-3 font-sans text-sm font-semibold text-strong"><Line segs={b.segments} onPick={onPick} /></h4>;
          case "center":
            return <p key={i} className="mb-1 text-center"><Line segs={b.segments} onPick={onPick} /></p>;
          case "p":
            return <p key={i} className="mb-2.5"><Line segs={b.segments} onPick={onPick} /></p>;
          case "bullets":
            return (
              <ul key={i} className="mb-2.5 list-disc pl-5">
                {b.items.map((item, j) => <li key={j}><Line segs={item} onPick={onPick} /></li>)}
              </ul>
            );
          case "table":
            return (
              <div key={i} className="mb-3 overflow-x-auto">
                <table className="w-full border-collapse font-sans text-[12.5px]">
                  <thead>
                    <tr>{b.header.map((h, j) => <th key={j} className="border border-line bg-page px-2 py-1 text-left font-semibold text-strong"><Line segs={h} /></th>)}</tr>
                  </thead>
                  <tbody>
                    {b.rows.map((row, r) => (
                      <tr key={r}>{row.map((c, j) => <td key={j} className="border border-line px-2 py-1 align-top"><Line segs={c} onPick={onPick} /></td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "signatures":
            return (
              <div key={i} className="mt-6 grid gap-6 font-sans text-[13px] sm:grid-cols-2">
                {b.parties.map((p, j) => (
                  <div key={j}>
                    <p>For and on behalf of</p>
                    <p className="font-semibold text-strong"><Line segs={p.party} onPick={onPick} /></p>
                    <div className="my-5 border-b border-line-strong" />
                    <p>Name: <Line segs={p.name} onPick={onPick} /></p>
                    <p>Title: <Line segs={p.title} onPick={onPick} /></p>
                    <p>Date:</p>
                  </div>
                ))}
              </div>
            );
        }
      })}
    </article>
  );
}
