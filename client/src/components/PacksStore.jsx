import { useEffect, useState } from "react";
import { PRIVACY_URL, TERMS_URL } from "../lib/config.js";
import { haptics } from "../lib/native.js";
import { ALL_ACCESS, buy, FREE_PACKS, loadProducts, manageSubscriptions, ownsPack, productIdForPack, restore, storeAvailable } from "../lib/purchases.js";

// The "Packs" store. Main is free; each expansion is a one-time purchase; All Access is a monthly subscription
// that unlocks every expansion, including future ones. Whatever the host owns unlocks for the whole room.
export default function PacksStore({ open, onClose, packs, owned, onOwned, onOpenLegal, highlightPack }) {
  const [products, setProducts] = useState({});
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!open || !storeAvailable) return;
    let alive = true;
    loadProducts().then((map) => { if (alive) setProducts(map); }).catch(() => {});
    return () => { alive = false; };
  }, [open]);

  if (!open) return null;

  const builtIn = (packs || []).filter((pack) => !pack.custom);
  const sub = products[ALL_ACCESS.productId];
  const subPrice = sub?.priceString || `$${ALL_ACCESS.price}`;

  async function purchase(productId) {
    setBusy(productId);
    setMessage("");
    try {
      const bought = await buy(productId);
      if (bought) {
        haptics.success();
        await onOwned?.();
        setMessage("Unlocked! Thanks for supporting the game.");
      }
    } catch (error) {
      haptics.error();
      setMessage(error?.message || "The purchase didn't go through. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function restorePurchases() {
    setBusy("restore");
    setMessage("");
    try {
      const result = await restore();
      await onOwned?.(result);
      setMessage(result.packs.length || result.allAccess ? "Purchases restored." : "No purchases found for this Apple ID.");
    } catch (error) {
      setMessage(error?.message || "Couldn't restore purchases. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-labelledby="store-title" onClick={onClose}>
      <div className="sheet store-sheet" onClick={(event) => event.stopPropagation()}>
        <div className="sheet-head">
          <strong id="store-title">Packs</strong>
          <button type="button" className="ghost small-button" onClick={onClose}>Done</button>
        </div>
        <p className="sheet-label">
          The Main pack is free. Whatever the <b>host</b> owns unlocks for everyone in the room, so friends never have to buy.
        </p>

        {!storeAvailable && (
          <p className="store-note">Packs are sold in the My House My Rules iPhone app. Buy them there and host from your iPhone, and everyone in your room gets them, including friends playing in a browser.</p>
        )}

        <section className={`store-allaccess ${owned?.allAccess ? "owned" : ""}`}>
          <div className="store-row-head">
            <div>
              <strong>All Access</strong>
              <span>Every expansion pack, plus all future packs</span>
            </div>
            {owned?.allAccess ? (
              <span className="store-owned">Active ✓</span>
            ) : storeAvailable && (
              <button type="button" disabled={Boolean(busy)} onClick={() => purchase(ALL_ACCESS.productId)}>
                {busy === ALL_ACCESS.productId ? "…" : `${subPrice}/mo`}
              </button>
            )}
          </div>
          <p className="fine-print store-disclosure">
            All Access is an auto-renewing subscription: {subPrice} per month. Payment is charged to your Apple ID at
            confirmation of purchase. It renews automatically each month at the same price unless you turn off auto-renew
            at least 24 hours before the end of the current period; your account is charged for renewal within 24 hours
            before the period ends. Manage or cancel any time in Settings &gt; Apple ID &gt; Subscriptions.{" "}
            <a href={TERMS_URL} onClick={(event) => { if (onOpenLegal) { event.preventDefault(); onOpenLegal("terms"); } }}>Terms of Use (EULA)</a>
            {" · "}
            <a href={PRIVACY_URL} onClick={(event) => { if (onOpenLegal) { event.preventDefault(); onOpenLegal("privacy"); } }}>Privacy Policy</a>
          </p>
          {owned?.allAccess && storeAvailable && (
            <button type="button" className="secondary small-button" onClick={manageSubscriptions}>Manage subscription</button>
          )}
        </section>

        <div className="store-list">
          {builtIn.map((pack) => {
            const free = FREE_PACKS.has(pack.id);
            const productId = productIdForPack(pack.id);
            const has = ownsPack(owned, pack.id);
            const price = products[productId]?.priceString || (productId ? `$${pack.price || "3.99"}` : null);
            return (
              <div className={`store-pack ${highlightPack === pack.id ? "highlight" : ""}`} key={pack.id}>
                <div>
                  <strong>{pack.name}</strong>
                  <em>{pack.blackCards} prompts · {pack.whiteCards} answers{(pack.warning || pack.premium) ? " · 18+" : ""}</em>
                </div>
                {free ? (
                  <span className="store-owned">Free</span>
                ) : has ? (
                  <span className="store-owned">{owned?.allAccess && !owned?.packs?.includes(pack.id) ? "All Access ✓" : "Owned ✓"}</span>
                ) : storeAvailable && productId ? (
                  <button type="button" disabled={Boolean(busy)} onClick={() => purchase(productId)}>
                    {busy === productId ? "…" : price}
                  </button>
                ) : (
                  <span className="store-locked">🔒 {productId ? price : "All Access"}</span>
                )}
              </div>
            );
          })}
        </div>

        {message && <p className="store-message" role="status">{message}</p>}

        {storeAvailable && (
          <button type="button" className="secondary" disabled={Boolean(busy)} onClick={restorePurchases}>
            {busy === "restore" ? "Restoring…" : "Restore Purchases"}
          </button>
        )}
        <p className="fine-print">Pack purchases are one-time and yours to keep on any device with the same Apple ID. Custom packs you import are always free.</p>
      </div>
    </div>
  );
}
