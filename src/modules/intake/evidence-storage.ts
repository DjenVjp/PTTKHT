import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, open, readdir, realpath, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { readProjectDatabaseUrl } from "../../shared/db/database-url";
import { getProjectProfile, getProjectTarget } from "../../shared/project-profile";
import { evidenceMimes, maxImageBytes, maxImagePixels } from "./contract";
import { IntakeError } from "./errors";

const formats = { png: "image/png", jpeg: "image/jpeg" } as const;
const storagePattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(?:png|jpg)$/;
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const jpegSignature = Buffer.from([0xff, 0xd8, 0xff]);

function unavailable() {
  return new IntakeError("NOT_FOUND", "Tệp chứng cứ không khả dụng.");
}

export function sha256(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function validateEvidence(file: File) {
  if (!Object.hasOwn(evidenceMimes, file.type) || !file.size || file.size > maxImageBytes) {
    throw new IntakeError("INVALID_INPUT", "Chỉ chấp nhận ảnh PNG hoặc JPEG tối đa 5 MiB.");
  }
  let bytes: Buffer;
  const mime = file.type as keyof typeof evidenceMimes;
  try {
    const input = Buffer.from(await file.arrayBuffer());
    const signature = mime === "image/png" ? pngSignature : jpegSignature;
    if (!input.subarray(0, signature.length).equals(signature)) throw new Error("Unexpected image signature");
    const image = sharp(input, { failOn: "warning", limitInputPixels: maxImagePixels });
    const { format, pages, width, height } = await image.metadata();
    if (!width || !height || (pages ?? 1) > 1 || (format !== "png" && format !== "jpeg") || formats[format] !== mime) {
      throw new Error("Unexpected image format");
    }
    const safe = image.autoOrient().toColourspace("srgb");
    bytes = await (format === "png" ? safe.png() : safe.jpeg({ quality: 90 })).toBuffer();
  } catch {
    throw new IntakeError("INVALID_INPUT", "Nội dung ảnh không đọc được hoặc không đúng MIME đã khai báo.");
  }
  if (bytes.length > maxImageBytes) {
    throw new IntakeError("INVALID_INPUT", "Ảnh sau khi kiểm tra vượt giới hạn 5 MiB.");
  }
  return { bytes, mime, sizeBytes: bytes.length, sha256: sha256(bytes) };
}

async function privateRoot(create: boolean) {
  const profile = getProjectProfile();
  if (profile === "8d2-demo" || profile === "final-demo" || profile === "v2") readProjectDatabaseUrl();
  const runtime = resolve(".local");
  const root = join(runtime, getProjectTarget(profile).uploads);
  if (await realpath(runtime) !== runtime) throw unavailable();
  if (create) await mkdir(root, { recursive: true });
  if (await realpath(root) !== root) throw unavailable();
  return root;
}

async function safePath(storageKey: string, create: boolean) {
  if (!storagePattern.test(storageKey)) throw unavailable();
  return join(await privateRoot(create), storageKey);
}

export async function oldEvidenceKeys(cutoff: Date) {
  const root = await privateRoot(false);
  const entries = await readdir(root, { withFileTypes: true });
  const keys = [];
  for (const entry of entries) {
    if (!entry.isFile() || !storagePattern.test(entry.name)) continue;
    const current = await lstat(join(root, entry.name));
    if (current.isFile() && current.mtime < cutoff) keys.push(entry.name);
  }
  return keys;
}

export async function writeEvidence(image: Awaited<ReturnType<typeof validateEvidence>>) {
  const key = randomUUID() + "." + evidenceMimes[image.mime];
  const path = await safePath(key, true);
  const handle = await open(path, "wx", 0o600);
  try {
    try {
      await handle.writeFile(image.bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch (error) {
    await unlink(path);
    throw error;
  }
  return key;
}

export async function removeEvidence(key: string) {
  await unlink(await safePath(key, false));
}

export async function readEvidence(row: { storageKey: string; sizeBytes: number; sha256: string }) {
  try {
    if (row.sizeBytes < 1 || row.sizeBytes > maxImageBytes) throw unavailable();
    const path = await safePath(row.storageKey, false);
    const entry = await lstat(path);
    if (!entry.isFile() || entry.size !== row.sizeBytes || await realpath(path) !== path) throw unavailable();
    const handle = await open(path, "r");
    try {
      const selected = await handle.stat();
      if (!selected.isFile() || selected.ino !== entry.ino || selected.dev !== entry.dev) throw unavailable();
      const buffer = Buffer.alloc(row.sizeBytes + 1);
      let offset = 0;
      while (offset < buffer.length) {
        const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      const bytes = buffer.subarray(0, offset);
      if (offset !== row.sizeBytes || sha256(bytes) !== row.sha256) throw unavailable();
      return bytes;
    } finally {
      await handle.close();
    }
  } catch {
    throw unavailable();
  }
}
