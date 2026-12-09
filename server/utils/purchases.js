// In-app purchases: which card packs a room may use.
//
// The iPhone app sends the StoreKit 2 signed transactions (JWS strings) it has. We verify each one offline against
// Apple's root certificates with Apple's official library, then remember what that player owns for as long as they
// are in the room. Whatever the HOST owns unlocks for everyone in the room.
//
// ENFORCE_PURCHASES (default off): while off, every pack stays free for everyone, exactly like before.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Environment, SignedDataVerifier } from "@apple/app-store-server-library";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.join(__dirname, "..");

export const PURCHASE_CONFIG = JSON.parse(fs.readFileSync(path.join(serverDir, "purchases.config.json"), "utf8"));
export const FREE_PACKS = new Set(PURCHASE_CONFIG.freePacks || ["main"]);
export const ALL_ACCESS_PRODUCT_ID = PURCHASE_CONFIG.allAccess.productId;
const PACK_BY_PRODUCT = new Map(Object.entries(PURCHASE_CONFIG.packs).map(([packId, info]) => [info.productId, packId]));

const MAX_TRANSACTIONS = 100;
const MAX_JWS_LENGTH = 20000;

const truthy = (value) => ["1", "true", "yes", "on"].includes(String(value || "").trim().toLowerCase());

// Read at call time so it can be flipped in Render without code changes (and in tests).
export function purchasesEnforced() {
  return truthy(process.env.ENFORCE_PURCHASES);
}

export function productIdForPack(packId) {
  return PURCHASE_CONFIG.packs[packId]?.productId || null;
}

export function loadAppleRootCertificates(dir = path.join(serverDir, "certs")) {
  return fs.readdirSync(dir)
    .filter((file) => file.endsWith(".cer"))
    .map((file) => fs.readFileSync(path.join(dir, file)));
}

function peekEnvironment(jws) {
  try {
    const payload = JSON.parse(Buffer.from(String(jws).split(".")[1], "base64url").toString("utf8"));
    return payload?.environment || null;
  } catch {
    return null;
  }
}

// Returns async (jws) => decoded transaction payload, or throws if it isn't a genuine App Store transaction for this app.
// Production and Sandbox (TestFlight + App Review) transactions must chain to Apple's root CA.
// Xcode StoreKit-testing transactions are NOT signed by Apple, so they are only accepted when ALLOW_XCODE_PURCHASES is on
// (local development only, never in production).
export function createTransactionVerifier({
  rootCertificates = loadAppleRootCertificates(),
  bundleId = PURCHASE_CONFIG.bundleId,
  appAppleId = Number(process.env.APPLE_APP_ID) || PURCHASE_CONFIG.appAppleId || 0,
  allowXcode = truthy(process.env.ALLOW_XCODE_PURCHASES)
} = {}) {
  // appAppleId is only compared for app-level transactions, not the per-purchase ones we verify,
  // but the library insists on a value for Production. 0 is fine until the app has its Apple ID.
  const verifiers = {
    [Environment.PRODUCTION]: new SignedDataVerifier(rootCertificates, false, Environment.PRODUCTION, bundleId, appAppleId),
    [Environment.SANDBOX]: new SignedDataVerifier(rootCertificates, false, Environment.SANDBOX, bundleId)
  };
  if (allowXcode) verifiers[Environment.XCODE] = new SignedDataVerifier(rootCertificates, false, Environment.XCODE, bundleId);
  return async function verify(jws) {
    const environment = peekEnvironment(jws);
    const verifier = verifiers[environment];
    if (!verifier) throw new Error(`Transactions from the "${environment || "unknown"}" environment are not accepted.`);
    return verifier.verifyAndDecodeTransaction(jws);
  };
}

let defaultVerifier = null;
function getDefaultVerifier() {
  defaultVerifier ||= createTransactionVerifier();
  return defaultVerifier;
}

// Verified-transaction cache shared by everyone, so re-sending the same JWS (every reconnect) costs nothing.
const verifiedCache = new Map();
const CACHE_LIMIT = 2000;

async function verifyCached(jws, verify) {
  if (verifiedCache.has(jws)) return verifiedCache.get(jws);
  const decoded = await verify(jws);
  if (verifiedCache.size >= CACHE_LIMIT) verifiedCache.delete(verifiedCache.keys().next().value);
  verifiedCache.set(jws, decoded);
  return decoded;
}

export function clearVerifiedCache() {
  verifiedCache.clear();
}

// Turns a list of signed transactions into what the player owns. Bad or unknown transactions are skipped, never fatal.
export async function entitlementsFromTransactions(transactions, { verify = getDefaultVerifier(), bundleId = PURCHASE_CONFIG.bundleId, now = Date.now() } = {}) {
  const list = Array.isArray(transactions) ? transactions : [];
  const unique = Array.from(new Set(list.filter((jws) => typeof jws === "string" && jws.length > 0 && jws.length <= MAX_JWS_LENGTH))).slice(0, MAX_TRANSACTIONS);
  const packs = new Set();
  let allAccessExpiresAt = null;
  const rejected = [];
  for (const jws of unique) {
    let tx;
    try {
      tx = await verifyCached(jws, verify);
    } catch (error) {
      rejected.push(error?.message || String(error?.status ?? "verification failed"));
      continue;
    }
    if (!tx || tx.bundleId !== bundleId) { rejected.push("wrong app"); continue; }
    if (tx.revocationDate) { rejected.push("refunded or revoked"); continue; }
    if (tx.productId === ALL_ACCESS_PRODUCT_ID) {
      const expires = Number(tx.expiresDate) || 0;
      if (expires > (allAccessExpiresAt || 0)) allAccessExpiresAt = expires;
      continue;
    }
    const packId = PACK_BY_PRODUCT.get(tx.productId);
    if (packId) packs.add(packId);
    else rejected.push("unknown product");
  }
  return { packs: Array.from(packs), allAccessExpiresAt, checkedAt: now, rejected };
}

export function hasActiveAllAccess(entitlements, now = Date.now()) {
  return Boolean(entitlements?.allAccessExpiresAt && entitlements.allAccessExpiresAt > now);
}

// Is this pack usable by this player's own purchases? All Access covers every paid pack, including future ones.
export function playerOwnsPack(entitlements, packId, now = Date.now()) {
  if (FREE_PACKS.has(packId)) return true;
  if (hasActiveAllAccess(entitlements, now)) return true;
  return Boolean(entitlements?.packs?.includes(packId));
}

export function roomHost(room) {
  return room.players.find((player) => player.id === room.hostId) || null;
}

// Room rule: the host's purchases unlock packs for the whole room.
// `isBuiltIn` is false for custom imported packs, which are always free.
export function isPackLockedForRoom(room, packId, { isBuiltIn = true, now = Date.now() } = {}) {
  if (!purchasesEnforced()) return false;
  if (!isBuiltIn) return false;
  return !playerOwnsPack(roomHost(room)?.entitlements, packId, now);
}

export function purchaseSummaryForRoom(room, now = Date.now()) {
  const host = roomHost(room);
  return {
    enforced: purchasesEnforced(),
    hostHasAllAccess: hasActiveAllAccess(host?.entitlements, now),
    hostOwnedPacks: host?.entitlements?.packs || []
  };
}
