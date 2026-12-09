// Opened by tapping a player's name: block them (hide their name for you) and, for the host, remove them.
export default function PlayerSheet({ player, isHost, isBlocked, isSelf, onBlock, onUnblock, onKick, onClose }) {
  if (!player) return null;
  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="Player options" onClick={onClose}>
      <div className="sheet" onClick={(event) => event.stopPropagation()}>
        <div className="sheet-head">
          <strong>{isBlocked ? "Blocked player" : player.name}</strong>
        </div>
        <div className="sheet-actions">
          {isSelf ? (
            <p className="sheet-label">That's you!</p>
          ) : (
            <>
              {isBlocked ? (
                <button type="button" className="secondary" onClick={() => { onUnblock(player); onClose(); }}>Unblock</button>
              ) : (
                <button type="button" className="secondary" onClick={() => { onBlock(player); onClose(); }}>
                  Block {isHost ? "and remove" : ""} player
                </button>
              )}
              {isHost && (
                <button type="button" onClick={() => { onKick(player); onClose(); }}>Remove from room</button>
              )}
              <p className="sheet-label">
                {isHost
                  ? "Removed players can't rejoin this room."
                  : "Blocking hides their name on your phone. Only the host can remove someone; you can always leave with Exit Game."}
              </p>
            </>
          )}
          <button type="button" className="ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
