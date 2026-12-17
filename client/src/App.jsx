import { useCallback, useEffect, useMemo, useState } from "react";
import { io } from "socket.io-client";
import AnswerCard from "./components/AnswerCard.jsx";
import AwayBanner from "./components/AwayBanner.jsx";
import Lobby from "./components/Lobby.jsx";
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

const SERVER_URL = import.meta.env.VITE_SERVER_URL || "http://localhost:3001";
const socket = io(SERVER_URL, {
  autoConnect: true,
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
    call("createRoom", { name });
  }

  function joinRoom() {
    if (!name.trim()) return setError("Enter a display name first.");
    if (joinCode.trim().length < 5) return setError("Enter the 5-character room code.");
    call("joinRoom", { name, roomCode: joinCode });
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
    call("submitCard", { cardIds: selectedCards });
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
  const connectionBanner = !connected && (everConnected ? (
    <div className="connection-banner" role="status">Connection lost. Reconnecting...</div>
  ) : showWake && (
    <div className="connection-banner waking" role="status">Connecting to the game server... it naps when nobody is playing, so the first connection can take up to a minute.</div>
  ));

  // Each screen starts at the top. The host scrolls down the lobby to reach Start Game,
  // and without this the game screen would open still scrolled down, hiding its header.
  const screenKey = room ? `${room.roomCode}:${room.phase}` : "landing";
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screenKey]);

  if (!room) {
    return (
      <main className="screen landing">
        {connectionBanner}
        <section className="brand-lockup">
          <p className="eyebrow">Adult party card game</p>
          <h1>My House My Rules</h1>
          <p>Play with friends in the same room or across tabs. Original cards, anonymous chaos, house rules.</p>
        </section>
        <section className="panel entry-panel">
          <label>
            Display name
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={24} placeholder="Your table name" />
          </label>
          <button type="button" onClick={createRoom}>Create Room</button>
          <div className="join-row">
            <input value={joinCode} onChange={(event) => setJoinCode(event.target.value.toUpperCase())} maxLength={5} placeholder="CODE" />
            <button type="button" onClick={joinRoom}>Join</button>
          </div>
          <p className="disclaimer">Some packs are made for adults. Keep it fun, consensual, and 18+ when After Dark is on.</p>
          {error && <p className="error">{error}</p>}
        </section>
      </main>
    );
  }

  if (room.phase === "waiting") {
    return (
      <>
        {connectionBanner}
        <WaitingRoom room={room} onExit={leaveGame} />
        {error && <div className="toast">{error}</div>}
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
          onImportPack={importCustomPack}
          onStart={() => call("startGame")}
          onHouseRule={() => call("activateHouseRule")}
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
          {isHost && room.phase === "playing" && !room.activeHouseRule && room.submittedCount === 0 && (
            <button className="exit-button" type="button" onClick={() => call("activateHouseRule")}>House Rule</button>
          )}
          {isHost && (room.phase === "playing" || room.phase === "judging") && (
            <button className="exit-button" type="button" onClick={endRound}>End Round</button>
          )}
        </div>
        <Scoreboard players={room.players} judgeId={judgeId} />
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
        <strong>{room.currentJudge?.name} is judge</strong>
      </section>
      <SubmissionStatus room={room} />
      {room.phase === "roundResult" && (
        <StealPanel room={room} playerId={playerId} onSteal={(victimId) => call("stealPoint", { victimId })} />
      )}

      <section className="table">
        <PromptCard prompt={room.currentPrompt} />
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
                    <AnswerCard key={card.id} card={card} />
                  ))}
                </div>
                {isJudge && <button type="button" onClick={() => call("pickWinner", { submissionId: submission.id })}>Pick winner</button>}
              </div>
            ))}
          </div>
        </section>
      )}

      {room.phase === "roundResult" && (
        <section className="result-panel">
          <p className="eyebrow">Round winner</p>
          <h2>{room.roundWinner?.playerName}</h2>
          <div className="submission-cards">
            {room.roundWinner?.submission.cards.map((card) => (
              <AnswerCard key={card.id} card={card} />
            ))}
          </div>
          {(isHost || isJudge) && room.roundWinner?.steal?.status !== "pending" && (
            <button type="button" onClick={() => call("nextRound")}>Next round</button>
          )}
        </section>
      )}

      <WinnerModal winner={room.winner} players={room.players} onNewGame={newGame} />
      {error && <div className="toast">{error}</div>}
    </main>
  );
}
