import { useState } from "react";
import RoomCode from "./RoomCode.jsx";
import RuleBanner from "./RuleBanner.jsx";

export default function WaitingRoom({ room, onExit }) {
  const [copied, setCopied] = useState("");
  const inviteLink = `${window.location.origin}/?room=${room.roomCode}`;
  const online = room.players.filter((player) => player.connected).length;

  async function copy(text, label) {
    try {
      if (navigator.share && label === "link") {
        await navigator.share({ title: "My House My Rules", text: `Join my game! Code: ${room.roomCode}`, url: inviteLink });
        return;
      }
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      setCopied("");
    }
  }

  return (
    <main className="screen lobby-screen waiting-screen">
      <div className="top-actions">
        <RoomCode code={room.roomCode} />
        <button className="exit-button" type="button" onClick={onExit}>Exit Game</button>
      </div>
      <section className="panel waiting-panel">
        <p className="eyebrow">Game started</p>
        <h1>Waiting for players...</h1>
        <p className="waiting-code-label">Share this code</p>
        <div className="waiting-code" aria-label="Room code">{room.roomCode}</div>
        <p className="waiting-hint">Round 1 starts automatically as soon as a second player joins. Friends can join any time, even after the game has started.</p>
        <div className="waiting-actions">
          <button type="button" onClick={() => copy(room.roomCode, "code")}>{copied === "code" ? "Copied!" : "Copy code"}</button>
          <button className="secondary" type="button" onClick={() => copy(inviteLink, "link")}>{copied === "link" ? "Copied!" : "Share invite link"}</button>
        </div>
        <div className="player-list">
          {room.players.map((player) => (
            <div className="player-row" key={player.id}>
              <span className={`dot ${player.connected ? "online" : "offline"}`} />
              <strong>{player.name}</strong>
              {player.isHost && <small>HOST</small>}
            </div>
          ))}
        </div>
        <p className="waiting-hint">{online} player{online === 1 ? "" : "s"} here</p>
      </section>
      <RuleBanner rule={room.pendingRule} label="HOUSE RULE FOR ROUND 1" />
    </main>
  );
}
