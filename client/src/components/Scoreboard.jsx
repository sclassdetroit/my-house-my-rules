export default function Scoreboard({ players = [], judgeId, nameOf = (player) => player.name, onPlayer }) {
  return (
    <section className="scoreboard" aria-label="Scoreboard">
      {players.map((player) => (
        <button
          type="button"
          className={`score-pill ${player.id === judgeId ? "judge" : ""}`}
          key={player.id}
          onClick={onPlayer ? () => onPlayer(player) : undefined}
          aria-label={`${nameOf(player)}, ${player.score} points. Player options`}
        >
          <span className={`dot ${player.connected ? "online" : "offline"}`} />
          <strong>{nameOf(player)}</strong>
          <b>{player.score}</b>
          {player.isHost && <small>HOST</small>}
          {player.id === judgeId && <small>JUDGE</small>}
        </button>
      ))}
    </section>
  );
}
