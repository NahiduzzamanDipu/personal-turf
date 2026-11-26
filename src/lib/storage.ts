import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { AppError } from "./errors";

/**
 * Storage abstraction. Two buckets:
 *  - public: served by Next from /public/uploads (gallery, covers)
 *  - private: ./storage (footage) — only streamed through authorized routes
 * Swap these functions for S3/R2 in production; callers only use keys.
 */
const PRIVATE_ROOT = path.resolve(process.env.PRIVATE_STORAGE_DIR ?? "storage");
const PUBLIC_ROOT = path.resolve("public", "uploads");

export function privatePath(key: string) {
  const p = path.resolve(PRIVATE_ROOT, key);
  if (!p.startsWith(PRIVATE_ROOT + path.sep)) throw new AppError("BAD_KEY", "Invalid storage key", 400);
  return p;
}

export async function removePrivate(key: string) {
  await rm(privatePath(key), { force: true });
}

export async function privateStat(key: string) {
  return stat(privatePath(key));
}

const IMAGE_TYPES: Record<string, string> = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/avif": ".avif" };
const VIDEO_TYPES: Record<string, string> = { "video/mp4": ".mp4", "video/webm": ".webm" };
const MAX_IMAGE = 8 * 1024 * 1024;
const MAX_VIDEO = 80 * 1024 * 1024;

/** Validates type (by magic bytes, not just the header) and size, then stores under /public/uploads. */
export async function savePublicUpload(file: File): Promise<{ url: string; mediaType: "IMAGE" | "VIDEO" }> {
  const isImage = file.type in IMAGE_TYPES;
  const isVideo = file.type in VIDEO_TYPES;
  if (!isImage && !isVideo) throw new AppError("BAD_FILE", "Only JPG, PNG, WebP, AVIF, MP4 or WebM files are allowed", 422);
  if (file.size > (isImage ? MAX_IMAGE : MAX_VIDEO)) throw new AppError("FILE_TOO_LARGE", `File is too large (max ${isImage ? 8 : 80} MB)`, 422);
  const buf = Buffer.from(await file.arrayBuffer());
  if (!sniff(buf, file.type)) throw new AppError("BAD_FILE", "File content does not match its type", 422);
  const ext = IMAGE_TYPES[file.type] ?? VIDEO_TYPES[file.type];
  const ym = new Date().toISOString().slice(0, 7);
  const dir = path.join(PUBLIC_ROOT, ym);
  await mkdir(dir, { recursive: true });
  const name = `${randomUUID()}${ext}`;
  await writeFile(path.join(dir, name), buf);
  return { url: `/uploads/${ym}/${name}`, mediaType: isImage ? "IMAGE" : "VIDEO" };
}

function sniff(b: Buffer, type: string) {
  const hex = b.subarray(0, 12).toString("hex");
  switch (type) {
    case "image/jpeg":
      return hex.startsWith("ffd8ff");
    case "image/png":
      return hex.startsWith("89504e47");
    case "image/webp":
      return b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP";
    case "image/avif":
    case "video/mp4":
      return b.subarray(4, 8).toString() === "ftyp";
    case "video/webm":
      return hex.startsWith("1a45dfa3");
    default:
      return false;
  }
}
