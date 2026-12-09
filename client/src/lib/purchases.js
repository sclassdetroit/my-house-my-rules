// In-app purchases (iPhone only) through StoreKit 2, using @capgo/native-purchases (no third-party account needed).
// Product ids live in ONE file: server/purchases.config.json (shared with the server, which verifies purchases).
import { NativePurchases, PURCHASE_TYPE } from "@capgo/native-purchases";
import config from "../../../server/purchases.config.json";
import { isNative } from "./native.js";

export const PURCHASE_CONFIG = config;
export const FREE_PACKS = new Set(config.freePacks || ["main"]);
export const ALL_ACCESS = config.allAccess;
export const storeAvailable = isNative;

const packIdByProduct = new Map(Object.entries(config.packs).map(([packId, info]) => [info.productId, packId]));
const packProductIds = Object.values(config.packs).map((info) => info.productId);

export function productIdForPack(packId) {
  return config.packs[packId]?.productId || null;
}

// Localized prices from the App Store. Returns { [productId]: { priceString, title, description } }.
export async function loadProducts() {
  if (!storeAvailable) return {};
  const [packs, subs] = await Promise.all([
    NativePurchases.getProducts({ productIdentifiers: packProductIds, productType: PURCHASE_TYPE.INAPP }).catch(() => ({ products: [] })),
    NativePurchases.getProducts({ productIdentifiers: [ALL_ACCESS.productId], productType: PURCHASE_TYPE.SUBS }).catch(() => ({ products: [] }))
  ]);
  const map = {};
  for (const product of [...(packs.products || []), ...(subs.products || [])]) {
    map[product.identifier] = { priceString: product.priceString, title: product.title, description: product.description };
  }
  return map;
}

// What this Apple ID owns right now, plus the signed transactions (JWS) for the game server to verify.
export async function readOwned() {
  const empty = { packs: [], allAccess: false, allAccessExpiresAt: null, transactions: [] };
  if (!storeAvailable) return empty;
  const { purchases = [] } = await NativePurchases.getPurchases({ onlyCurrentEntitlements: true });
  const now = Date.now();
  const packs = new Set();
  const transactions = [];
  let allAccessExpiresAt = null;
  let allAccessJws = null;
  for (const purchase of purchases) {
    const productId = purchase.productIdentifier;
    if (productId === ALL_ACCESS.productId) {
      const expires = Date.parse(purchase.expirationDate || "") || 0;
      if (expires > (allAccessExpiresAt || 0)) {
        allAccessExpiresAt = expires;
        allAccessJws = purchase.jwsRepresentation || null;
      }
      continue;
    }
    const packId = packIdByProduct.get(productId);
    if (!packId || packs.has(packId)) continue;
    packs.add(packId);
    if (purchase.jwsRepresentation) transactions.push(purchase.jwsRepresentation);
  }
  if (allAccessJws) transactions.push(allAccessJws);
  return { packs: Array.from(packs), allAccess: Boolean(allAccessExpiresAt && allAccessExpiresAt > now), allAccessExpiresAt, transactions };
}

// Returns true when bought, false when the user cancelled. Throws on a real error.
export async function buy(productId) {
  const isSub = productId === ALL_ACCESS.productId;
  try {
    await NativePurchases.purchaseProduct({
      productIdentifier: productId,
      productType: isSub ? PURCHASE_TYPE.SUBS : PURCHASE_TYPE.INAPP,
      quantity: 1
    });
    return true;
  } catch (error) {
    if (/cancel/i.test(String(error?.message || error?.code || error))) return false;
    throw error;
  }
}

export async function restore() {
  if (!storeAvailable) return readOwned();
  await NativePurchases.restorePurchases();
  return readOwned();
}

export function manageSubscriptions() {
  if (!storeAvailable) return Promise.resolve();
  return NativePurchases.manageSubscriptions().catch(() => {
    window.open("https://apps.apple.com/account/subscriptions", "_blank");
  });
}

// Renewals, Ask to Buy approvals, refunds and purchases made on another device arrive here.
export function onPurchasesChanged(handler) {
  if (!storeAvailable) return () => {};
  const listener = NativePurchases.addListener("transactionUpdated", () => handler());
  return () => { Promise.resolve(listener).then((handle) => handle?.remove?.()); };
}

export function ownsPack(owned, packId) {
  return FREE_PACKS.has(packId) || Boolean(owned?.allAccess) || Boolean(owned?.packs?.includes(packId));
}
