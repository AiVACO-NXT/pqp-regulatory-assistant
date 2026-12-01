import { postRaw } from "@/lib/api";
import { getCurrentPersona } from "@/lib/persona";

// The audit checklist workbook for the chosen kind of site, markets and areas.
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return Response.json({ error: "Choose the kind of site and the markets." }, { status: 400 });
  const { current } = await getCurrentPersona();
  const res = await postRaw("/audits/checklist", { ...body, persona: current.id });
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    return Response.json({ error: detail?.detail?.message ?? "The checklist could not be made." }, { status: res.status });
  }
  return new Response(res.body, {
    headers: {
      "content-type": res.headers.get("content-type") ?? "application/octet-stream",
      "content-disposition": res.headers.get("content-disposition") ?? "attachment",
    },
  });
}
