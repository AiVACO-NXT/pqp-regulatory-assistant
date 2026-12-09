import { getRaw } from "@/lib/api";
import { getClientIdentity } from "@/lib/client-identity";

// A status report as a Word document, exactly as PQP sent it.
export async function GET(_request: Request, ctx: RouteContext<"/client/reports/[id]/word">) {
  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) return new Response("Not found.", { status: 404 });
  const identity = await getClientIdentity();
  if (!identity) return new Response("Sign in to the client area first.", { status: 401 });
  const res = await getRaw(`/client/reports/${id}/word?${identity.who}`);
  if (!res.ok) return new Response("The report could not be built.", { status: res.status === 404 ? 404 : res.status === 401 ? 401 : 502 });
  return new Response(res.body, {
    headers: {
      "content-type": res.headers.get("content-type") ?? "application/octet-stream",
      "content-disposition": res.headers.get("content-disposition") ?? "attachment",
    },
  });
}
