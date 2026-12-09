import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ALL_ACCESS_PRODUCT_ID,
  clearVerifiedCache,
  createTransactionVerifier,
  entitlementsFromTransactions,
  isPackLockedForRoom,
  loadAppleRootCertificates,
  PURCHASE_CONFIG
} from "../utils/purchases.js";
import { addCustomPack, createRoom, makePlayer, publicRoom, pruneLockedPacks, selectRoomPacks, startGame, addLatePlayer } from "../utils/gameLogic.js";

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
const pemToB64 = (file) => fs.readFileSync(path.join(fixtures, file), "utf8").replace(/-----[^-]+-----|\s/g, "");
const LEAF_KEY = fs.readFileSync(path.join(fixtures, "leaf.pk8.pem"), "utf8");
const X5C = [pemToB64("leaf.pem"), pemToB64("inter.pem"), pemToB64("root.pem")];
const TEST_ROOT = fs.readFileSync(path.join(fixtures, "root.cer"));
const BUNDLE = PURCHASE_CONFIG.bundleId;
const DAY = 24 * 60 * 60 * 1000;
const productFor = (packId) => PURCHASE_CONFIG.packs[packId].productId;

let txCounter = 1000;
function signTransaction(overrides = {}) {
  const now = Date.now();
  const id = String(txCounter++);
  const payload = {
    transactionId: id,
    originalTransactionId: id,
    bundleId: BUNDLE,
    productId: productFor("afterdark"),
    purchaseDate: now - DAY,
    originalPurchaseDate: now - DAY,
    quantity: 1,
    type: "Non-Consumable",
    inAppOwnershipType: "PURCHASED",
    signedDate: now,
    environment: "Sandbox",
    storefront: "USA",
    ...overrides
  };
  const header = { alg: "ES256", x5c: X5C };
  const enc = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const input = `${enc(header)}.${enc(payload)}`;
  const signature = crypto.sign("sha256", Buffer.from(input), { key: LEAF_KEY, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `${input}.${signature}`;
}

const testVerifier = createTransactionVerifier({ rootCertificates: [TEST_ROOT] });
const appleVerifier = createTransactionVerifier(); // the real Apple roots in server/certs
const own = (txs, opts = {}) => entitlementsFromTransactions(txs, { verify: testVerifier, ...opts });

function roomWithHost(entitlements) {
  const host = makePlayer({ id: "host", socketId: "s1", name: "Host", isHost: true });
  host.entitlements = entitlements;
  const room = createRoom({ roomCode: "ABCDE", host });
  const guest = makePlayer({ id: "guest", socketId: "s2", name: "Guest" });
  addLatePlayer(room, guest);
  return { room, host, guest };
}

beforeEach(() => {
  clearVerifiedCache();
  delete process.env.ENFORCE_PURCHASES;
});

test("server ships Apple's real root certificates", () => {
  const roots = loadAppleRootCertificates().map((der) => new crypto.X509Certificate(der));
  assert.ok(roots.some((cert) => cert.subject.includes("Apple Root CA - G3")));
});

test("a correctly signed non-consumable unlocks its pack", async () => {
  const result = await own([signTransaction({ productId: productFor("couples") })]);
  assert.deepEqual(result.packs, ["couples"]);
  assert.equal(result.allAccessExpiresAt, null);
  assert.deepEqual(result.rejected, []);
});

test("production transactions verify too", async () => {
  const result = await own([signTransaction({ environment: "Production" })]);
  assert.deepEqual(result.packs, ["afterdark"]);
});

test("a JWS not signed by Apple's chain is rejected by the real verifier", async () => {
  const result = await entitlementsFromTransactions([signTransaction()], { verify: appleVerifier });
  assert.deepEqual(result.packs, []);
  assert.equal(result.rejected.length, 1);
});

test("tampered payload is rejected", async () => {
  const [h, , s] = signTransaction().split(".");
  const forged = Buffer.from(JSON.stringify({ bundleId: BUNDLE, productId: productFor("filthysecrets"), environment: "Sandbox", signedDate: Date.now(), type: "Non-Consumable" })).toString("base64url");
  const result = await own([`${h}.${forged}.${s}`]);
  assert.deepEqual(result.packs, []);
  assert.equal(result.rejected.length, 1);
});

test("wrong bundle id, unknown product, revoked, and garbage are all skipped", async () => {
  const result = await own([
    signTransaction({ bundleId: "com.someone.else" }),
    signTransaction({ productId: "com.myhousemyrules.app.pack.nope" }),
    signTransaction({ productId: productFor("groupchatleaked"), revocationDate: Date.now() - 1000, revocationReason: 0 }),
    "not-a-jws",
    12345
  ]);
  assert.deepEqual(result.packs, []);
  assert.equal(result.rejected.length, 4);
});

test("Xcode StoreKit-testing transactions are refused unless explicitly allowed", async () => {
  const xcodeTx = signTransaction({ environment: "Xcode" });
  assert.deepEqual((await own([xcodeTx])).packs, []);
  clearVerifiedCache();
  const devVerifier = createTransactionVerifier({ rootCertificates: [TEST_ROOT], allowXcode: true });
  assert.deepEqual((await entitlementsFromTransactions([xcodeTx], { verify: devVerifier })).packs, ["afterdark"]);
});

test("All Access: active vs expired, latest renewal wins", async () => {
  const now = Date.now();
  const sub = (expiresDate) => signTransaction({ productId: ALL_ACCESS_PRODUCT_ID, type: "Auto-Renewable Subscription", expiresDate, subscriptionGroupIdentifier: "21000000" });
  const expired = await own([sub(now - DAY)]);
  assert.ok(expired.allAccessExpiresAt < now);
  const { room } = roomWithHost(expired);
  process.env.ENFORCE_PURCHASES = "true";
  assert.equal(isPackLockedForRoom(room, "afterdark"), true, "expired subscription unlocks nothing");

  const renewed = await own([sub(now - DAY), sub(now + 30 * DAY)]);
  assert.ok(renewed.allAccessExpiresAt > now);
  room.players[0].entitlements = renewed;
  for (const pack of ["afterdark", "couples", "filthysecrets", "groupchatleaked", "some-future-pack"]) {
    assert.equal(isPackLockedForRoom(room, pack), false, `${pack} unlocked by All Access`);
  }
  // ...until the clock passes the expiry, even without re-syncing.
  assert.equal(isPackLockedForRoom(room, "afterdark", { now: now + 31 * DAY }), true);
});

test("flag OFF: every pack is open for everyone, like before", () => {
  const { room } = roomWithHost(undefined);
  assert.deepEqual(selectRoomPacks(room, ["main", "afterdark", "filthysecrets"]), ["main", "afterdark", "filthysecrets"]);
  const view = publicRoom(room, "host");
  assert.equal(view.purchases.enforced, false);
  assert.ok(view.availablePacks.every((pack) => pack.locked === false));
});

test("flag ON: main always free, expansions locked without a purchase, custom import still free", () => {
  process.env.ENFORCE_PURCHASES = "1";
  const { room } = roomWithHost(undefined);
  assert.throws(() => selectRoomPacks(room, ["main", "afterdark"]), /After Dark Pack is locked/);
  assert.deepEqual(room.selectedPacks, ["main"]);
  const custom = addCustomPack(room, "PACK NAME: Ours\n\nBLACK CARDS:\nPrompt ____.\n\nWHITE CARDS:\nAnswer one");
  assert.deepEqual(selectRoomPacks(room, ["main", custom.id]), ["main", custom.id]);
  const packs = Object.fromEntries(publicRoom(room, "host").availablePacks.map((p) => [p.id, p]));
  assert.equal(packs.main.locked, false);
  assert.equal(packs.afterdark.locked, true);
  assert.equal(packs.afterdark.productId, productFor("afterdark"));
  assert.equal(packs[custom.id].locked, false);
});

test("room rule: what the host owns unlocks for every player; a guest's purchase does not unlock for the room", async () => {
  process.env.ENFORCE_PURCHASES = "true";
  const hostOwns = await own([signTransaction({ productId: productFor("afterdark") })]);
  const guestOwns = await own([signTransaction({ productId: productFor("couples") })]);
  const { room, guest } = roomWithHost(hostOwns);
  guest.entitlements = guestOwns;
  assert.deepEqual(selectRoomPacks(room, ["main", "afterdark"]), ["main", "afterdark"]);
  assert.throws(() => selectRoomPacks(room, ["couples"]), /locked/);
  // Guests see the same unlocked list (no purchase on their side needed), and never see anyone's raw entitlements.
  const guestView = publicRoom(room, "guest");
  assert.equal(guestView.availablePacks.find((p) => p.id === "afterdark").locked, false);
  assert.ok(guestView.players.every((p) => p.entitlements === undefined));
  startGame(room);
  assert.deepEqual(room.selectedPacks, ["main", "afterdark"]);
});

test("if the host changes before the start, packs the new host can't use are dropped at start", async () => {
  process.env.ENFORCE_PURCHASES = "true";
  const { room, host, guest } = roomWithHost(await own([signTransaction({ productId: productFor("filthysecrets") })]));
  selectRoomPacks(room, ["main", "filthysecrets"]);
  room.hostId = guest.id; host.isHost = false; guest.isHost = true;
  assert.deepEqual(pruneLockedPacks(room), ["main"]);
});
