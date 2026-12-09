import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";

import { PERSONA_COOKIE } from "@/lib/persona";

// Who is in the client area. A contact who opened their sign-in link carries it as an httpOnly session cookie, and
// the API checks it on every request (so revoking the link or deactivating the contact ends the session at once).
// In the demo, a client contact can also be chosen in the person switcher, as PQP's own people are.
export const CLIENT_SESSION = "client_session";
export const CLIENT_PERSONA_PREFIX = "client:";

export type ClientIdentity = { who: string; via: "link" | "switcher"; persona?: string };

export const getClientIdentity = cache(async (): Promise<ClientIdentity | null> => {
  const jar = await cookies();
  const token = jar.get(CLIENT_SESSION)?.value;
  if (token) return { who: `token=${encodeURIComponent(token)}`, via: "link" };
  const persona = jar.get(PERSONA_COOKIE)?.value;
  if (persona?.startsWith(CLIENT_PERSONA_PREFIX)) return { who: `persona=${encodeURIComponent(persona)}`, via: "switcher", persona };
  return null;
});

// The same identity as the fields of a request body.
export function identityBody(identity: ClientIdentity): { persona?: string; token?: string } {
  const value = decodeURIComponent(identity.who.split("=")[1] ?? "");
  return identity.via === "link" ? { token: value } : { persona: value };
}
