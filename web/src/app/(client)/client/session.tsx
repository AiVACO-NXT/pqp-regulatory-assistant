import { KeyRound } from "lucide-react";

import { ErrorNote } from "@/components/ui";

// What a client-area page shows when no one is signed in, or their sign-in link stopped working.
export function SessionNote({ error }: { error?: string | null }) {
  if (error && !error.includes("401")) return <ErrorNote>This page could not be loaded: {error}</ErrorNote>;
  return (
    <section className="mx-auto mt-10 flex w-full max-w-md flex-col items-center gap-3 rounded-2xl border border-line bg-card px-6 py-8 text-center shadow-card">
      <span className="grid size-12 place-items-center rounded-xl bg-brand-soft text-brand-text"><KeyRound aria-hidden="true" className="size-6" /></span>
      <h1 className="text-xl">Your session has ended</h1>
      <p className="text-sm text-muted">Open the sign-in link PQP sent you. If it has expired, ask your PQP consultant for a new one.</p>
    </section>
  );
}
