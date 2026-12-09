import { NextResponse } from "next/server";

import { getClientLink } from "@/lib/api";
import { CLIENT_SESSION } from "@/lib/client-identity";

// A client contact's sign-in link. While it is open, the browser keeps it as the client area's session (httpOnly, until
// the link expires) and the contact lands in the client area; otherwise they see why it no longer works. The API
// checks the link again on every request, so revoking it or deactivating the contact ends the session at once.
export async function GET(request: Request, ctx: RouteContext<"/portal/[token]">) {
  const { token } = await ctx.params;
  const link = await getClientLink(token).catch(() => null);
  if (!link || link.state !== "open" || !link.expires_at) {
    return NextResponse.redirect(new URL(`/portal?state=${link?.state ?? "unavailable"}`, request.url));
  }
  const res = NextResponse.redirect(new URL("/client", request.url));
  res.cookies.set(CLIENT_SESSION, token, {
    httpOnly: true, sameSite: "lax", path: "/", secure: new URL(request.url).protocol === "https:",
    expires: new Date(link.expires_at),
  });
  return res;
}
