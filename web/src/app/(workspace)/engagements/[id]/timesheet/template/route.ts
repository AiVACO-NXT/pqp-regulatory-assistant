import { getRaw } from "@/lib/api";
import { getCurrentPersona } from "@/lib/persona";

// A timesheet workbook to fill in for this engagement: one row per task, and PQP's people for reference.
export async function GET(_request: Request, ctx: RouteContext<"/engagements/[id]/timesheet/template">) {
  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) return new Response("Not found.", { status: 404 });
  const { current } = await getCurrentPersona();
  const res = await getRaw(`/engagements/${id}/timesheet/template?persona=${encodeURIComponent(current.id)}`);
  if (!res.ok) return new Response("The timesheet template could not be built.", { status: res.status === 404 ? 404 : 502 });
  return new Response(res.body, {
    headers: {
      "content-type": res.headers.get("content-type") ?? "application/octet-stream",
      "content-disposition": res.headers.get("content-disposition") ?? "attachment",
    },
  });
}
