import { RECEIPT_MAX_BYTES, receiptUploadResponseSchema } from "@kafeel/shared";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { api } from "./api";

const MAX_WIDTH = 1600;

/**
 * Re-encodes the photo as JPEG, shrunk to at most 1600 px wide, asks the API for a
 * signed upload URL and sends the image straight to the files Worker (R2).
 * Returns the key to attach to the salary record.
 */
export async function uploadReceipt(uri: string, width: number): Promise<string> {
  const ctx = ImageManipulator.manipulate(uri);
  if (width > MAX_WIDTH) ctx.resize({ width: MAX_WIDTH });
  const image = await (await ctx.renderAsync()).saveAsync({
    compress: 0.7,
    format: SaveFormat.JPEG,
  });
  const blob = await (await fetch(image.uri)).blob();
  if (blob.size > RECEIPT_MAX_BYTES) throw new Error("receipt too large");

  const { key, uploadUrl } = await api("/v1/salary/receipts", receiptUploadResponseSchema, {
    method: "POST",
    body: { contentType: "image/jpeg" },
  });
  const res = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "content-type": "image/jpeg" },
    body: blob,
  });
  if (!res.ok) throw new Error(`upload failed ${res.status}`);
  return key;
}
