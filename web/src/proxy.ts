import { NextResponse, type NextRequest } from "next/server";

import { ACCESS_COOKIE, accessToken } from "@/lib/access";

const CLIENT_SESSION = "client_session";   // as lib/client-identity, which is server-only
const CLIENT_PERSONA = "client:";

// Who reaches which pages.
// - A client contact signed in from their link (the client_session cookie) sees only the client area, /client; the
//   API checks the link on every request there. A client contact chosen in the demo's switcher is kept there too.
// - PQP's own people never see the client area as a contact would; they preview it from the client's workspace.
// - Hosted demo: every other page needs the shared access code. Without DEMO_ACCESS_CODE (local development) it is
//   open. A client's invitation page (/respond/<token>) and a sign-in link (/portal/<token>) are the exceptions:
//   the token in the link is its access.
export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const inClientArea = path === "/client" || path.startsWith("/client/");
  const signedInByLink = Boolean(request.cookies.get(CLIENT_SESSION)?.value);
  const goTo = (to: string) => NextResponse.redirect(new URL(to, request.url));

  if (signedInByLink) return inClientArea ? NextResponse.next() : goTo("/client");

  const code = process.env.DEMO_ACCESS_CODE;
  if (code && request.cookies.get(ACCESS_COOKIE)?.value !== (await accessToken(code))) {
    const url = new URL("/access", request.url);
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }
  const clientPersona = request.cookies.get("persona")?.value?.startsWith(CLIENT_PERSONA) ?? false;
  if (clientPersona && !inClientArea) return goTo("/client");
  if (!clientPersona && inClientArea) return goTo("/engagements");
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!access|respond/|portal|_next/static|_next/image|favicon.ico|icon|.*\\.(?:png|svg|ico|woff2?)$).*)"],
};
