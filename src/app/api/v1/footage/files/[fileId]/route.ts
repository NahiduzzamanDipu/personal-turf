import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { db } from "@/lib/db";
import { fail } from "@/lib/api";
import { privatePath, privateStat } from "@/lib/storage";
import { verifyFootageToken } from "@/server/footage";

export const dynamic = "force-dynamic";

/** Streams a footage file. Requires a valid, unexpired signed token bound to this file id. */
export async function GET(req: Request, { params }: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await params;
  const token = new URL(req.url).searchParams.get("t") ?? "";
  const data = verifyFootageToken(fileId, token);
  if (!data) return fail("LINK_EXPIRED", "This download link is invalid or has expired", 403);
  const file = await db.footageFile.findUnique({ where: { id: fileId } });
  if (!file || file.expiresAt < new Date()) return fail("NOT_FOUND", "Footage not found or expired", 404);
  let size: number;
  try {
    size = (await privateStat(file.storageKey)).size;
  } catch {
    return fail("NOT_FOUND", "Footage file is missing", 404);
  }
  await db.footageAccessLog.create({ data: { requestId: file.requestId, fileId, actor: data.a, action: "DOWNLOAD", ip: req.headers.get("x-forwarded-for")?.split(",")[0] ?? null } });
  const stream = Readable.toWeb(createReadStream(privatePath(file.storageKey))) as ReadableStream;
  return new Response(stream, {
    headers: {
      "Content-Type": file.mimeType,
      "Content-Length": String(size),
      "Content-Disposition": `attachment; filename="match-${file.requestId.slice(-6)}.mp4"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
