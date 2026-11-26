import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { handler, ok, parseBody } from "@/lib/api";
import { requirePermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { badRequest, notFound } from "@/lib/errors";
import { privatePath } from "@/lib/storage";
import { attachManualFootage, reviewFootageRequest } from "@/server/footage";
import { enqueueJob } from "@/jobs/queue";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

/** POST JSON {action: approve|reject|retry, reason?}  — review workflow. */
export const POST = handler(async (req, { params }: Ctx) => {
  const user = await requirePermission("cctv.requests");
  const { id } = await params;
  const ct = req.headers.get("content-type") ?? "";
  if (ct.startsWith("multipart/form-data")) {
    // Admin-assisted delivery: staff upload a clip exported manually from the NVR.
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw badRequest("No file uploaded");
    if (!["video/mp4", "video/webm", "video/quicktime"].includes(file.type)) throw badRequest("Upload an MP4, WebM or MOV file");
    if (file.size > 2 * 1024 * 1024 * 1024) throw badRequest("File too large (max 2 GB)");
    const fr = await db.footageRequest.findUnique({ where: { id } });
    if (!fr) throw notFound("Footage request");
    const key = `footage/${id}/manual-${Date.now()}${file.type === "video/webm" ? ".webm" : ".mp4"}`;
    const dest = privatePath(key);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, Buffer.from(await file.arrayBuffer()));
    await attachManualFootage(id, user.id, key, file.size, file.type);
    return ok({ ready: true });
  }
  const b = await parseBody(req, z.object({ action: z.enum(["approve", "reject", "retry"]), reason: z.string().max(300).optional() }));
  if (b.action === "retry") {
    const fr = await db.footageRequest.update({ where: { id }, data: { status: "APPROVED", mode: "AUTOMATIC" } });
    await enqueueJob("footage.process", { requestId: fr.id }, { uniqueKey: `footage:${id}:${Date.now()}`, maxAttempts: 3 });
    await audit(user.id, "footage.retry", "FootageRequest", id);
    return ok({ status: "APPROVED" });
  }
  const r = await reviewFootageRequest(id, user.id, b.action === "approve" ? "APPROVE" : "REJECT", b.reason);
  return ok({ status: r.status });
});
