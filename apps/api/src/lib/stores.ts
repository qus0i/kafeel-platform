/**
 * In-app subscriptions through the App Store and Google Play (decision 0005:
 * Apple 3.1.1 and Play's payments policy require them for the sponsor
 * subscription). Each store adapter turns what the phone or the store sends
 * into one verified `StorePurchase`; the billing module only sees that.
 */
export type StorePurchase = {
  store: "apple" | "google";
  /** Stable id of the subscription: Apple originalTransactionId, Google purchase token. */
  ref: string;
  productId: string;
  /** End of the paid period; for a refunded or revoked purchase, when it was revoked. */
  expiresAt: Date;
  /**
   * End of the billing period this state is about, before any revocation.
   * Apple refunds one period at a time: a refund of an older period must not
   * end the newer one that is still paid.
   */
  periodEndsAt: Date;
  /** False once refunded, revoked, on hold, paused or still pending. */
  active: boolean;
  /** The account id the app attached at purchase (Apple appAccountToken, Google obfuscatedAccountId). */
  accountId: string | null;
  /** "Production", "Sandbox", or "Test" for Play test purchases. */
  environment: string;
  /**
   * When the store produced this state (Apple signedDate; for Google, when it
   * was read from the Play API). An older state never overwrites a newer one,
   * so a replayed purchase or a late notification cannot undo a refund.
   */
  signedAt: Date;
};

export type AppleStore = {
  /** Verifies a StoreKit 2 signed transaction (JWS) from the app. */
  verifyTransaction(signedTransaction: string): Promise<StorePurchase>;
  /** Verifies an App Store Server Notification V2; null when it is not about a subscription. */
  verifyNotification(signedPayload: string): Promise<StorePurchase | null>;
};

export type GoogleStore = {
  /** Reads the subscription for a purchase token from the Play Developer API. */
  getSubscription(purchaseToken: string): Promise<StorePurchase & { acknowledged: boolean }>;
  /** Acknowledges a new purchase; Google refunds unacknowledged ones after 3 days. */
  acknowledge(productId: string, purchaseToken: string): Promise<void>;
  /** Secret expected in the Pub/Sub push URL (?token=...). */
  notificationToken: string;
};

export type StoreBilling = {
  /** The one subscription product, with the same id in both stores. */
  productId: string;
  apple: AppleStore | null;
  google: GoogleStore | null;
};

export class InvalidStorePurchase extends Error {}
