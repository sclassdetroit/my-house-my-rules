import { APP_VERSION, SUPPORT_EMAIL } from "../lib/config.js";

export default function AboutSheet({ open, onClose, onOpenLegal, hiddenCount, blockedCount, onResetSafety }) {
  if (!open) return null;
  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-labelledby="about-title" onClick={onClose}>
      <div className="sheet about-sheet" onClick={(event) => event.stopPropagation()}>
        <div className="sheet-head">
          <strong id="about-title">About</strong>
          <button type="button" className="ghost small-button" onClick={onClose}>Done</button>
        </div>
        <div className="about-brand">
          <img src="/assets/brand/app-icon.png" alt="" />
          <div>
            <strong>My House My Rules</strong>
            <span>Version {APP_VERSION} · 18+</span>
          </div>
        </div>
        <section>
          <h3>How to play</h3>
          <p>
            One person creates a room and shares the 5-letter code. Each round a judge reads the black prompt card,
            everyone else plays their funniest white card, and the judge picks a winner. First to 7 points wins.
            The host can throw in a random House Rule to shake things up.
          </p>
        </section>
        <section>
          <h3>Safety</h3>
          <ul>
            <li><b>Report or hide a card:</b> tap the ⚑ flag on any card. Reporting removes it from the game for everyone.</li>
            <li><b>Block a player:</b> tap their name. Blocking hides their name on your phone. The host can also remove them from the room, and they can't rejoin.</li>
            <li><b>Custom packs</b> are written by the host. Report anything abusive.</li>
          </ul>
          <p>
            To report abuse or a problem, email <a href={`mailto:${SUPPORT_EMAIL}?subject=My%20House%20My%20Rules%20report`}>{SUPPORT_EMAIL}</a>.
            We review reports within 24 hours.
          </p>
          {(hiddenCount > 0 || blockedCount > 0) && (
            <button type="button" className="secondary" onClick={onResetSafety}>
              Unhide {hiddenCount} card{hiddenCount === 1 ? "" : "s"} / unblock {blockedCount} player{blockedCount === 1 ? "" : "s"}
            </button>
          )}
        </section>
        <section>
          <h3>Your privacy</h3>
          <p>No account, no ads, no tracking. Your display name and game live only in the game server's memory and are gone when the room closes.</p>
          <div className="about-links">
            <button type="button" className="secondary" onClick={() => onOpenLegal("privacy")}>Privacy Policy</button>
            <button type="button" className="secondary" onClick={() => onOpenLegal("terms")}>Terms of Use</button>
          </div>
        </section>
        <p className="fine-print">All cards are original to My House My Rules.</p>
      </div>
    </div>
  );
}
