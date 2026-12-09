export default function StealPanel({ room, playerId, onSteal }) {
  const winner = room.roundWinner;
  const steal = winner?.steal;
  if (!steal) return null;

  if (steal.status === "pending") {
    const candidates = room.players.filter((player) => steal.candidateIds.includes(player.id));
    if (winner.playerId === playerId) {
      return (
        <section className="steal-panel">
          <strong>STEAL A POINT</strong>
          <span>You won! Pick who to steal 1 point from.</span>
          <div className="steal-options">
            {candidates.map((player) => (
              <button key={player.id} type="button" onClick={() => onSteal(player.id)}>
                {player.name} <b>{player.score}</b>
              </button>
            ))}
          </div>
        </section>
      );
    }
    return (
      <section className="steal-panel">
        <strong>STEAL A POINT</strong>
        <span>{winner.playerName} is choosing who to steal from...</span>
      </section>
    );
  }

  return (
    <section className="steal-panel">
      <strong>STEAL A POINT</strong>
      <span>{steal.message}</span>
    </section>
  );
}
