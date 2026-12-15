import type { BillingStatus } from "@kafeel/shared";
import { billingStatusSchema } from "@kafeel/shared";
import type * as IapModule from "expo-iap";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { api } from "./api";
import { useSession } from "./auth";
import { showMessage } from "./dialog";
import { format, t } from "./i18n";

/**
 * In-app subscription through the App Store / Google Play (decision 0005).
 * The store charges and renews; the app sends each purchase to the API, which
 * verifies it with the store and activates the account, and only then is the
 * transaction finished. Unfinished ones come back on the next start.
 */

// Native only; loaded lazily so the web build (local testing) never touches it.
const Iap = (): typeof IapModule => require("expo-iap");
const platform = Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : null;

type Purchase = IapModule.Purchase;

export type StoreState = {
  /** The store is usable here: native app and the server verifies this store. */
  available: boolean;
  /** Localized price from the store, e.g. "JOD 5.000". Null until loaded. */
  price: string | null;
  busy: boolean;
  error: boolean;
  subscribe(): Promise<void>;
  restore(): Promise<void>;
  manage(): Promise<void>;
};

/** Hook for the sponsor's subscription card. `onStatus` gets the API's new status. */
export function useStoreSubscription(
  status: BillingStatus,
  onStatus: (s: BillingStatus) => void,
): StoreState {
  const { data: session } = useSession();
  const userId = session?.user.id ?? null;
  const productId = status.store?.productId ?? null;
  const available = Boolean(
    platform && productId && (platform === "ios" ? status.store?.apple : status.store?.google),
  );
  const [price, setPrice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const offerToken = useRef<string | null>(null);
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;

  /** Sends one purchase to the API; finishes it only once the API accepted it. */
  const deliver = useCallback(
    async (purchase: Purchase) => {
      if (!platform || purchase.productId !== productId || !purchase.purchaseToken) return false;
      try {
        const next = await api("/v1/billing/store/purchases", billingStatusSchema, {
          method: "POST",
          body: { platform, token: purchase.purchaseToken },
        });
        await Iap().finishTransaction({ purchase, isConsumable: false });
        onStatusRef.current(next);
        return true;
      } catch {
        return false;
      }
    },
    [productId],
  );

  useEffect(() => {
    if (!available || !productId) return;
    let alive = true;
    const iap = Iap();
    const subs: { remove(): void }[] = [];
    void (async () => {
      try {
        await iap.initConnection();
        subs.push(
          iap.purchaseUpdatedListener((p) => {
            void deliver(p).then((ok) => {
              if (!alive) return;
              setBusy(false);
              if (!ok) setError(true);
            });
          }),
          iap.purchaseErrorListener(() => {
            if (alive) setBusy(false);
          }),
        );
        const products = (await iap.fetchProducts({ skus: [productId], type: "subs" })) ?? [];
        const product = products.find((p) => p.id === productId);
        if (!alive || !product) return;
        setPrice(product.displayPrice);
        if ("subscriptionOffers" in product && product.subscriptionOffers) {
          offerToken.current =
            product.subscriptionOffers.find((o) => o.offerTokenAndroid)?.offerTokenAndroid ?? null;
        }
      } catch {
        if (alive) setError(true);
      }
    })();
    return () => {
      alive = false;
      for (const s of subs) s.remove();
      void iap.endConnection().catch(() => undefined);
    };
  }, [available, productId, deliver]);

  async function subscribe() {
    if (!available || !productId || !userId) return;
    setBusy(true);
    setError(false);
    try {
      // The account id travels with the purchase, so the server can tell
      // whose it is even if the app closes before sending it.
      await Iap().requestPurchase({
        type: "subs",
        request: {
          apple: { sku: productId, appAccountToken: userId },
          google: {
            skus: [productId],
            obfuscatedAccountId: userId,
            subscriptionOffers: offerToken.current
              ? [{ sku: productId, offerToken: offerToken.current }]
              : undefined,
          },
        },
      });
      // The outcome arrives in purchaseUpdatedListener / purchaseErrorListener.
    } catch {
      setBusy(false);
      setError(true);
    }
  }

  /** Apple 3.1.1: a way to restore purchases (e.g. a new phone). */
  async function restore() {
    if (!available) return;
    setBusy(true);
    setError(false);
    try {
      const purchases = (await Iap().getAvailablePurchases()) ?? [];
      const mine = purchases.filter((p) => p.productId === productId);
      const results = await Promise.all(mine.map(deliver));
      if (results.some((ok) => !ok)) setError(true);
      if (!mine.length) {
        onStatusRef.current(await api("/v1/billing/me", billingStatusSchema));
      }
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  /**
   * Opens the store's own page to change or cancel the subscription. Only the
   * store that sold it can manage it: bought on the other platform, say where.
   */
  async function manage() {
    const owner = status.managedBy;
    if (owner && owner !== (platform === "ios" ? "apple" : "google")) {
      showMessage(
        format(t.billing.manageOtherStore, {
          store: owner === "apple" ? "App Store" : "Google Play",
        }),
      );
      return;
    }
    await Iap()
      .deepLinkToSubscriptions(
        Platform.OS === "android" && productId
          ? { skuAndroid: productId, packageNameAndroid: "com.kafeel.sponsor" }
          : undefined,
      )
      .catch(() => undefined);
  }

  return { available, price, busy, error, subscribe, restore, manage };
}
