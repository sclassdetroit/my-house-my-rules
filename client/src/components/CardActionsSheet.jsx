import { useState } from "react";
import { SUPPORT_EMAIL } from "../lib/config.js";

const REASONS = ["Hateful or harassing", "Sexual content involving minors", "Threat or violence", "Personal info about someone", "Spam or other"];

// Opened from the flag on a card: hide it just for you, or report it (removes it from the game for everyone).
export default function CardActionsSheet({ card, isCustom, onHide, onReport, onClose }) {
  const [step, setStep] = useState("menu");
  if (!card) return null;
  const mail = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Reported card")}&body=${encodeURIComponent(`Card: "${card.text}"\n\nWhat's wrong with it:\n`)}`;
  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="Card options" onClick={onClose}>
      <div className="sheet" onClick={(event) => event.stopPropagation()}>
        <blockquote className="sheet-quote">{card.text}</blockquote>
        {isCustom && <p className="fine-print">This card may come from a custom pack the host imported.</p>}
        {step === "menu" && (
          <div className="sheet-actions">
            <button type="button" className="secondary" onClick={() => { onHide(card); onClose(); }}>Hide this card for me</button>
            <button type="button" onClick={() => setStep("reason")}>Report card</button>
            <button type="button" className="ghost" onClick={onClose}>Cancel</button>
          </div>
        )}
        {step === "reason" && (
          <div className="sheet-actions">
            <p className="sheet-label">Why are you reporting it? It will be removed from this game for everyone.</p>
            {REASONS.map((reason) => (
              <button key={reason} type="button" className="secondary" onClick={() => { onReport(card, reason); setStep("done"); }}>
                {reason}
              </button>
            ))}
            <button type="button" className="ghost" onClick={onClose}>Cancel</button>
          </div>
        )}
        {step === "done" && (
          <div className="sheet-actions">
            <p className="sheet-label">Thanks. The card is hidden for you and removed from this game. For anything serious, email us and we'll follow up within 24 hours.</p>
            <a className="button-link secondary" href={mail}>Email a report</a>
            <button type="button" onClick={onClose}>Done</button>
          </div>
        )}
      </div>
    </div>
  );
}
