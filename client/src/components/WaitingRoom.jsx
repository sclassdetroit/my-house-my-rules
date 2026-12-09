import { useState } from "react";
import { copyText, shareInvite } from "../lib/native.js";
import { WEB_URL } from "../lib/config.js";
import PlayerList from "./PlayerList.jsx";
import RoomCode from "./RoomCode.jsx";
import RuleBanner from "./RuleBanner.jsx";

export function inviteFor(roomCode) {
  return {
    title: "My House My Rules",
    text: `Join my My House My Rules game! Room code: ${roomCode}`,
    url: `${WEB_URL}/?room=${roomCode}`
  };
}

export default function WaitingRoom({ room, onExit, nameOf, onPlayer, onAbout }) {
  const [copied, setCopied] = useState("");
  const online = room.players.filter((player) => player.connected).length;

  async function copyCode() {
    if (await copyText(room.roomCode)) {
      setCopied("code");
      setTimeout(() => setCopied(""), 2000);
    }
  }

  async function share() {
    const result = await shareInvite(inviteFor(room.roomCode));
    if (result === "copied") {
      setCopied("link");
      setTimeout(() => setCopied(""), 2000);
    }
  }

  return (
    <main className="screen lobby-screen waiting-screen">
      <div className="top-actions">
        <RoomCode code={room.roomCode} />
        <button className="exit-button" type="button" onClick={onExit}>Exit Game</button>
        {onAbout && <button className="exit-button icon-button" type="button" aria-label="About and safety" onClick={onAbout}>i</button>}
      </div>
      <section className="panel waiting-panel">
        <p className="eyebrow">Game started</p>
        <h1>Waiting for players...</h1>
        <p className="waiting-code-label">Share this code</p>
        <div className="waiting-code" aria-label="Room code">{room.roomCode}</div>
        <p className="waiting-hint">Round 1 starts automatically as soon as a second player joins. Friends can join any time, even after the game has started.</p>
        <div className="waiting-actions">
          <button type="button" onClick={copyCode}>{copied === "code" ? "Copied!" : "Copy code"}</button>
          <button className="secondary" type="button" onClick={share}>{copied === "link" ? "Copied!" : "Share invite"}</button>
        </div>
        <PlayerList players={room.players} nameOf={nameOf} onPlayer={onPlayer} />
        <p className="waiting-hint">{online} player{online === 1 ? "" : "s"} here</p>
      </section>
      <RuleBanner rule={room.pendingRule} label="HOUSE RULE FOR ROUND 1" />
    </main>
  );
}
