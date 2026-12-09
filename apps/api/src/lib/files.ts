import { randomUUID } from "node:crypto";
import { type ReceiptContentType, signFileUrl } from "@kafeel/shared/file-signing";
import { ApiError } from "./http";

/** Where receipts live: the files Worker in front of R2, see apps/files-worker. */
export type FilesConfig = { baseUrl: string; secret: string };

export function filesConfig(env: { FILES_URL?: string; FILES_SIGNING_KEY?: string }) {
  return env.FILES_URL && env.FILES_SIGNING_KEY
    ? { baseUrl: env.FILES_URL, secret: env.FILES_SIGNING_KEY }
    : null;
}

const EXT: Record<ReceiptContentType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function requireFiles(files: FilesConfig | null): FilesConfig {
  if (!files) throw new ApiError(503, "files_unavailable");
  return files;
}

export function newReceiptKey(sponsorId: string, contentType: ReceiptContentType) {
  return `receipts/${sponsorId}/${randomUUID()}.${EXT[contentType]}`;
}

export const UPLOAD_TTL_SECONDS = 10 * 60;
export const READ_TTL_SECONDS = 15 * 60;

export function signUpload(files: FilesConfig, key: string, contentType: ReceiptContentType) {
  return signFileUrl({ ...files, method: "PUT", key, contentType, ttlSeconds: UPLOAD_TTL_SECONDS });
}

export async function signRead(files: FilesConfig, key: string) {
  return (await signFileUrl({ ...files, method: "GET", key, ttlSeconds: READ_TTL_SECONDS })).url;
}

/** Deletes an object through the Worker. Throws if the Worker does not confirm. */
export async function deleteFile(files: FilesConfig, key: string, fetchFn: typeof fetch = fetch) {
  const { url } = await signFileUrl({ ...files, method: "DELETE", key, ttlSeconds: 60 });
  const res = await fetchFn(url, { method: "DELETE" });
  if (!res.ok && res.status !== 404) throw new Error(`files worker DELETE ${res.status}`);
}
