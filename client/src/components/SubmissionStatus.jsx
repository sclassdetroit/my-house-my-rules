export default function SubmissionStatus({ room }) {
  if (room.phase !== "playing" && room.phase !== "judging") return null;
  const submitted = new Set(room.submittedPlayerIds || []);
  const waiting = room.players.filter((player) => !player.sitOut && player.id !== room.currentJudge?.id && !submitted.has(player.id) && (player.connected || room.phase === "playing"));
  const names = waiting.map((player) => (player.connected ? player.name : `${player.name} (offline)`));
  const done = room.expectedCount > 0 && room.submittedCount >= room.expectedCount;
  return (
    <section className={`submission-status ${done ? "done" : ""}`} aria-live="polite">
      <strong>{room.submittedCount} of {room.expectedCount} submitted</strong>
      {names.length > 0 && <span>Waiting on {names.join(", ")}</span>}
    </section>
  );
}
