/** Receipt image rules shared by the app, the API and the files Worker. */
export const RECEIPT_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type ReceiptContentType = (typeof RECEIPT_CONTENT_TYPES)[number];
export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;

/** receipts/<sponsor uuid>/<uuid>.<ext> */
export const RECEIPT_KEY_PATTERN = /^receipts\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
