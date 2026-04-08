import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { getAdminStorageOrThrow, hasFirebaseAdminConfig } from "@/lib/firebase/admin";

function normalizeStoragePath(storagePath: string): string {
  return storagePath.replace(/^\/+/, "");
}

async function walkDirectory(root: string, prefix = ""): Promise<string[]> {
  let entries: string[] = [];
  const currentDir = path.join(root, prefix);

  let children: string[] = [];
  try {
    children = await readdir(currentDir);
  } catch {
    return entries;
  }

  for (const child of children) {
    const relativeChild = path.join(prefix, child);
    const absoluteChild = path.join(root, relativeChild);
    const info = await stat(absoluteChild);

    if (info.isDirectory()) {
      entries = entries.concat(await walkDirectory(root, relativeChild));
      continue;
    }

    entries.push(relativeChild.replaceAll("\\", "/"));
  }

  return entries;
}

export class ObjectStore {
  private readonly localRoot = path.join(process.cwd(), ".local-firebase-storage");

  async putObject(storagePath: string, bytes: Buffer, contentType = "application/octet-stream"): Promise<void> {
    const normalized = normalizeStoragePath(storagePath);

    if (hasFirebaseAdminConfig) {
      const storage = getAdminStorageOrThrow();
      const bucket = storage.bucket();
      const file = bucket.file(normalized);

      await file.save(bytes, {
        resumable: false,
        contentType,
      });
      return;
    }

    const absolutePath = path.join(this.localRoot, normalized);
    await mkdir(path.dirname(absolutePath), { recursive: true });
    await writeFile(absolutePath, bytes);
  }

  async putJson(storagePath: string, value: unknown): Promise<void> {
    const payload = Buffer.from(JSON.stringify(value, null, 2), "utf8");
    await this.putObject(storagePath, payload, "application/json");
  }

  async getObject(storagePath: string): Promise<Buffer | null> {
    const normalized = normalizeStoragePath(storagePath);

    if (hasFirebaseAdminConfig) {
      const storage = getAdminStorageOrThrow();
      const bucket = storage.bucket();
      const file = bucket.file(normalized);

      const [exists] = await file.exists();
      if (!exists) {
        return null;
      }

      const [buffer] = await file.download();
      return buffer;
    }

    const absolutePath = path.join(this.localRoot, normalized);

    try {
      return await readFile(absolutePath);
    } catch {
      return null;
    }
  }

  async getJson<T>(storagePath: string): Promise<T | null> {
    const payload = await this.getObject(storagePath);
    if (!payload) {
      return null;
    }

    try {
      return JSON.parse(payload.toString("utf8")) as T;
    } catch {
      return null;
    }
  }

  async exists(storagePath: string): Promise<boolean> {
    const payload = await this.getObject(storagePath);
    return payload !== null;
  }

  async list(prefix: string): Promise<string[]> {
    const normalizedPrefix = normalizeStoragePath(prefix);

    if (hasFirebaseAdminConfig) {
      const storage = getAdminStorageOrThrow();
      const bucket = storage.bucket();
      const [files] = await bucket.getFiles({
        prefix: normalizedPrefix,
      });

      return files
        .map((file) => file.name)
        .filter((filePath) => !filePath.endsWith("/"))
        .sort((a, b) => a.localeCompare(b));
    }

    const allFiles = await walkDirectory(this.localRoot);
    return allFiles
      .filter((filePath) => filePath.startsWith(normalizedPrefix))
      .sort((a, b) => a.localeCompare(b));
  }
}

let storeSingleton: ObjectStore | null = null;

export function getObjectStore(): ObjectStore {
  if (!storeSingleton) {
    storeSingleton = new ObjectStore();
  }

  return storeSingleton;
}
