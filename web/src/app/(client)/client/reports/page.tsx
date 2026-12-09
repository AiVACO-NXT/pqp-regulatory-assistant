import { Suspense } from "react";

import { SessionNote } from "../session";
import { ClientReportRows } from "@/components/client-reports";
import { Skeleton } from "@/components/ui";
import { getClientReports, settle } from "@/lib/api";
import { getClientIdentity } from "@/lib/client-identity";

export default function ClientReportsPage() {
  return (
    <Suspense fallback={<Skeleton lines={6} />}>
      <Reports />
    </Suspense>
  );
}

// Every status report PQP has sent about the client's engagements: new ones first.
async function Reports() {
  const identity = await getClientIdentity();
  const res = identity ? await settle(getClientReports(identity.who)) : null;
  if (!res?.data) return <SessionNote error={res?.error} />;
  const reports = res.data;
  const fresh = reports.filter((r) => r.new);
  const rest = reports.filter((r) => !r.new);
  return (
    <>
      <header className="flex flex-col gap-1.5">
        <p className="text-xs font-bold uppercase tracking-wider text-brand-text">Your work with PQP</p>
        <h1>Status reports</h1>
        <p className="max-w-2xl text-sm text-muted">Each report covers one engagement over a period: the hours used against those agreed, what was finished, what comes next and anything PQP needs from you.</p>
      </header>
      {reports.length === 0 && (
        <p className="rounded-card border border-dashed border-line-strong bg-card px-6 py-10 text-center text-sm text-faint">PQP has not sent a status report yet. When it does, it appears here.</p>
      )}
      {fresh.length > 0 && (
        <section className="overflow-hidden rounded-card border border-brand/30 bg-card shadow-card">
          <h2 className="border-b border-line-soft bg-brand-soft/60 px-6 py-4 text-base">New for you</h2>
          <ClientReportRows reports={fresh} />
        </section>
      )}
      {rest.length > 0 && (
        <section className="overflow-hidden rounded-card border border-line bg-card shadow-card">
          <h2 className="border-b border-line-soft px-6 py-4 text-base">{fresh.length ? "Earlier reports" : "All reports"}</h2>
          <ClientReportRows reports={rest} />
        </section>
      )}
    </>
  );
}
