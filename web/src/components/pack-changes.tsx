import { REGION_SHORT, type DiffRun, type PackChange } from "@/lib/library";

// The changes between two knowledge pack versions, grouped (wording, questions, rules, procedure,
// requirements), each with the regions it applies to and its differences word by word.

const CHANGE_TEXT = { added: "Added", removed: "Removed", changed: "Changed" } as const;
const CHANGE_TONE = { added: "bg-ok-bg text-ok-text", removed: "bg-fail-bg text-fail-text", changed: "bg-wait-bg text-wait-text" } as const;

function Diff({ runs }: { runs: DiffRun[] }) {
  return (
    <span>
      {runs.map((r, i) => r.op === "same"
        ? <span key={i}>{r.text} </span>
        : r.op === "added"
          ? <ins key={i} className="rounded-sm bg-ok-bg px-0.5 text-ok-text no-underline">{r.text} </ins>
          : <del key={i} className="rounded-sm bg-fail-bg px-0.5 text-fail-text">{r.text} </del>)}
    </span>
  );
}

export function PackChanges({ changes }: { changes: PackChange[] }) {
  if (!changes.length) return <p className="rounded-lg bg-page p-3 text-sm text-muted">No differences.</p>;
  const groups = [...new Set(changes.map((c) => c.group))];
  return (
    <div className="flex flex-col gap-4">
      {groups.map((g) => (
        <section key={g}>
          <h3 className="mb-1.5 text-sm font-semibold uppercase tracking-wide text-muted">{g} ({changes.filter((c) => c.group === g).length})</h3>
          <ul className="flex flex-col gap-2">
            {changes.filter((c) => c.group === g).map((c) => (
              <li key={`${c.kind}:${c.id}`} className="rounded-lg border border-line-soft bg-white p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${CHANGE_TONE[c.change]}`}>{CHANGE_TEXT[c.change]}</span>
                  <span className="font-semibold text-strong">{c.label}</span>
                  <span className="rounded bg-sunken px-1.5 py-0.5 text-[11px] text-muted">
                    {c.regions ? `${c.regions.map((r) => REGION_SHORT[r] ?? r).join(", ")} only` : "All regions"}
                  </span>
                </div>
                {c.text && <p className={`mt-1 ${c.change === "removed" ? "text-fail-text line-through" : "text-body"}`}>{c.text}</p>}
                {c.fields.length > 0 && (
                  <dl className="mt-1.5 grid gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
                    {c.fields.map((f) => (
                      <div key={f.field} className="contents">
                        <dt className="font-mono text-[11px] text-muted">{f.field}</dt>
                        <dd className="text-body">{f.diff.length ? <Diff runs={f.diff} /> : `${f.before ?? "none"} → ${f.after ?? "none"}`}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
