import { CalendarClock, CircleCheck, Flag, Hand, Megaphone, ShieldAlert, Users } from "lucide-react";

import { when } from "@/components/library-ui";
import { Pill } from "@/components/ui";
import type { ReportContent } from "@/lib/api";
import { day, round, TASK_STATUS } from "@/lib/engagements";
import { h, OVERALL, period, reportTitle } from "@/lib/reports";

export type ReportTexts = Pick<ReportContent, "summary" | "next_steps" | "risks" | "client_actions">;
export type ReportEdit = {
  values: ReportTexts;
  onChange: (key: keyof ReportTexts, value: string) => void;
  onBlur: (key: keyof ReportTexts) => void;
  disabled?: boolean;
};

const PROMPT: Record<keyof ReportTexts, string> = {
  summary: "Where the engagement stands, in two or three sentences: what was done in this period and whether it is on plan.",
  next_steps: "What happens next, and when. The deliverables coming up are listed below for you.",
  risks: "Anything that may affect the plan or the hours, and what is being done about it. Leave empty if there is nothing to report.",
  client_actions: "Decisions, documents, access or reviews PQP needs from the client, with the dates they are needed by.",
};

// A status report, laid out as a document: the same on PQP's draft (with its text open to edit), on the client's
// screen, printed or saved as PDF. Everything but the four written parts comes from the engagement's records.
export function ReportDocument({ content, edit, fingerprint }: { content: ReportContent; edit?: ReportEdit; fingerprint?: string | null }) {
  const c = content;
  const texts = edit?.values ?? c;
  const overall = OVERALL[c.overall];
  const facts: [string, React.ReactNode][] = [
    ["Client", c.client_name],
    ["Statement of work", c.engagement.sow_number ?? "Sample engagement"],
    ["Period", period(c.period.start, c.period.end)],
    ["Sent", c.sent_at ? when(c.sent_at) : "Not sent yet"],
  ];
  return (
    <article className="overflow-hidden rounded-2xl border border-line bg-card shadow-card print:rounded-none print:border-0 print:shadow-none">
      <header className="flex flex-col gap-7 px-6 pb-7 pt-8 sm:px-10 sm:pt-10">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="flex min-w-0 flex-col gap-2">
            <p className="text-xs font-bold uppercase tracking-wider text-brand-text">PQP Group</p>
            <h1 className="text-3xl leading-tight">{reportTitle(c.number)}</h1>
            <p className="max-w-xl text-base text-body">{c.engagement.title}</p>
          </div>
          <div className={`flex max-w-[16rem] flex-col gap-1.5 rounded-xl px-4 py-3 ${overall.tone === "ok" ? "bg-ok-bg" : overall.tone === "wait" ? "bg-wait-bg" : "bg-fail-bg"}`}>
            <span className="text-xs font-semibold text-muted">Overall status</span>
            <span className={`flex items-center gap-2 font-display text-xl font-bold ${overall.tone === "ok" ? "text-ok-text" : overall.tone === "wait" ? "text-wait-text" : "text-fail-text"}`}>
              <span aria-hidden="true" className={`size-2.5 rounded-full ${overall.dot}`} />{overall.label}
            </span>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
          {facts.map(([k, v]) => (
            <div key={k} className="flex min-w-0 flex-col gap-1">
              <dt className="text-xs font-semibold text-faint">{k}</dt>
              <dd className="text-sm font-semibold text-strong">{v}</dd>
            </div>
          ))}
        </dl>
      </header>

      <Figures c={c} />

      <div className="flex flex-col divide-y divide-line-soft">
        <Section title="Summary" icon={Flag}>
          <Written text={texts.summary} k="summary" edit={edit} empty="No summary written." large />
        </Section>

        <div className="grid divide-y divide-line-soft lg:grid-cols-2 lg:divide-x lg:divide-y-0">
          <Section title="Finished in this period" icon={CircleCheck}>
            {c.completed.length === 0 ? <p className="text-sm text-faint">No task was finished in this period.</p> : (
              <ul className="flex flex-col gap-3">
                {c.completed.map((t) => (
                  <li key={t.number} className="flex gap-3">
                    <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ok-text" />
                    <span className="flex min-w-0 flex-col">
                      <span className="text-sm font-semibold text-strong">{t.deliverable ?? t.name}</span>
                      <span className="text-xs text-faint">{t.deliverable ? `${t.name} · ` : ""}finished {day(t.done_on)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Coming next" icon={CalendarClock}>
            <Written text={texts.next_steps} k="next_steps" edit={edit} empty="" />
            {c.coming_next.length > 0 ? (
              <ul className="flex flex-col gap-3">
                {c.coming_next.map((t) => (
                  <li key={t.number} className="flex gap-3">
                    <span aria-hidden="true" className={`mt-1.5 size-2 shrink-0 rounded-full ${t.status === "in_progress" ? "bg-brand" : "bg-line-strong"}`} />
                    <span className="flex min-w-0 flex-col">
                      <span className="text-sm font-semibold text-strong">{t.deliverable ?? t.name}</span>
                      <span className="text-xs text-faint">
                        {t.status === "in_progress" ? "In progress" : "Not started"}{t.due ? ` · due by ${day(t.due)}` : ""} · {t.phase}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-faint">{c.engagement.status === "completed" ? "Everything has been delivered." : "Nothing outstanding."}</p>}
          </Section>
        </div>

        {(edit || texts.risks) && (
          <Section title="Risks and issues" icon={ShieldAlert}>
            <Written text={texts.risks} k="risks" edit={edit} empty="" />
          </Section>
        )}
        {(edit || texts.client_actions) && (
          <Section title="What we need from you" icon={Hand}>
            {edit ? <Written text={texts.client_actions} k="client_actions" edit={edit} empty="" /> : (
              <div className="rounded-xl border border-brand/25 bg-brand-soft px-5 py-4">
                <Written text={texts.client_actions} k="client_actions" empty="" />
              </div>
            )}
          </Section>
        )}

        <Section title="Progress by task" aside={`${c.progress.done} of ${c.progress.tasks} done · ${c.progress.in_progress} in progress`}>
          <TaskTable c={c} />
        </Section>

        {c.updates.length > 0 && (
          <Section title="Updates in this period" icon={Megaphone}>
            <ul className="flex flex-col gap-4">
              {c.updates.map((u) => (
                <li key={u.created_at} className="flex flex-col gap-1 border-l-2 border-brand/40 pl-4">
                  <span className="text-xs text-faint">{when(u.created_at)} · {u.author_name}</span>
                  <p className="whitespace-pre-line text-sm leading-relaxed text-body">{u.body}</p>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>

      <footer className="grid gap-6 border-t border-line bg-page px-6 py-7 sm:grid-cols-2 sm:px-10">
        <div className="flex flex-col gap-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-strong"><Users aria-hidden="true" className="size-4 text-brand-text" />Your PQP team</h3>
          {c.team.length === 0 ? <p className="text-sm text-faint">To be named.</p> : (
            <ul className="flex flex-col gap-1.5">
              {c.team.map((m) => (
                <li key={m.name} className="text-sm"><span className="font-semibold text-strong">{m.name}</span><span className="text-muted">, {m.roles.join(", ")}</span></li>
              ))}
            </ul>
          )}
        </div>
        <dl className="flex flex-col gap-2.5 text-sm">
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs font-semibold text-faint">{c.sent_by ? "Sent by" : "Prepared by"}</dt>
            <dd className="font-semibold text-strong">{(c.sent_by ?? c.prepared_by).name}<span className="font-normal text-muted">{(c.sent_by ?? c.prepared_by).title && `, ${(c.sent_by ?? c.prepared_by).title}`}</span></dd>
          </div>
          {c.recipients.length > 0 && (
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs font-semibold text-faint">Sent to</dt>
              <dd className="text-strong">{c.recipients.map((r) => r.name + (r.job_title ? ` (${r.job_title})` : "")).join(", ")}</dd>
            </div>
          )}
          {fingerprint && (
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs font-semibold text-faint">Fingerprint of the report as sent (SHA-256)</dt>
              <dd className="break-all font-mono text-xs text-muted">{fingerprint}</dd>
            </div>
          )}
        </dl>
      </footer>
    </article>
  );
}

function Section({ title, icon: Icon, aside, children }: { title: string; icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>; aside?: string; children: React.ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-4 px-6 py-7 sm:px-10 print:break-inside-avoid">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="flex items-center gap-2 text-lg">{Icon && <Icon aria-hidden={true} className="size-[18px] text-brand-text" />}{title}</h2>
        {aside && <span className="text-xs font-medium text-faint">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

// One of the four parts PQP writes: open to edit on a draft, as paragraphs otherwise.
function Written({ text, k, edit, empty, large = false }: { text: string; k: keyof ReportTexts; edit?: ReportEdit; empty: string; large?: boolean }) {
  if (edit) {
    return (
      <textarea value={edit.values[k]} disabled={edit.disabled} placeholder={PROMPT[k]} aria-label={PROMPT[k]}
        onChange={(e) => edit.onChange(k, e.target.value)} onBlur={() => edit.onBlur(k)}
        className={`field-sizing-content w-full resize-none rounded-xl border border-dashed border-line-strong bg-page/60 px-4 py-3 leading-relaxed text-body placeholder:text-faint hover:border-brand/50 focus:border-solid focus:border-brand focus:bg-card disabled:opacity-60 ${large ? "min-h-32 text-base" : "min-h-24 text-[15px]"}`} />
    );
  }
  if (!text.trim()) return empty ? <p className="text-sm text-faint">{empty}</p> : null;
  return (
    <div className={`flex flex-col gap-3 leading-relaxed text-body ${large ? "text-base" : "text-[15px]"}`}>
      {text.split(/\n{2,}/).map((p, i) => <p key={i} className="whitespace-pre-line">{p}</p>)}
    </div>
  );
}

// The figures under the header: this period, to date against the hours agreed, tasks, and what remains.
function Figures({ c }: { c: ReportContent }) {
  const pct = Math.min(100, c.hours.pct);
  const bar = c.hours.over > 0 || c.hours.health === "action" ? "bg-fail-text" : c.hours.health === "nearing" ? "bg-wait-text" : "bg-brand";
  const figures: { label: string; value: string; small?: string; meter?: boolean }[] = [
    { label: "Hours in this period", value: round(c.hours.used_in_period), small: "h" },
    { label: "Hours to date", value: round(c.hours.used_to_date), small: `of ${h(c.hours.allocated)} · ${c.hours.pct}%`, meter: true },
    { label: "Tasks done", value: `${c.progress.done}/${c.progress.tasks}`, small: `${c.progress.done_in_period} in this period` },
    c.hours.over > 0
      ? { label: "Over the hours agreed", value: round(c.hours.over), small: "h" }
      : { label: "Hours remaining", value: round(c.hours.remaining), small: "h" },
  ];
  return (
    <div className="grid grid-cols-2 gap-px border-y border-line bg-line-soft sm:grid-cols-4">
      {figures.map((f) => (
        <div key={f.label} className="flex flex-col gap-1.5 bg-card px-6 py-5 sm:px-7">
          <span className="text-xs font-semibold text-faint">{f.label}</span>
          <span className="flex items-baseline gap-1.5">
            <span className={`font-display text-2xl font-bold tabular-nums leading-none ${f.label.startsWith("Over") ? "text-fail-text" : "text-strong"}`}>{f.value}</span>
            {f.small && <span className="text-xs text-muted">{f.small}</span>}
          </span>
          {f.meter && (
            <span className="mt-1 h-1.5 overflow-hidden rounded-full bg-sunken" aria-hidden="true">
              <span className={`block h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} />
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

// Every task, grouped by phase, with its status and the hours of this period and to date against those agreed.
function TaskTable({ c }: { c: ReportContent }) {
  return (
    <div className="-mx-6 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[40rem] text-left text-sm">
        <thead>
          <tr className="border-b border-line text-xs font-semibold text-faint">
            <th className="py-2.5 pl-6 pr-3 sm:pl-0">Task</th>
            <th className="px-3 py-2.5">Status</th>
            <th className="px-3 py-2.5 text-right">This period</th>
            <th className="py-2.5 pl-3 pr-6 text-right sm:pr-0">To date of agreed</th>
          </tr>
        </thead>
        {c.phases.map((p) => (
          <tbody key={p.id} className="border-b border-line-soft last:border-b-0">
            <tr>
              <th colSpan={4} className="pb-1.5 pl-6 pr-6 pt-4 text-left sm:px-0">
                <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
                  <span className="font-bold uppercase tracking-wider text-muted">{p.name}</span>
                  <span className="font-medium text-faint">{p.start ? `${day(p.start)} to ${day(p.end)} · ` : ""}{round(p.used_to_date)} of {h(p.allocated_hours)}</span>
                </span>
              </th>
            </tr>
            {p.tasks.map((t) => {
              const pct = t.allocated_hours ? (t.used_to_date / t.allocated_hours) * 100 : t.used_to_date ? 100 : 0;
              return (
                <tr key={t.number} className="align-top">
                  <td className="py-2.5 pl-6 pr-3 sm:pl-0">
                    <span className="block font-medium text-strong">{t.name}</span>
                    {t.deliverable && <span className="block text-xs text-faint">Deliverable: {t.deliverable}</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5"><Pill tone={TASK_STATUS[t.status].tone}>{TASK_STATUS[t.status].label}</Pill></td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-body">{t.used_in_period ? h(t.used_in_period) : <span className="text-faint">–</span>}</td>
                  <td className="py-2.5 pl-3 pr-6 sm:pr-0">
                    <span className="ml-auto flex w-36 flex-col items-end gap-1">
                      <span className="text-xs tabular-nums text-muted"><span className={`font-semibold ${pct > 100 ? "text-fail-text" : "text-strong"}`}>{round(t.used_to_date)}</span> / {h(t.allocated_hours)}</span>
                      <span className="h-1 w-full overflow-hidden rounded-full bg-sunken" aria-hidden="true">
                        <span className={`block h-full rounded-full ${pct > 100 ? "bg-fail-text" : pct >= 75 ? "bg-wait-text" : "bg-brand"}`} style={{ width: `${Math.min(100, pct)}%` }} />
                      </span>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}
