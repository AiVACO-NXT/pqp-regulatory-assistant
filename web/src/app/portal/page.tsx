import { KeyRound } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { ClientBrand } from "@/components/client-shell";

// Where a client contact lands when their sign-in link does not open the client area, or after signing out.
export const metadata: Metadata = { title: "PQP client area", robots: { index: false, follow: false } };

const STATES: Record<string, { title: string; body: string }> = {
  invalid: { title: "This sign-in link is not valid", body: "Check that you opened the full link PQP sent you, or ask your PQP consultant for a new one." },
  expired: { title: "This sign-in link has expired", body: "Sign-in links from PQP work for 30 days. Ask your PQP consultant for a new one." },
  revoked: { title: "This sign-in link no longer works", body: "PQP has turned this link off. Ask your PQP consultant if you need access again." },
  signed_out: { title: "You have signed out", body: "Open the sign-in link PQP sent you to come back to the client area." },
  unavailable: { title: "The client area is not available", body: "Please try again in a few minutes. If it keeps happening, let your PQP consultant know." },
};

export default function PortalNotice(props: PageProps<"/portal">) {
  return (
    <div className="grid min-h-screen place-items-center bg-canvas px-4 py-10">
      <main className="flex w-full max-w-md flex-col items-center gap-6 text-center">
        <ClientBrand />
        <section className="flex min-h-48 w-full flex-col items-center gap-3 rounded-2xl border border-line bg-card px-6 py-8 shadow-card">
          <span className="grid size-12 place-items-center rounded-xl bg-brand-soft text-brand-text"><KeyRound aria-hidden="true" className="size-6" /></span>
          <Suspense fallback={null}>
            <Notice searchParams={props.searchParams} />
          </Suspense>
        </section>
        <p className="text-xs text-faint">PQP Group · Client area</p>
      </main>
    </div>
  );
}

async function Notice({ searchParams }: { searchParams: PageProps<"/portal">["searchParams"] }) {
  const { state } = await searchParams;
  const notice = STATES[typeof state === "string" ? state : "invalid"] ?? STATES.invalid;
  return (
    <>
      <h1 className="text-xl">{notice.title}</h1>
      <p className="text-sm text-muted">{notice.body}</p>
    </>
  );
}
