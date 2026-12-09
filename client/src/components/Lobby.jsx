import { useState } from "react";
import { isNative, shareInvite } from "../lib/native.js";
import PlayerList from "./PlayerList.jsx";
import RoomCode from "./RoomCode.jsx";
import RuleBanner from "./RuleBanner.jsx";
import { inviteFor } from "./WaitingRoom.jsx";

export default function Lobby({
  room,
  isHost,
  selectedPacks,
  onTogglePack,
  onLockedPack,
  onOpenStore,
  onImportPack,
  onStart,
  onHouseRule,
  onExit,
  onAbout,
  nameOf,
  onPlayer
}) {
  const [packText, setPackText] = useState("");
  const [showImporter, setShowImporter] = useState(false);
  const packs = room.availablePacks || [
    { id: "main", name: "Main Pack" },
    { id: "afterdark", name: "After Dark Pack" },
    { id: "couples", name: "Couples Pack" }
  ];

  function importPack() {
    onImportPack(packText);
    setPackText("");
    setShowImporter(false);
  }

  return (
    <main className={`screen lobby-screen ${isHost ? "has-host-bar" : ""}`}>
      <div className="top-actions lobby-top">
        <RoomCode code={room.roomCode} />
        <button className="exit-button" type="button" onClick={() => shareInvite(inviteFor(room.roomCode))}>Invite</button>
        {onExit && <button className="exit-button" type="button" onClick={onExit}>Exit</button>}
        {onAbout && <button className="exit-button icon-button" type="button" aria-label="About and safety" onClick={onAbout}>i</button>}
      </div>
      <section className="panel lobby-panel">
        <p className="eyebrow">Lobby</p>
        <h1>My House My Rules</h1>
        {room.players.length < 2 && (
          <p className="lobby-hint">Just you so far. Share code <strong>{room.roomCode}</strong>, or start now and wait for friends. They can join any time, even after you start.</p>
        )}
        <PlayerList players={room.players} nameOf={nameOf} onPlayer={onPlayer} />
        {!isHost && <p className="lobby-hint">Waiting for the host to pick packs and start the game...</p>}
      </section>
      <RuleBanner rule={room.pendingRule} label="HOUSE RULE FOR ROUND 1" />
      {isHost && (
        <section className="host-controls">
          <p className="eyebrow">Card packs</p>
          <div className="pack-grid">
            {packs.map((pack) => pack.locked ? (
              // Not owned by the host (only when the server enforces purchases): tap opens the Packs store.
              <button type="button" className="toggle locked-toggle" key={pack.id} onClick={() => onLockedPack?.(pack.id)} aria-label={`${pack.name} is locked. Open the Packs store.`}>
                <span className="lock-icon" aria-hidden="true">🔒</span>
                <span>
                  {pack.name}
                  {(pack.warning || pack.premium) && <small> 18+</small>}
                  <em>{pack.blackCards} black / {pack.whiteCards} white</em>
                  <small className="unlock-note">{isNative ? "Tap to unlock" : "Unlocks in the iPhone app"}</small>
                </span>
              </button>
            ) : (
              <label className={`toggle ${pack.custom ? "premium-toggle" : ""}`} key={pack.id}>
                <input
                  type="checkbox"
                  checked={selectedPacks.includes(pack.id)}
                  onChange={() => onTogglePack(pack.id)}
                />
                <span>
                  {pack.name}
                  {pack.custom && <small> IMPORTED</small>}
                  {(pack.warning || pack.premium) && <small> 18+</small>}
                  <em>{pack.blackCards} black / {pack.whiteCards} white</em>
                </span>
              </label>
            ))}
          </div>
          {onOpenStore && (
            <button className="secondary" type="button" onClick={onOpenStore}>Packs Store</button>
          )}
          <button className="secondary" type="button" onClick={() => setShowImporter((value) => !value)}>
            Import Custom Pack
          </button>
          {showImporter && (
            <div className="importer">
              <textarea
                value={packText}
                onChange={(event) => setPackText(event.target.value)}
                placeholder={"PACK NAME: Filthy Secrets Pack\nWARNING: 18+ ADULT CONTENT\n\nBLACK CARDS:\nYour prompt card here ____.\nAnother prompt here ____.\n\nWHITE CARDS:\nYour answer card here\nAnother answer card here"}
              />
              <p>Paste your private card list here. Use BLACK CARDS: and WHITE CARDS: headings, or paste JSON with name, warning, blackCards, and whiteCards.</p>
              <p className="fine-print">You're responsible for cards you import. No hate, harassment, threats, or content involving minors. Players can report any card, which removes it from the game.</p>
              <button type="button" onClick={importPack} disabled={!packText.trim()}>Add Pack To Room</button>
            </div>
          )}
          <button className="secondary" type="button" onClick={onHouseRule}>{room.pendingRule ? "Re-roll House Rule" : "My House Rule"}</button>
        </section>
      )}
      {isHost && (
        <div className="host-start-bar">
          <button type="button" onClick={onStart}>Start Game</button>
        </div>
      )}
    </main>
  );
}
