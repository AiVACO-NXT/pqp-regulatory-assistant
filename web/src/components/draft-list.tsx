import Link from "next/link";

import { LinkArrow } from "@/components/icons";
import { LinkPending } from "@/components/pending";
import { formatTime, Mono, Pill } from "@/components/ui";
import type { DraftSummary } from "@/lib/api";
import { DRAFT_STATUS } from "@/lib/drafts";

export function DraftList({ drafts }: { drafts: DraftSummary[] }) {
  return (
    <ul className="flex flex-col divide-y divide-line-soft">
      {drafts.map((d) => (
        <li key={d.seq}>
          <Link href={`/drafts/${d.seq}`} className="relative flex flex-wrap items-center justify-between gap-2 py-3 hover:bg-page">
            <LinkPending />
            <span className="flex flex-col">
              <span className="font-medium text-strong"><Mono>{d.number}</Mono> · {d.client_name} · v{d.version}</span>
              <span className="text-xs text-faint">by {d.author_name} · {formatTime(d.recorded_at)} · audit #{d.seq}</span>
            </span>
            <span className="flex flex-wrap items-center gap-3">
              <Pill tone={DRAFT_STATUS[d.status].tone}>{DRAFT_STATUS[d.status].label}</Pill>
              {d.update && <Pill tone="wait">Update needed: pack version {d.update.to_version} approved</Pill>}
              {d.can_review && <span className="text-sm font-semibold text-brand-text">Open review <LinkArrow /></span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
