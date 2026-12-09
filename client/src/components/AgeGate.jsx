import { useState } from "react";

// First-launch 18+ confirmation. Saying "under 18" locks the app on this device.
export default function AgeGate({ onConfirm, onOpenLegal }) {
  const [underage, setUnderage] = useState(() => localStorage.getItem("mhmrAgeGate") === "under18");

  if (underage) {
    return (
      <main className="screen age-gate" role="dialog" aria-modal="true" aria-labelledby="age-title">
        <img className="age-logo" src="/assets/brand/app-icon.png" alt="" />
        <h1 id="age-title">Adults only</h1>
        <p>Sorry, My House My Rules is made for players 18 and older.</p>
      </main>
    );
  }

  return (
    <main className="screen age-gate" role="dialog" aria-modal="true" aria-labelledby="age-title">
      <img className="age-logo" src="/assets/brand/app-icon.png" alt="" />
      <p className="eyebrow">Before you play</p>
      <h1 id="age-title">Are you 18 or older?</h1>
      <p>
        My House My Rules is a party game for adults. Cards include crude humor, sexual themes, and strong language,
        and players can import their own custom cards.
      </p>
      <div className="age-actions">
        <button
          type="button"
          onClick={() => {
            localStorage.setItem("mhmrAgeGate", "confirmed");
            onConfirm();
          }}
        >
          I'm 18 or older
        </button>
        <button
          className="ghost"
          type="button"
          onClick={() => {
            localStorage.setItem("mhmrAgeGate", "under18");
            setUnderage(true);
          }}
        >
          I'm under 18
        </button>
      </div>
      <p className="fine-print">
        By continuing you agree to the{" "}
        <button type="button" className="link-button" onClick={() => onOpenLegal("terms")}>Terms of Use</button> and{" "}
        <button type="button" className="link-button" onClick={() => onOpenLegal("privacy")}>Privacy Policy</button>.
      </p>
    </main>
  );
}
