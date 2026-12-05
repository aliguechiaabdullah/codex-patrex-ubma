import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

export function getStorageRoot(): string {
  return path.resolve(process.cwd(), process.env.STORAGE_DIR || "./storage");
}

export function resolveStoragePath(relativePath: string): string {
  const root = getStorageRoot();
  const normalized = path.normalize(relativePath).replace(/^([/\\])+/, "");
  const resolved = path.resolve(root, normalized);
  if (!resolved.startsWith(root + path.sep) && resolved !== root) {
    throw new Error("Invalid storage path");
  }
  return resolved;
}

const ALLOWED_EXT_BY_SUBFOLDER: Record<"maintenance" | "plans", Set<string>> = {
  maintenance: new Set([".jpg", ".jpeg", ".png", ".webp"]),
  plans: new Set([".pdf", ".dwg"]),
};

export async function saveUploadedFile(
  subfolder: "maintenance" | "plans",
  originalName: string,
  buffer: Buffer
): Promise<{ storagePath: string; fileName: string; fileSize: number }> {
  const ext = path.extname(originalName).toLowerCase().replace(/[^a-z0-9.]/g, "");
  if (!ALLOWED_EXT_BY_SUBFOLDER[subfolder].has(ext)) {
    throw new Error(`Unsupported file extension ${ext} for ${subfolder}`);
  }
  const safeBase = path
    .basename(originalName, path.extname(originalName))
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 48);
  const uniqueName = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}-${safeBase || "file"}${ext}`;
  const relativePath = path.posix.join(subfolder, uniqueName);
  const absPath = resolveStoragePath(relativePath);
  await fs.mkdir(path.dirname(absPath), { recursive: true });
  await fs.writeFile(absPath, buffer);
  return {
    storagePath: relativePath,
    fileName: originalName,
    fileSize: buffer.byteLength,
  };
}

export async function readStoredFile(relativePath: string): Promise<Buffer> {
  const absPath = resolveStoragePath(relativePath);
  return fs.readFile(absPath);
}
