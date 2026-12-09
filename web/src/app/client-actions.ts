"use server";

// What a client contact does in the client area. The contact is always the one signed in (their link's session, or
// in the demo the switcher); the API checks it on every request and records acknowledgements in the audit trail.

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { postJson } from "@/lib/api";
import { CLIENT_SESSION, getClientIdentity, identityBody } from "@/lib/client-identity";

function message(detail: unknown, fallback: string): string {
  const d = detail as { message?: string } | string | null;
  return typeof d === "string" ? d : d?.message ?? fallback;
}

// Confirm a status report has been received and read, with a comment for PQP if wished.
export async function acknowledgeReport(reportId: number, comment: string): Promise<{ ok: true; error?: undefined } | { error: string }> {
  const identity = await getClientIdentity();
  if (!identity) return { error: "Sign in to the client area first." };
  const res = await postJson(`/client/reports/${reportId}/acknowledge`, { ...identityBody(identity), comment: comment.trim() || null });
  if (!res.ok) return { error: message(res.detail, `The acknowledgement was not saved (${res.status}).`) };
  refresh();
  return { ok: true };
}

// Sign out of the client area: the session cookie goes; the link itself keeps working until it expires or PQP revokes it.
export async function signOut() {
  (await cookies()).delete(CLIENT_SESSION);
  redirect("/portal?state=signed_out");
}
