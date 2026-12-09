// Player rows used in the lobby and the waiting room. Tap a row for block / remove.
export default function PlayerList({ players, nameOf = (player) => player.name, onPlayer }) {
  return (
    <div className="player-list">
      {players.map((player) => (
        <button type="button" className="player-row" key={player.id} onClick={onPlayer ? () => onPlayer(player) : undefined}>
          <span className={`dot ${player.connected ? "online" : "offline"}`} />
          <strong>{nameOf(player)}</strong>
          {player.isHost && <small>HOST</small>}
          {onPlayer && <span className="row-more" aria-hidden="true">•••</span>}
        </button>
      ))}
    </div>
  );
}
