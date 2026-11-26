import { handler, ok } from "@/lib/api";
import { requireStaff } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { badRequest } from "@/lib/errors";
import { savePublicUpload } from "@/lib/storage";
import { audit } from "@/lib/audit";

/** Staff media upload (images/videos for gallery, facilities, games). Validated by type, magic bytes and size. */
export const POST = handler(async (req) => {
  const user = await requireStaff();
  await rateLimit(`upload:${user.id}`, 60, 3600);
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("No file uploaded");
  const r = await savePublicUpload(file);
  await audit(user.id, "upload", "File", null, { url: r.url, size: file.size });
  return ok(r, 201);
});
