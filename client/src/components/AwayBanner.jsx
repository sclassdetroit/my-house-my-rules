export default function AwayBanner({ room, isHost, secondsLeft, onSkipJudge, onEndRound }) {
  const judge = room.currentJudge;
  if (!judge || judge.connected) return null;
  if (room.phase !== "playing" && room.phase !== "judging") return null;
  return (
    <section className="away-banner" role="status">
      <strong>{judge.name} (judge) is offline</strong>
      <span>
        {secondsLeft != null && secondsLeft > 0
          ? `Waiting for them to come back. A new judge is picked automatically in ${secondsLeft}s.`
          : "Picking a new judge..."}
      </span>
      {isHost && (
        <div className="away-actions">
          <button className="secondary" type="button" onClick={onSkipJudge}>Skip judge</button>
          <button className="ghost" type="button" onClick={onEndRound}>End round</button>
        </div>
      )}
    </section>
  );
}
