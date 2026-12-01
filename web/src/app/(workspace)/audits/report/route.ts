import { postRaw } from "@/lib/api";
import { getCurrentPersona } from "@/lib/persona";

// A filled checklist in; the draft report, observation letter and CAPA response form out (one zip).
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Attach the filled checklist." }, { status: 400 });
  if (file.size > 8 * 1024 * 1024) return Response.json({ error: "The checklist must be 8 MB or smaller." }, { status: 413 });
  const { current } = await getCurrentPersona();
  const res = await postRaw("/audits/report", {
    persona: current.id, content_base64: Buffer.from(await file.arrayBuffer()).toString("base64"),
  });
  if (!res.ok) {
    const detail = (await res.json().catch(() => null))?.detail;
    return Response.json({ error: detail?.message ?? "The checklist could not be read.", issues: detail?.issues ?? [] }, { status: res.status });
  }
  return new Response(res.body, {
    headers: {
      "content-type": "application/zip",
      "content-disposition": res.headers.get("content-disposition") ?? "attachment",
      "x-observations": res.headers.get("x-observations") ?? "",
    },
  });
}
