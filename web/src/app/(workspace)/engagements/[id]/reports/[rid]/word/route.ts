import { getRaw } from "@/lib/api";
import { getCurrentPersona } from "@/lib/persona";

// A status report as a Word document: exactly as sent, or a draft as it stands.
export async function GET(_request: Request, ctx: RouteContext<"/engagements/[id]/reports/[rid]/word">) {
  const { id, rid } = await ctx.params;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(rid)) return new Response("Not found.", { status: 404 });
  const { current } = await getCurrentPersona();
  const res = await getRaw(`/engagements/${id}/reports/${rid}/word?persona=${encodeURIComponent(current.id)}`);
  if (!res.ok) return new Response("The report could not be built.", { status: res.status === 404 ? 404 : 502 });
  return new Response(res.body, {
    headers: {
      "content-type": res.headers.get("content-type") ?? "application/octet-stream",
      "content-disposition": res.headers.get("content-disposition") ?? "attachment",
    },
  });
}
