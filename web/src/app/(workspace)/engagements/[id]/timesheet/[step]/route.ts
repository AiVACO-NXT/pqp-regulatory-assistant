import { postJson } from "@/lib/api";
import { getCurrentPersona } from "@/lib/persona";

// A timesheet file, checked (nothing recorded) or imported (every row or none). The API reads the file,
// matches each row to a task and a person, and records the import in the audit trail.
export async function POST(request: Request, ctx: RouteContext<"/engagements/[id]/timesheet/[step]">) {
  const { id, step } = await ctx.params;
  if (!/^\d+$/.test(id) || (step !== "check" && step !== "import")) return Response.json({ error: "Not found." }, { status: 404 });
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Attach the timesheet." }, { status: 400 });
  if (file.size > 8 * 1024 * 1024) return Response.json({ error: "The timesheet must be 8 MB or smaller." }, { status: 413 });
  const { current } = await getCurrentPersona();
  const res = await postJson(`/engagements/${id}/timesheet/${step}`, {
    persona: current.id, filename: file.name.slice(0, 200),
    content_base64: Buffer.from(await file.arrayBuffer()).toString("base64"),
  });
  if (!res.ok) {
    const detail = res.detail as { message?: string } | string | null;
    const error = typeof detail === "string" ? detail : detail?.message ?? "The timesheet could not be read.";
    return Response.json({ error }, { status: res.status });
  }
  return Response.json(res.data);
}
