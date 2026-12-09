export default function WinnerModal({ winner, players, nameOf = (player) => player.name, onNewGame }) {
  if (!winner) return null;
  const winnerPlayer = players.find((player) => player.id === winner.id);
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal winner-modal">
        <p className="eyebrow">House Champion</p>
        <h2>{winnerPlayer ? nameOf(winnerPlayer) : winner.name} wins!</h2>
        <div className="final-scores">
          {players.map((player) => (
            <span key={player.id}>
              {nameOf(player)} <b>{player.score}</b>
            </span>
          ))}
        </div>
        <button type="button" onClick={onNewGame}>New game</button>
      </div>
    </div>
  );
}
