import Link from "next/link";
import { Suspense } from "react";

import { DisclosureSummary, LinkArrow } from "@/components/icons";
import { DraftPreview } from "@/components/draft-preview";
import { PackChanges } from "@/components/pack-changes";
import { SopPreview } from "@/components/sop-preview";
import { ReviewAuditDetails, ReviewBackLink, ReviewWorkspace } from "@/components/review-workspace";
import { SignForm } from "@/components/sign-form";
import { Card, citationHref, ErrorNote, formatTime, Mono, PageHeader, Pill, Skeleton } from "@/components/ui";
import { getDraft, settle, type DraftDetail } from "@/lib/api";
import { DRAFT_STATUS, SOURCE_LABEL } from "@/lib/drafts";
import { SOURCE_TEXT, type SopBlock } from "@/lib/sop";
import { getCurrentPersona } from "@/lib/persona";

export default function DraftPage(props: PageProps<"/drafts/[seq]">) {
  return (
    <>
      <Suspense fallback={<Skeleton lines={6} />}>
        <Draft params={props.params} />
      </Suspense>
    </>
  );
}

async function Draft({ params }: { params: PageProps<"/drafts/[seq]">["params"] }) {
  const raw = (await params).seq;
  const seq = Number(raw);
  const persona = await settle(getCurrentPersona());
  if (!persona.data) return <ErrorNote>API unreachable: {persona.error}</ErrorNote>;
  const me = persona.data.current;
  const res = Number.isInteger(seq) ? await settle(getDraft(me.id, seq)) : null;
  if (!res?.data) {
    return <ErrorNote>Draft #{raw} is not visible to {me.name}. A draft is visible to the people on its client&apos;s engagement.</ErrorNote>;
  }
  const d = res.data;
  const status = DRAFT_STATUS[d.status];
  const keyFields = d.fields.filter((f) => f.value !== null && (
    f.source === "override" || f.source === "library" || f.register_value != null
    || ["client_name", "client_signatory_name", "site_name", "site_address", "audit_start", "audit_end",
      "total_fee", "invoice_execution", "invoice_closure"].includes(f.name)
  ));
  const stamp = d.status === "approved" ? "APPROVED" : d.status === "rejected" ? "DRAFT · REJECTED" : "DRAFT · PENDING REVIEW";
  const viewingAsReviewer = me.can_sign && d.author !== me.id;

  const sop = d.kind === "sop";
  const evidence = sop ? <SopEvidence d={d} /> : (
    <>
      <Card title="Key values for review">
        <FieldEvidence fields={keyFields} />
      </Card>
      <details className="rounded-card border border-line bg-white p-4">
        <DisclosureSummary className="font-semibold text-strong">All fields and sources ({d.fields.length})</DisclosureSummary>
        <div className="mt-3"><FieldEvidence fields={d.fields} /></div>
      </details>
    </>
  );
  const audit = (
    <>
      <p>Draft audit #{d.seq} · Template v{d.template.version}</p>
      {d.revises && (
        <Link href={`/drafts/${d.revises}`} className="font-semibold text-brand-text hover:underline">
          View version {d.version - 1} and its review
        </Link>
      )}
      <p className="break-all">{d.filename} · SHA-256 <Mono>{d.file_sha256}</Mono></p>
      {d.review && <p>{d.review.signature} · Review audit #{d.review.receipt.audit_seq}</p>}
      {d.review?.approved_file_sha256 && (
        <p className="break-all">{d.review.approved_filename} · SHA-256 <Mono>{d.review.approved_file_sha256}</Mono></p>
      )}
    </>
  );
  const preview = (
    <section id="draft-preview" className="min-w-0 scroll-mt-6">
      <h2 className="mb-2 text-lg font-semibold text-strong">Document preview</h2>
      {d.preview && sop ? (
        <SopPreview blocks={d.preview as unknown as SopBlock[]}
          stamp={d.status === "approved" ? "APPROVED FOR ISSUE TO CLIENT · STILL A DRAFT SOP" : `${stamp} · NOT COMPLIANCE-READY`} />
      ) : d.preview ? (
        <DraftPreview blocks={d.preview} stamp={stamp} />
      ) : (
        <ErrorNote>The original template version is unavailable for preview. Download the recorded Word file to see the exact draft.</ErrorNote>
      )}
      <p className="mt-2 text-xs text-muted">{d.template.notice}</p>
    </section>
  );

  return (
    <>
      {viewingAsReviewer
        ? <ReviewBackLink href="/reviews?tab=drafts" />
        : <Link href="/drafts" className="w-fit text-sm font-medium text-brand-text hover:underline"><LinkArrow direction="left" /> Documents</Link>}
      <PageHeader eyebrow={d.template.title} title={`${d.number} · ${d.client_name}`}>
        Version {d.version} · Prepared by {d.author_name} on {formatTime(d.recorded_at)}.
      </PageHeader>
      {d.update && (
        <Card title="Knowledge pack updated: this document needs an update">
          <div className="flex flex-col gap-3 text-sm">
            <p className="text-body">
              {d.update.from_version
                ? `It was built from version ${d.update.from_version} of the knowledge pack. Version ${d.update.to_version} is now SME-approved for the client's regions (${d.update.regions.join(", ")}), with ${d.update.count} change${d.update.count === 1 ? "" : "s"} that apply to them. Revise or generate it again to take them up.`
                : d.update.note}
            </p>
            {d.update.changes && <PackChanges changes={d.update.changes} />}
            <Link href={`/library/${d.update.pack}`} className="w-fit font-semibold text-brand-text hover:underline">Open the knowledge pack <LinkArrow /></Link>
          </div>
        </Card>
      )}
      <Card title={d.can_review ? "Why it needs review" : "Next step"} aside={<Pill tone={status.tone}>{status.label}</Pill>}>
        <div className="flex flex-col gap-3 text-sm">
          {d.status === "approved" ? (
            <p className="text-body">{sop
              ? "Approved for issue to the client as a draft SOP. The client approves the SOP in its own document system."
              : "The approved Word file is ready to issue for client signature."}</p>
          ) : d.status === "rejected" ? (
            <p className="text-body">Reviewer’s reason: {d.review?.reason ?? "No comment recorded."}</p>
          ) : d.can_review ? (
            <p className="text-body">
              {d.template.unchanged
                ? "This draft needs internal QP approval before it can be issued for client signature."
                : "The master template changed. Reject this draft so the author can generate a version from the current template."}
            </p>
          ) : (
            <p className="text-body">An authorized QP reviewer must sign before the Word file can be issued.</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {d.can_revise && (
              <Link href={sop ? `/drafts/sop/new?revise=${d.seq}` : `/drafts/new?revise=${d.seq}`} className="rounded-lg action-primary px-3 py-2 font-semibold motion-safe:active:scale-[0.98]">
                Revise draft
              </Link>
            )}
            {d.revised_by && (
              <Link href={`/drafts/${d.revised_by}`} className="rounded-lg action-primary px-3 py-2 font-semibold motion-safe:active:scale-[0.98]">
                Open version {d.version + 1}
              </Link>
            )}
            {d.review?.approved_filename && (
              <a href={`/drafts/${d.seq}/file?kind=approved`} className="rounded-lg bg-ok-text px-3 py-2 font-semibold text-white hover:opacity-90">
                Download approved Word file
              </a>
            )}
            <a href={`/drafts/${d.seq}/file?kind=draft`} className="rounded-lg px-3 py-2 font-semibold text-brand-text ring-1 ring-inset ring-brand/40 hover:bg-brand-soft">
              Download recorded draft
            </a>
            <a href="#draft-preview" className="px-2 py-2 font-semibold text-brand-text hover:underline xl:hidden">
              Jump to preview <LinkArrow direction="down" />
            </a>
          </div>
        </div>
      </Card>

      {d.can_review ? (
        <ReviewWorkspace draft={preview} evidence={evidence} audit={audit}
          decision={
            <>
              {!d.template.unchanged && (
                <ErrorNote>The current template is required for approval. You can still reject this draft.</ErrorNote>
              )}
              <SignForm draftSeq={d.seq} signerName={me.name} approvalBlocked={!d.template.unchanged} />
            </>
          }
        />
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
          <div className="flex min-w-0 flex-col gap-5">
            {evidence}
            <ReviewAuditDetails>{audit}</ReviewAuditDetails>
          </div>
          <div className="min-w-0 xl:sticky xl:top-6 xl:max-h-[calc(100vh-3rem)] xl:overflow-y-auto">{preview}</div>
        </div>
      )}
    </>
  );
}

function FieldEvidence({ fields }: { fields: DraftDetail["fields"] }) {
  return (
    <dl className="divide-y divide-line-soft text-sm">
      {fields.map((f) => (
        <div key={f.name} className="grid gap-1 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <dt className="text-muted">{f.label}</dt>
          <dd className="min-w-0 break-words text-strong">
            {f.display || <span className="text-faint">Left out</span>}
            {f.value !== null && <span className="block text-xs text-muted">{SOURCE_LABEL[f.source]}</span>}
            {f.register_value != null && <span className="block text-xs text-muted">Register value: {f.register_value}</span>}
            {f.calculated_value != null && <span className="block text-xs text-muted">Calculated value: {String(f.calculated_value)}</span>}
            {f.rule && <span className="block text-xs text-muted">{f.rule}</span>}
            {f.citation && (
              <Link href={citationHref(f.citation)} className="block text-xs font-medium text-brand-text hover:underline">
                Source: {f.citation.doc} v{f.citation.version} <LinkArrow />
              </Link>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

// An SOP draft's evidence: the client's decisions and who gave them, what still needs confirming,
// and which requirements the draft meets.
function SopEvidence({ d }: { d: DraftDetail }) {
  const decisions = d.fields.filter((f) => f.by === "consultant" || (f.source as string) === "answer");
  const applying = (d.coverage ?? []).filter((c) => c.applies);
  return (
    <>
      <Card title="Answers given for this draft">
        <dl className="divide-y divide-line-soft text-sm">
          {decisions.map((f) => (
            <div key={f.name} className="grid gap-1 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
              <dt className="text-muted">{f.label}</dt>
              <dd className="min-w-0 break-words text-strong">
                {f.display || <span className="text-faint">Left out</span>}
                <span className="block text-xs text-muted">
                  {f.source ? SOURCE_TEXT[f.source as keyof typeof SOURCE_TEXT] ?? f.source : ""}
                  {f.by ? ` · given by ${f.by === "client" ? "the client" : "a PQP consultant"}` : ""}{f.note ? ` · ${f.note}` : ""}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      </Card>
      {(d.warnings ?? []).length > 0 && (
        <Card title={`To confirm before issue (${d.warnings!.length})`}>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {d.warnings!.map((w, i) => <li key={i}><span className="font-medium text-strong">{w.label}</span>: {w.message}</li>)}
          </ul>
        </Card>
      )}
      <details className="rounded-card border border-line bg-white p-4">
        <DisclosureSummary className="font-semibold text-strong">
          Requirement coverage ({applying.filter((c) => c.met_by.length).length} of {applying.length} met)
        </DisclosureSummary>
        <ul className="mt-3 space-y-1.5 text-sm">
          {applying.map((c) => (
            <li key={c.id}>
              <span className="font-semibold text-strong">{c.source_title.split(":")[0]} {c.locator}</span>
              <span className="text-muted"> · met by {c.met_by.join(", ") || "nothing"}</span>
            </li>
          ))}
        </ul>
      </details>
      <details className="rounded-card border border-line bg-white p-4">
        <DisclosureSummary className="font-semibold text-strong">All values and sources ({d.fields.length})</DisclosureSummary>
        <dl className="mt-3 divide-y divide-line-soft text-sm">
          {d.fields.map((f) => (
            <div key={f.name} className="grid gap-1 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
              <dt className="text-muted">{f.label}</dt>
              <dd className="min-w-0 break-words text-strong">{f.display}</dd>
            </div>
          ))}
        </dl>
      </details>
    </>
  );
}
