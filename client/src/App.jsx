import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import AboutSheet from "./components/AboutSheet.jsx";
import AgeGate from "./components/AgeGate.jsx";
import AnswerCard from "./components/AnswerCard.jsx";
import AwayBanner from "./components/AwayBanner.jsx";
import CardActionsSheet from "./components/CardActionsSheet.jsx";
import LegalViewer from "./components/LegalViewer.jsx";
import Lobby from "./components/Lobby.jsx";
import PacksStore from "./components/PacksStore.jsx";
import PlayerSheet from "./components/PlayerSheet.jsx";
import PromptCard from "./components/PromptCard.jsx";
import RoomCode from "./components/RoomCode.jsx";
import RuleBanner from "./components/RuleBanner.jsx";
import Scoreboard from "./components/Scoreboard.jsx";
import StealPanel from "./components/StealPanel.jsx";
import SubmissionStatus from "./components/SubmissionStatus.jsx";
import TimerBar from "./components/TimerBar.jsx";
import WaitingRoom from "./components/WaitingRoom.jsx";
import WarningModal from "./components/WarningModal.jsx";
import WinnerModal from "./components/WinnerModal.jsx";
import { SERVER_URL } from "./lib/config.js";
import { getDeviceId, haptics, initNative, isNative, setKeepAwake } from "./lib/native.js";
import { onPurchasesChanged, readOwned, storeAvailable } from "./lib/purchases.js";

const socket = io(SERVER_URL, {
  autoConnect: true,
  // In the iPhone app go straight to WebSockets (no long-polling warm-up).
  ...(isNative ? { transports: ["websocket", "polling"] } : {}),
  reconnection: true,
  // Retry quickly and never give up: the free host naps when idle and can take a minute to wake up.
  reconnectionDelay: 500,
  reconnectionDelayMax: 3000,
  timeout: 20000
});

export default function App() {
  const [name, setName] = useState("");
  const [joinCode, setJoinCode] = useState(() => (new URLSearchParams(window.location.search).get("room") || "").toUpperCase().slice(0, 5));
  const [room, setRoom] = useState(null);
  const [playerId, setPlayerId] = useState(localStorage.getItem("mhhrPlayerId"));
  const [selectedCards, setSelectedCards] = useState([]);
  const [error, setError] = useState("");
  const [showWarning, setShowWarning] = useState(false);
  const [pendingPacks, setPendingPacks] = useState(null);
  const [pendingWarningPack, setPendingWarningPack] = useState(null);
  const [connected, setConnected] = useState(socket.connected);
  const [everConnected, setEverConnected] = useState(socket.connected);
  const [showWake, setShowWake] = useState(false);
  const [clockOffset, setClockOffset] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [ageOk, setAgeOk] = useState(() => localStorage.getItem("mhmrAgeGate") === "confirmed");
  const [online, setOnline] = useState(true);
  const [showAbout, setShowAbout] = useState(false);
  const [legalPage, setLegalPage] = useState(null);
  const [cardMenu, setCardMenu] = useState(null);
  const [playerMenu, setPlayerMenu] = useState(null);
  const [hiddenCards, setHiddenCards] = useState(() => readList("mhmrHiddenCards"));
  const [blockedPlayers, setBlockedPlayers] = useState(() => readList("mhmrBlockedPlayers"));
  const [kickedMessage, setKickedMessage] = useState("");
  const [deviceId] = useState(getDeviceId);
  // In-app purchases: what this Apple ID owns, and the Packs store sheet.
  const [owned, setOwned] = useState({ packs: [], allAccess: false, allAccessExpiresAt: null, transactions: [] });
  const [storeOpen, setStoreOpen] = useState(false);
  const [storeHighlight, setStoreHighlight] = useState(null);
  const [storeCatalog, setStoreCatalog] = useState(null);
  const lastResultRef = useRef(null);

  const me = room?.players.find((player) => player.id === playerId);
  const judgeId = room?.currentJudge?.id;
  const isJudge = playerId && judgeId === playerId;
  const isHost = Boolean(me?.isHost);
  const myHand = me?.hand || [];
  const requiredCards = room?.activeHouseRule?.id === "submit_two" ? 2 : 1;
  const hasSubmitted = Boolean(room?.youSubmitted);
  // The server owns the clock; this is "now" as the server sees it, so timers match on every phone.
  const serverNow = now + clockOffset;
  const speedActive = room?.activeHouseRule?.id === "speed_round" && room?.phase === "playing" && Boolean(room?.roundDeadline);
  const secondsLeft = speedActive ? Math.max(0, Math.ceil((room.roundDeadline - serverNow) / 1000)) : 30;
  const judgeSecondsLeft = room?.judgeSkipAt ? Math.max(0, Math.ceil((room.judgeSkipAt - serverNow) / 1000)) : null;
  const ticking = speedActive || Boolean(room?.judgeSkipAt) || room?.roundWinner?.steal?.status === "pending";
  const hiddenSet = useMemo(() => new Set(hiddenCards), [hiddenCards]);
  const blockedSet = useMemo(() => new Set(blockedPlayers), [blockedPlayers]);
  const nameOf = useCallback((player) => (player && blockedSet.has(player.id) ? "Blocked player" : player?.name), [blockedSet]);
  const isHiddenCard = (card) => Boolean(card?.text) && hiddenSet.has(cardKey(card.text));
  const openCardMenu = (card) => () => setCardMenu(card);

  const refreshOwned = useCallback(async (known) => {
    if (!storeAvailable) return owned;
    try {
      const next = known || await readOwned();
      setOwned(next);
      return next;
    } catch {
      return null;
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!storeAvailable) return undefined;
    refreshOwned();
    return onPurchasesChanged(() => refreshOwned());
  }, [refreshOwned]);

  // Tell the game server what we own (signed StoreKit transactions) whenever we enter a room, reconnect, or buy something.
  // The server checks them with Apple's certificates; the host's purchases unlock packs for the whole room.
  const inRoomCode = room?.roomCode;
  useEffect(() => {
    if (!storeAvailable || !inRoomCode || !playerId || !connected) return;
    socket.emit("syncPurchases", { transactions: owned.transactions }, () => {});
  }, [inRoomCode, playerId, connected, owned.transactions]);

  function openStore(packId = null) {
    setStoreHighlight(packId);
    setStoreOpen(true);
    if (!room?.availablePacks && !storeCatalog) {
      fetch(`${SERVER_URL}/packs`).then((res) => res.json()).then(setStoreCatalog).catch(() => {});
    }
  }

  const applyRoom = useCallback((nextRoom) => {
    setClockOffset(nextRoom.serverNow ? nextRoom.serverNow - Date.now() : 0);
    setNow(Date.now());
    setRoom(nextRoom);
  }, []);

  useEffect(() => {
    const onRoom = (nextRoom) => {
      applyRoom(nextRoom);
      // Keep a card you have selected when other players' actions update the room.
      const hand = nextRoom.players.find((player) => player.id === nextRoom.you)?.hand || [];
      setSelectedCards((current) => current.filter((id) => hand.some((card) => card.id === id)));
      setError("");
    };
    socket.on("roomUpdated", onRoom);
    return () => socket.off("roomUpdated", onRoom);
  }, [applyRoom]);

  // Rejoin the saved room on page load AND every time the socket reconnects
  // (phone lost signal, switched apps, server restarted...).
  const rejoin = useCallback((probe = false) => {
    const savedRoomCode = localStorage.getItem("mhhrRoomCode");
    const savedPlayerId = localStorage.getItem("mhhrPlayerId");
    if (!savedRoomCode || !savedPlayerId) return;
    const handle = (response) => {
      if (response?.ok) {
        setPlayerId(savedPlayerId);
        applyRoom(response.room);
        return;
      }
      // The room is gone (server restarted or everyone left). Go back to the start screen.
      localStorage.removeItem("mhhrPlayerId");
      localStorage.removeItem("mhhrRoomCode");
      setPlayerId(null);
      setRoom(null);
      setSelectedCards([]);
      setError("Your last game has ended. Start or join a new one.");
    };
    const payload = { roomCode: savedRoomCode, playerId: savedPlayerId };
    if (!probe) {
      socket.emit("reconnectPlayer", payload, handle);
      return;
    }
    // Coming back from the background (iPhones silently kill sockets): if the server does not answer, reconnect.
    socket.timeout(4000).emit("reconnectPlayer", payload, (err, response) => {
      if (err) {
        socket.disconnect();
        socket.connect();
        return;
      }
      handle(response);
    });
  }, [applyRoom]);

  useEffect(() => {
    const onConnect = () => {
      setConnected(true);
      setEverConnected(true);
      rejoin();
    };
    const onDisconnect = () => setConnected(false);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    if (socket.connected) onConnect();
    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
  }, [rejoin]);

  // While offline: wake the (napping) server with plain HTTP pings and nudge the socket to retry.
  useEffect(() => {
    if (connected) {
      setShowWake(false);
      return undefined;
    }
    const waitTimer = setTimeout(() => setShowWake(true), 2000);
    const ping = setInterval(() => {
      fetch(`${SERVER_URL}/health`, { cache: "no-store" })
        .then((response) => { if (response.ok && !socket.connected) socket.connect(); })
        .catch(() => {});
    }, 4000);
    return () => {
      clearTimeout(waitTimer);
      clearInterval(ping);
    };
  }, [connected]);

  // Returning to the app (unlock the phone, switch back from another app, network comes back).
  useEffect(() => {
    const wake = () => {
      if (!socket.connected) socket.connect();
      else rejoin(true);
    };
    const onVisible = () => { if (document.visibilityState === "visible") wake(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", wake);
    window.addEventListener("online", wake);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", wake);
      window.removeEventListener("online", wake);
    };
  }, [rejoin]);

  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [ticking]);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(""), 4500);
    return () => clearTimeout(timer);
  }, [error]);

  // Native app setup: status bar, splash screen, keyboard, network, coming back from the background.
  useEffect(() => initNative({
    onResume: () => {
      if (!socket.connected) socket.connect();
      else rejoin(true);
    },
    onNetworkChange: (isOnline) => {
      setOnline(isOnline);
      if (isOnline && !socket.connected) socket.connect();
    }
  }), [rejoin]);

  // Keep the screen awake while you're in a room.
  useEffect(() => {
    setKeepAwake(Boolean(room));
    return undefined;
  }, [room]);

  // The host removed you from the room.
  useEffect(() => {
    const onKicked = () => {
      haptics.error();
      localStorage.removeItem("mhhrPlayerId");
      localStorage.removeItem("mhhrRoomCode");
      setPlayerId(null);
      setRoom(null);
      setSelectedCards([]);
      setKickedMessage("The host removed you from that room.");
    };
    socket.on("kicked", onKicked);
    return () => socket.off("kicked", onKicked);
  }, []);

  // Haptics when a round result or the game result comes in.
  useEffect(() => {
    if (!room) return;
    const key = room.phase === "gameOver" ? `game-${room.winner?.id}` : room.phase === "roundResult" ? `round-${room.roundNumber}` : null;
    if (!key || lastResultRef.current === key) return;
    lastResultRef.current = key;
    const iWon = room.phase === "gameOver" ? room.winner?.id === playerId : room.roundWinner?.playerId === playerId;
    if (iWon) haptics.success();
    else haptics.tap("light");
  }, [room, playerId]);

  const selectedPacks = room?.selectedPacks || ["main"];
  const judgeReminder = useMemo(() => {
    if (room?.activeHouseRule?.id === "worst_answer") return "Pick the worst answer.";
    if (room?.activeHouseRule?.id === "reverse_winner") return "Least funny wins this round.";
    return "Pick the winning answer.";
  }, [room?.activeHouseRule]);

  function call(event, payload = {}) {
    socket.emit(event, payload, (response) => {
      if (!response?.ok) setError(response?.error || "Something went sideways.");
      if (response?.ok && response.playerId) {
        setPlayerId(response.playerId);
        localStorage.setItem("mhhrPlayerId", response.playerId);
        localStorage.setItem("mhhrRoomCode", response.room.roomCode);
      }
      if (response?.ok && response.room) applyRoom(response.room);
    });
  }

  function createRoom() {
    if (!name.trim()) return setError("Enter a display name first.");
    setKickedMessage("");
    call("createRoom", { name, deviceId });
  }

  function joinRoom() {
    if (!name.trim()) return setError("Enter a display name first.");
    if (joinCode.trim().length < 5) return setError("Enter the 5-character room code.");
    setKickedMessage("");
    call("joinRoom", { name, roomCode: joinCode, deviceId });
  }

  function togglePack(pack) {
    const next = selectedPacks.includes(pack)
      ? selectedPacks.filter((item) => item !== pack)
      : [...selectedPacks, pack];
    const finalPacks = next.length ? next : ["main"];
    const packInfo = room?.availablePacks?.find((item) => item.id === pack);
    const warningPack = getWarningPack(pack, packInfo);
    const acceptedWarnings = JSON.parse(localStorage.getItem("mhhrAcceptedWarnings") || "{}");
    if (warningPack && finalPacks.includes(pack) && !selectedPacks.includes(pack) && !acceptedWarnings[warningPack.id]) {
      setPendingPacks(finalPacks);
      setPendingWarningPack(warningPack);
      setShowWarning(true);
      return;
    }
    call("selectPacks", { packs: finalPacks });
  }

  function acceptAfterDark() {
    if (pendingWarningPack?.id) {
      const acceptedWarnings = JSON.parse(localStorage.getItem("mhhrAcceptedWarnings") || "{}");
      localStorage.setItem("mhhrAcceptedWarnings", JSON.stringify({
        ...acceptedWarnings,
        [pendingWarningPack.id]: true
      }));
    }
    setShowWarning(false);
    call("selectPacks", { packs: pendingPacks || selectedPacks });
    setPendingWarningPack(null);
    setPendingPacks(null);
  }

  function getWarningPack(packId, packInfo) {
    if (packId === "afterdark") {
      return {
        id: "afterdark",
        title: "AFTER DARK IS 18+",
        message: "This pack is made for adults. Confirm everyone playing is 18 or older.",
        confirmLabel: "CONFIRM 18+"
      };
    }
    if (packInfo?.warning || packInfo?.premium) {
      return {
        id: packInfo.id,
        title: `${packInfo.name.toUpperCase()} IS 18+`,
        message: packInfo.warning || "This premium pack is intended for mature audiences only.",
        confirmLabel: packInfo.id === "filthysecrets" ? "ENTER THE CHAOS" : "CONFIRM 18+"
      };
    }
    return null;
  }

  function importCustomPack(packText) {
    call("importCustomPack", { packText });
  }

  function pickCard(cardId) {
    if (isJudge || room.phase !== "playing" || hasSubmitted) return;
    haptics.select();
    setSelectedCards((current) => {
      if (current.includes(cardId)) return current.filter((id) => id !== cardId);
      return [...current, cardId].slice(-requiredCards);
    });
  }

  function submit() {
    if (selectedCards.length !== requiredCards) {
      setError(`Select ${requiredCards} card${requiredCards > 1 ? "s" : ""}.`);
      return;
    }
    haptics.tap("medium");
    call("submitCard", { cardIds: selectedCards });
  }

  function pickWinner(submissionId) {
    haptics.tap("heavy");
    call("pickWinner", { submissionId });
  }

  function hideCard(card) {
    const next = Array.from(new Set([...hiddenCards, cardKey(card.text)])).slice(-500);
    setHiddenCards(next);
    localStorage.setItem("mhmrHiddenCards", JSON.stringify(next));
  }

  function reportCard(card, reason) {
    hideCard(card);
    haptics.warning();
    socket.emit("reportCard", { text: card.text, reason }, () => {});
  }

  function blockPlayer(player) {
    const next = Array.from(new Set([...blockedPlayers, player.id])).slice(-200);
    setBlockedPlayers(next);
    localStorage.setItem("mhmrBlockedPlayers", JSON.stringify(next));
    if (isHost && player.id !== playerId) call("kickPlayer", { playerId: player.id });
  }

  function unblockPlayer(player) {
    const next = blockedPlayers.filter((id) => id !== player.id);
    setBlockedPlayers(next);
    localStorage.setItem("mhmrBlockedPlayers", JSON.stringify(next));
  }

  function kickPlayer(player) {
    if (window.confirm(`Remove ${nameOf(player)} from the room? They won't be able to rejoin.`)) {
      call("kickPlayer", { playerId: player.id });
    }
  }

  function resetSafety() {
    setHiddenCards([]);
    setBlockedPlayers([]);
    localStorage.removeItem("mhmrHiddenCards");
    localStorage.removeItem("mhmrBlockedPlayers");
  }

  function endRound() {
    if (window.confirm("End this round with no winner? Everyone keeps their cards and a new prompt is dealt.")) {
      call("endRound");
    }
  }

  function newGame() {
    localStorage.removeItem("mhhrPlayerId");
    localStorage.removeItem("mhhrRoomCode");
    window.location.reload();
  }

  function leaveGame() {
    socket.emit("leaveRoom", {}, () => {
      localStorage.removeItem("mhhrPlayerId");
      localStorage.removeItem("mhhrRoomCode");
      setPlayerId(null);
      setRoom(null);
      setSelectedCards([]);
      setError("");
    });
  }

  // "Connection lost" only after we had a connection. Before the first connection, say what is going on.
  const connectionBanner = !online ? (
    <div className="connection-banner offline" role="status">You're offline. Check your Wi-Fi or cellular connection and we'll reconnect automatically.</div>
  ) : !connected && (everConnected ? (
    <div className="connection-banner" role="status">Connection lost. Reconnecting...</div>
  ) : showWake && (
    <div className="connection-banner waking" role="status">Connecting to the game server... it naps when nobody is playing, so the first connection can take up to a minute.</div>
  ));

  // Each screen starts at the top. The host scrolls down the lobby to reach Start Game,
  // and without this the game screen would open still scrolled down, hiding its header.
  // (Placed before the age-gate early return so the hook order never changes.)
  const screenKey = room ? `${room.roomCode}:${room.phase}` : "landing";
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screenKey]);

  const overlays = (
    <>
      <AboutSheet
        open={showAbout}
        onClose={() => setShowAbout(false)}
        onOpenLegal={setLegalPage}
        hiddenCount={hiddenCards.length}
        blockedCount={blockedPlayers.length}
        onResetSafety={resetSafety}
      />
      <CardActionsSheet
        key={cardMenu?.id || cardMenu?.text || "none"}
        card={cardMenu}
        isCustom={(room?.selectedPacks || []).some((pack) => pack.startsWith("custom-"))}
        onHide={hideCard}
        onReport={reportCard}
        onClose={() => setCardMenu(null)}
      />
      <PlayerSheet
        player={playerMenu}
        isHost={isHost}
        isSelf={playerMenu?.id === playerId}
        isBlocked={playerMenu ? blockedSet.has(playerMenu.id) : false}
        onBlock={blockPlayer}
        onUnblock={unblockPlayer}
        onKick={kickPlayer}
        onClose={() => setPlayerMenu(null)}
      />
      <PacksStore
        open={storeOpen}
        onClose={() => setStoreOpen(false)}
        packs={room?.availablePacks || storeCatalog || []}
        owned={owned}
        onOwned={refreshOwned}
        onOpenLegal={setLegalPage}
        highlightPack={storeHighlight}
      />
      <LegalViewer page={legalPage} onClose={() => setLegalPage(null)} />
    </>
  );

  if (!ageOk) {
    return (
      <>
        <AgeGate onConfirm={() => setAgeOk(true)} onOpenLegal={setLegalPage} />
        <LegalViewer page={legalPage} onClose={() => setLegalPage(null)} />
      </>
    );
  }

  if (!room) {
    return (
      <main className="screen landing">
        {connectionBanner}
        <section className="brand-lockup">
          <p className="eyebrow">Adult party card game</p>
          <h1>My House My Rules</h1>
          <p>Play with friends on your phones. Original cards, anonymous chaos, house rules.</p>
        </section>
        <section className="panel entry-panel">
          <label>
            Display name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={24}
              placeholder="Your table name"
              autoComplete="nickname"
              autoCorrect="off"
              enterKeyHint="done"
            />
          </label>
          <button type="button" onClick={createRoom}>Create Room</button>
          <div className="join-row">
            <input
              value={joinCode}
              onChange={(event) => setJoinCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
              onKeyDown={(event) => { if (event.key === "Enter") joinRoom(); }}
              maxLength={5}
              placeholder="CODE"
              aria-label="Room code"
              autoCapitalize="characters"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="go"
            />
            <button type="button" onClick={joinRoom}>Join</button>
          </div>
          <p className="disclaimer">Some packs are made for adults. Keep it fun, consensual, and 18+ when After Dark is on.</p>
          {kickedMessage && <p className="error">{kickedMessage}</p>}
          {error && <p className="error">{error}</p>}
        </section>
        {storeAvailable && <button type="button" className="secondary store-entry" onClick={() => openStore()}>Packs{owned.allAccess ? " · All Access ✓" : ""}</button>}
        <button type="button" className="link-button about-link" onClick={() => setShowAbout(true)}>About, safety &amp; privacy</button>
        {overlays}
      </main>
    );
  }

  if (room.phase === "waiting") {
    return (
      <>
        {connectionBanner}
        <WaitingRoom room={room} onExit={leaveGame} nameOf={nameOf} onPlayer={setPlayerMenu} onAbout={() => setShowAbout(true)} />
        {error && <div className="toast">{error}</div>}
        {overlays}
      </>
    );
  }

  if (room.phase === "lobby") {
    return (
      <>
        {connectionBanner}
        <Lobby
          room={room}
          isHost={isHost}
          selectedPacks={selectedPacks}
          onTogglePack={togglePack}
          onLockedPack={openStore}
          onOpenStore={storeAvailable || room.purchases?.enforced ? () => openStore() : null}
          onImportPack={importCustomPack}
          onStart={() => call("startGame")}
          onHouseRule={() => call("activateHouseRule")}
          onExit={leaveGame}
          onAbout={() => setShowAbout(true)}
          nameOf={nameOf}
          onPlayer={setPlayerMenu}
        />
        <WarningModal
          open={showWarning}
          title={pendingWarningPack?.title}
          message={pendingWarningPack?.message}
          confirmLabel={pendingWarningPack?.confirmLabel}
          onAccept={acceptAfterDark}
          onCancel={() => {
            setShowWarning(false);
            setPendingWarningPack(null);
            setPendingPacks(null);
          }}
        />
        {error && <div className="toast">{error}</div>}
        {overlays}
      </>
    );
  }

  return (
    <main className="game-shell">
      {connectionBanner}
      <header className="game-top">
        <div className="top-actions">
          <RoomCode code={room.roomCode} />
          <button className="exit-button" type="button" onClick={leaveGame}>Exit Game</button>
          <button className="exit-button icon-button" type="button" aria-label="About and safety" onClick={() => setShowAbout(true)}>i</button>
          {isHost && room.phase === "playing" && !room.activeHouseRule && room.submittedCount === 0 && (
            <button className="exit-button" type="button" onClick={() => call("activateHouseRule")}>House Rule</button>
          )}
          {isHost && (room.phase === "playing" || room.phase === "judging") && (
            <button className="exit-button" type="button" onClick={endRound}>End Round</button>
          )}
        </div>
        <Scoreboard players={room.players} judgeId={judgeId} nameOf={nameOf} onPlayer={setPlayerMenu} />
      </header>

      <RuleBanner rule={room.activeHouseRule} />
      <TimerBar active={speedActive} secondsLeft={secondsLeft} />
      {room.notice && <div className="notice-banner" role="status">{room.notice}</div>}
      <AwayBanner
        room={room}
        isHost={isHost}
        secondsLeft={judgeSecondsLeft}
        onSkipJudge={() => call("skipJudge")}
        onEndRound={endRound}
      />

      <section className="round-info">
        <span>Round {room.roundNumber}</span>
        <strong>{nameOf(room.players.find((player) => player.id === judgeId)) || room.currentJudge?.name} is judge</strong>
      </section>
      <SubmissionStatus room={room} />
      {room.phase === "roundResult" && (
        <StealPanel room={room} playerId={playerId} onSteal={(victimId) => call("stealPoint", { victimId })} />
      )}

      <section className="table">
        <PromptCard prompt={room.currentPrompt} onMenu={openCardMenu(room.currentPrompt)} hiddenByYou={isHiddenCard(room.currentPrompt)} />
      </section>

      {room.phase === "playing" && (
        <section className="hand-dock">
          {isJudge ? (
            <div className="judge-wait">You are judging. Let the room submit.</div>
          ) : me?.sitOut ? (
            <div className="judge-wait">You joined mid-round. You will be dealt in next round!</div>
          ) : (
            <>
              <div className="hand-scroll">
                {myHand.map((card) => (
                  <AnswerCard
                    key={card.id}
                    card={card}
                    selected={selectedCards.includes(card.id)}
                    onClick={() => pickCard(card.id)}
                    onMenu={openCardMenu(card)}
                    hiddenByYou={isHiddenCard(card)}
                  />
                ))}
              </div>
              <button type="button" className={hasSubmitted ? "submitted" : ""} disabled={hasSubmitted} onClick={submit}>
                {hasSubmitted ? "Submitted \u2713" : `Submit ${requiredCards > 1 ? "cards" : "card"}`}
              </button>
            </>
          )}
        </section>
      )}

      {room.phase === "judging" && (
        <section className="judge-panel">
          <p className="eyebrow">{isJudge ? judgeReminder : "Judge is choosing"}</p>
          <div className="submission-grid">
            {room.submissions.map((submission, index) => (
              <div className="submission" key={submission.id}>
                <span>Answer {index + 1}</span>
                <div className="submission-cards">
                  {submission.cards.map((card) => (
                    <AnswerCard key={card.id} card={card} onMenu={openCardMenu(card)} hiddenByYou={isHiddenCard(card)} />
                  ))}
                </div>
                {isJudge && <button type="button" onClick={() => pickWinner(submission.id)}>Pick winner</button>}
              </div>
            ))}
          </div>
        </section>
      )}

      {room.phase === "roundResult" && (
        <section className="result-panel">
          <p className="eyebrow">Round winner</p>
          <h2>{nameOf(room.players.find((player) => player.id === room.roundWinner?.playerId)) || room.roundWinner?.playerName}</h2>
          <div className="submission-cards">
            {room.roundWinner?.submission.cards.map((card) => (
              <AnswerCard key={card.id} card={card} onMenu={openCardMenu(card)} hiddenByYou={isHiddenCard(card)} />
            ))}
          </div>
          {(isHost || isJudge) && room.roundWinner?.steal?.status !== "pending" && (
            <button type="button" onClick={() => call("nextRound")}>Next round</button>
          )}
        </section>
      )}

      <WinnerModal winner={room.winner} players={room.players} nameOf={nameOf} onNewGame={newGame} />
      {error && <div className="toast">{error}</div>}
      {overlays}
    </main>
  );
}

function readList(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function cardKey(text) {
  return String(text || "").trim().toLowerCase();
}
