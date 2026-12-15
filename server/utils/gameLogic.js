import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isPackLockedForRoom, productIdForPack, purchaseSummaryForRoom } from "./purchases.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cardsDir = path.join(__dirname, "..", "cards");

const HAND_SIZE = 7;
const SPEED_ROUND_MS = 30 * 1000;
// How long a judge can be offline before the game moves on without them.
export const JUDGE_GRACE_MS = Number(process.env.JUDGE_GRACE_MS) || 45 * 1000;
// How long the round winner has to choose who to steal from before one is picked for them.
const STEAL_PICK_MS = Number(process.env.STEAL_PICK_MS) || 20 * 1000;

export const PACKS = {

  main: readJson("main.json"),
afterdark: readJson("afterdark.json"),
couples: readJson("couples.json"),
filthysecrets: readJson("filthysecrets.json"),
groupchatleaked: readJson("groupchatleaked.json"),
familyreunion: readJson("familyreunion.json"),
clockedin: readJson("clockedin.json"),
freakyfriday: readJson("freakyfriday.json")
};

export const HOUSE_RULES = readJson("houserules.json").houseRules;

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(cardsDir, file), "utf8"));
}

export function makeRoomCode(existingCodes) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  do {
    code = Array.from({ length: 5 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  } while (existingCodes.has(code));
  return code;
}

export function makePlayer({ id, socketId, name, isHost = false, deviceId = null }) {
  return {
    id,
    socketId,
    // Random per-install id from the client, used only so a removed player can't rejoin the same room.
    deviceId: deviceId ? String(deviceId).slice(0, 64) : null,
    name: String(name || "Player").trim().slice(0, 24) || "Player",
    score: 0,
    hand: [],
    isHost,
    connected: true,
    // True for someone who joined mid-round: they sit out until the next round starts.
    sitOut: false
  };
}

export function createRoom({ roomCode, host }) {
  return {
    roomCode,
    hostId: host.id,
    players: [host],
    selectedPacks: ["main"],
    customPacks: [],
    blackDeck: [],
    whiteDeck: [],
    discardPile: [],
    currentPrompt: null,
    currentJudgeIndex: 0,
    submissions: [],
    roundNumber: 0,
    activeHouseRule: null,
    pendingRule: null,
    roundDeadline: null,
    stealDeadline: null,
    notice: null,
    phase: "lobby",
    winner: null,
    roundWinner: null,
    targetScore: 7,
    emptySince: null,
    // Safety: players the host removed, and card texts that someone reported (removed for this room).
    bannedPlayerIds: [],
    bannedDeviceIds: [],
    bannedCards: []
  };
}

export function publicRoom(room, viewerId = null) {
  const judge = getJudge(room);
  const revealed = room.phase === "roundResult" || room.phase === "gameOver";
  const showSubmissions = revealed || room.phase === "judging";
  const submittedIds = new Set(room.submissions.map((submission) => submission.playerId));
  const roundPlayers = room.players.filter((player) => player.id !== judge?.id && !player.sitOut && (player.connected || submittedIds.has(player.id)));
  const inRound = room.phase === "playing" || room.phase === "judging";
  return {
    ...room,
    blackDeck: undefined,
    whiteDeck: undefined,
    discardPile: undefined,
    bannedPlayerIds: undefined,
    bannedDeviceIds: undefined,
    bannedCards: undefined,
    availablePacks: getAvailablePacks(room),
    purchases: purchaseSummaryForRoom(room),
    players: room.players.map((player) => ({
      ...player,
      socketId: undefined,
      deviceId: undefined,
      disconnectedAt: undefined,
      entitlements: undefined,
      hand: player.id === viewerId ? player.hand : []
    })),
    // Answers stay hidden until the judge is reading them, and anonymous until the round result.
    submissions: showSubmissions
      ? room.submissions.map((submission) => ({
          ...submission,
          playerId: revealed ? submission.playerId : undefined,
          playerName: revealed ? submission.playerName : undefined
        }))
      : [],
    // Who has played a card (not what they played), so everyone can see who the table is waiting on.
    submittedPlayerIds: inRound ? room.players.filter((player) => submittedIds.has(player.id)).map((player) => player.id) : [],
    submittedCount: inRound ? submittedIds.size : 0,
    expectedCount: inRound ? roundPlayers.length : 0,
    youSubmitted: Boolean(viewerId) && submittedIds.has(viewerId),
    currentJudge: judge ? { id: judge.id, name: judge.name, connected: judge.connected } : null,
    judgeSkipAt: inRound && judge && !judge.connected && judge.disconnectedAt ? judge.disconnectedAt + JUDGE_GRACE_MS : null,
    serverNow: Date.now(),
    you: viewerId
  };
}

export function getJudge(room) {
  if (!room.players.length) return null;
  return room.players[room.currentJudgeIndex % room.players.length];
}

export function startGame(room) {
  pruneLockedPacks(room);
  buildDecks(room);
  room.players.forEach((player) => {
    player.score = 0;
    player.sitOut = false;
    player.hand = draw(room, HAND_SIZE);
  });
  room.roundNumber = 0;
  room.winner = null;
  room.currentPrompt = null;
  room.submissions = [];
  if (onlinePlayers(room).length < 2) {
    // A solo host can start and wait in the room; round 1 begins when a second player arrives.
    room.phase = "waiting";
    return;
  }
  beginFirstRound(room);
}

function onlinePlayers(room) {
  return room.players.filter((player) => player.connected);
}

function beginFirstRound(room) {
  const firstOnline = room.players.findIndex((player) => player.connected);
  room.currentJudgeIndex = firstOnline >= 0 ? firstOnline : 0;
  // A house rule picked in the lobby applies to the first round.
  room.activeHouseRule = room.pendingRule;
  room.pendingRule = null;
  nextRound(room);
}

// Called whenever someone joins or comes back: starts round 1 once there are 2+ players online.
export function maybeStartWaitingRound(room) {
  if (room.phase !== "waiting" || onlinePlayers(room).length < 2) return false;
  beginFirstRound(room);
  return true;
}

// Joining a game that is already running. Returns the new player's hand size for tests/logging.
export function addLatePlayer(room, player) {
  if (room.phase === "gameOver") throw new Error("That game just ended. Ask the host to start a new one.");
  room.players.push(player);
  if (room.phase === "lobby") return;
  player.hand = draw(room, HAND_SIZE);
  // In a live round they wait for the next one; while the game is waiting for a 2nd player they simply play.
  player.sitOut = room.phase === "playing" || room.phase === "judging" || room.phase === "roundResult";
  maybeStartWaitingRound(room);
}

export function buildDecks(room) {
  const packs = room.selectedPacks.length ? room.selectedPacks : ["main"];
  const availablePacks = getPackMap(room);
  const banned = bannedSet(room);
  const whiteCards = packs.flatMap((pack) => availablePacks[pack]?.whiteCards || []).filter((text) => !banned.has(cardKey(text)));
  const blackDeck = makeBlackDeck(room);
  console.log("[packs] selected", packs.join(", "));
  console.log("[packs] card counts", { blackCards: blackDeck.length, whiteCards: whiteCards.length });
  if (!blackDeck.length || !whiteCards.length) {
    throw new Error("Selected packs need at least 1 black card and 1 white card. Add cards to the pack file or select another pack.");
  }
  room.blackDeck = blackDeck;
  room.whiteDeck = shuffle(whiteCards.map((text, index) => ({ id: `w-${index}-${hash(text)}`, text })));
  room.discardPile = [];
  console.log("[packs] shuffle complete", { blackDeck: room.blackDeck.length, whiteDeck: room.whiteDeck.length });
}

export function getPackMap(room) {
  return {
    ...PACKS,
    ...Object.fromEntries((room.customPacks || []).map((pack) => [pack.id, pack]))
  };
}

export function getAvailablePacks(room) {
  return Object.entries(getPackMap(room)).map(([id, pack]) => ({
    id,
    name: pack.name,
    warning: pack.warning || null,
    premium: Boolean(pack.premium),
    custom: Boolean(pack.custom),
    // In-app purchases: locked means the host doesn't own it (only when ENFORCE_PURCHASES is on).
    productId: pack.custom ? null : productIdForPack(id),
    locked: isPackLocked(room, id),
    blackCards: pack.blackCards.length,
    whiteCards: pack.whiteCards.length
  }));
}

function isPackLocked(room, packId) {
  const pack = getPackMap(room)[packId];
  return isPackLockedForRoom(room, packId, { isBuiltIn: Boolean(PACKS[packId]) && !pack?.custom });
}

// Host picks packs in the lobby. Unknown ids are ignored; locked (not purchased) packs are refused.
export function selectRoomPacks(room, packs) {
  const availablePacks = getPackMap(room);
  const valid = Array.isArray(packs) ? Array.from(new Set(packs.filter((pack) => availablePacks[pack]))) : ["main"];
  const locked = valid.filter((pack) => isPackLocked(room, pack));
  if (locked.length) {
    const names = locked.map((pack) => availablePacks[pack].name).join(", ");
    throw new Error(`${names} ${locked.length === 1 ? "is" : "are"} locked. Unlock packs in the Packs store in the iPhone app.`);
  }
  room.selectedPacks = valid.length ? valid : ["main"];
  return room.selectedPacks;
}

// Drops packs the current host can't use (for example the host changed or a subscription ran out before the game started).
export function pruneLockedPacks(room) {
  const kept = room.selectedPacks.filter((pack) => !isPackLocked(room, pack));
  room.selectedPacks = kept.length ? kept : ["main"];
  return room.selectedPacks;
}

export function addCustomPack(room, input) {
  const pack = normalizeCustomPack(input);
  const id = `custom-${hash(pack.name)}-${Date.now().toString(36)}`;
  const savedPack = {
    ...pack,
    id,
    custom: true,
    premium: true
  };
  room.customPacks.push(savedPack);
  room.selectedPacks = Array.from(new Set([...room.selectedPacks, id]));
  console.log("[packs] custom pack loaded", {
    id,
    name: savedPack.name,
    blackCards: savedPack.blackCards.length,
    whiteCards: savedPack.whiteCards.length
  });
  return savedPack;
}

export function activateHouseRule(room) {
  const rule = HOUSE_RULES[Math.floor(Math.random() * HOUSE_RULES.length)];
  if (room.phase === "lobby") {
    // Stored for round 1 of the game (the host can re-roll until they start).
    room.pendingRule = rule;
    return rule;
  }
  if (room.phase !== "playing") throw new Error("House rules can be picked in the lobby or while players are choosing cards.");
  if (room.activeHouseRule) throw new Error("A house rule is already in play this round.");
  if (room.submissions.length) throw new Error("Too late, someone already played a card this round.");
  room.activeHouseRule = rule;
  if (rule.id === "speed_round") room.roundDeadline = Date.now() + SPEED_ROUND_MS;
  return rule;
}

export function submitCards(room, playerId, cardIds) {
  const judge = getJudge(room);
  const player = room.players.find((p) => p.id === playerId);
  if (!player || judge?.id === playerId || room.phase !== "playing") {
    throw new Error("You cannot submit right now.");
  }
  if (player.sitOut) {
    throw new Error("You joined mid-round. You will play from the next round.");
  }
  if (room.roundDeadline && Date.now() > room.roundDeadline + 750) {
    throw new Error("Time's up for this round!");
  }
  if (room.submissions.some((submission) => submission.playerId === playerId)) {
    throw new Error("You already submitted this round.");
  }

  const required = room.activeHouseRule?.id === "submit_two" ? 2 : 1;
  const ids = Array.isArray(cardIds) ? cardIds : [cardIds];
  if (ids.length !== required || new Set(ids).size !== ids.length) {
    throw new Error(`Select ${required} card${required > 1 ? "s" : ""}.`);
  }

  const selected = ids.map((id) => player.hand.find((card) => card.id === id));
  if (selected.some((card) => !card)) {
    throw new Error("That card is not in your hand.");
  }

  player.hand = player.hand.filter((card) => !ids.includes(card.id));
  room.submissions.push({
    id: `s-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    playerId,
    playerName: player.name,
    cards: selected
  });

  checkSubmissionsComplete(room);
}

export function pickWinner(room, submissionId) {
  if (room.phase !== "judging") {
    throw new Error("Winner can only be picked while judging.");
  }
  const submission = room.submissions.find((item) => item.id === submissionId);
  if (!submission) throw new Error("Submission not found.");

  const player = room.players.find((p) => p.id === submission.playerId);
  if (!player) throw new Error("Winning player not found.");

  const points = room.activeHouseRule?.id === "double_points" ? 2 : 1;
  player.score += points;

  room.roundWinner = {
    playerId: player.id,
    playerName: player.name,
    submission,
    pointsAwarded: points,
    steal: null
  };
  room.phase = "roundResult";
  room.roundDeadline = null;

  if (room.activeHouseRule?.id === "steal_point") {
    // Steal a Point: the winner picks who to rob. Nobody else having points is a valid outcome.
    const candidates = room.players.filter((p) => p.id !== player.id && p.score > 0);
    if (!candidates.length) {
      room.roundWinner.steal = {
        status: "none",
        message: "Nobody else has any points yet, so there was nothing to steal."
      };
    } else if (candidates.length === 1) {
      applySteal(room, player, candidates[0]);
    } else {
      room.roundWinner.steal = { status: "pending", candidateIds: candidates.map((p) => p.id) };
      room.stealDeadline = Date.now() + STEAL_PICK_MS;
      return;
    }
  }
  checkForGameWinner(room);
}

export function stealPoint(room, playerId, victimId) {
  const steal = room.roundWinner?.steal;
  if (room.phase !== "roundResult" || steal?.status !== "pending") throw new Error("There is nothing to steal right now.");
  if (room.roundWinner.playerId !== playerId) throw new Error("Only the round winner can steal a point.");
  if (!steal.candidateIds.includes(victimId)) throw new Error("Pick a player who has points to steal.");
  const thief = room.players.find((p) => p.id === playerId);
  const victim = room.players.find((p) => p.id === victimId);
  if (!thief || !victim || victim.score < 1) throw new Error("That player has no points to steal.");
  applySteal(room, thief, victim);
  checkForGameWinner(room);
}

function applySteal(room, thief, victim) {
  victim.score -= 1;
  thief.score += 1;
  room.stealDeadline = null;
  room.roundWinner.steal = {
    status: "stolen",
    victimId: victim.id,
    victimName: victim.name,
    message: `${thief.name} stole 1 point from ${victim.name}.`
  };
}

function checkForGameWinner(room) {
  const player = room.players.find((p) => p.id === room.roundWinner?.playerId);
  if (player && player.score >= room.targetScore) {
    room.winner = { id: player.id, name: player.name, score: player.score };
    room.phase = "gameOver";
  }
}

export function nextRound(room) {
  refillHands(room);
  beginRound(room);
}

export function advanceAfterResult(room) {
  if (room.roundWinner?.steal?.status === "pending") {
    throw new Error("Waiting for the winner to choose who to steal from.");
  }
  const previousRule = room.activeHouseRule;
  const winner = room.players.find((player) => player.id === room.roundWinner?.playerId);
  room.discardPile.push(...room.submissions.flatMap((submission) => submission.cards));
  refillHands(room);
  if (previousRule?.id === "winner_judge" && winner?.connected) {
    room.currentJudgeIndex = room.players.indexOf(winner);
  } else {
    room.currentJudgeIndex = nextConnectedJudgeIndex(room);
  }
  room.activeHouseRule = null;
  beginRound(room);
}

export function refillHands(room) {
  room.players.forEach((player) => {
    while (player.hand.length < HAND_SIZE) {
      const [card] = draw(room, 1);
      if (!card) break;
      player.hand.push(card);
    }
  });
}

export function handleDisconnect(room, socketId) {
  const player = room.players.find((p) => p.socketId === socketId);
  if (!player) return null;
  player.connected = false;
  player.socketId = null;
  player.disconnectedAt = Date.now();
  if (room.hostId === player.id) transferHost(room);
  room.emptySince = room.players.some((p) => p.connected) ? null : Date.now();
  // Someone who drops mid-round should not hold up everybody else.
  checkSubmissionsComplete(room);
  return player;
}

export function reconnectPlayer(room, { playerId, socketId }) {
  const player = room.players.find((p) => p.id === playerId);
  if (!player) return null;
  player.socketId = socketId;
  player.connected = true;
  player.disconnectedAt = null;
  room.emptySince = null;
  if (!room.players.some((p) => p.id === room.hostId && p.connected)) transferHost(room);
  return player;
}

export function transferHost(room) {
  const nextHost = room.players.find((p) => p.connected);
  room.players.forEach((p) => {
    p.isHost = nextHost?.id === p.id;
  });
  room.hostId = nextHost?.id || room.hostId;
}

function draw(room, count) {
  if (room.whiteDeck.length < count) {
    room.whiteDeck = shuffle([...room.whiteDeck, ...room.discardPile]);
    room.discardPile = [];
  }
  return room.whiteDeck.splice(0, count);
}

function normalizeCustomPack(input) {
  const pack = typeof input === "string" ? parsePackText(input) : input;
  const name = String(pack?.name || "Custom Pack").trim().slice(0, 60) || "Custom Pack";
  const warning = String(pack?.warning || "18+ ADULT CONTENT").trim().slice(0, 120);
  const blackCards = cleanCards(pack?.blackCards);
  const whiteCards = cleanCards(pack?.whiteCards);

  if (!blackCards.length) throw new Error("Custom pack needs at least 1 black card.");
  if (!whiteCards.length) throw new Error("Custom pack needs at least 1 white card.");

  return { name, warning, blackCards, whiteCards };
}

function parsePackText(text) {
  const source = String(text || "").replace(/\r\n/g, "\n");
  try {
    return JSON.parse(source);
  } catch {
    const blackMatch = source.match(/BLACK CARDS:\s*([\s\S]*?)(?:WHITE CARDS:|$)/i);
    const whiteMatch = source.match(/WHITE CARDS:\s*([\s\S]*)/i);
    return {
      name: source.match(/PACK NAME:\s*(.+)/i)?.[1]?.trim() || "Custom Pack",
      warning: source.match(/WARNING:\s*(.+)/i)?.[1]?.trim() || "18+ ADULT CONTENT",
      blackCards: splitLines(blackMatch?.[1] || ""),
      whiteCards: splitLines(whiteMatch?.[1] || "")
    };
  }
}

function cleanCards(cards) {
  if (!Array.isArray(cards)) return [];
  return cards
    .map((card) => String(card || "").trim())
    .filter(Boolean)
    .slice(0, 500);
}

function splitLines(value) {
  return String(value || "")
    .split("\n")
    .map((line) => line.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter(Boolean);
}

function nextConnectedJudgeIndex(room) {
  if (!room.players.length) return 0;
  for (let offset = 1; offset <= room.players.length; offset += 1) {
    const index = (room.currentJudgeIndex + offset) % room.players.length;
    if (room.players[index]?.connected && !room.players[index]?.sitOut) return index;
  }
  return room.currentJudgeIndex;
}

function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function hash(value) {
  let output = 0;
  for (let i = 0; i < value.length; i += 1) {
    output = (output << 5) - output + value.charCodeAt(i);
    output |= 0;
  }
  return Math.abs(output).toString(36);
}

export function leaveLobby(room, playerId) {
  room.players = room.players.filter((player) => player.id !== playerId);
  if (room.hostId === playerId) transferHost(room);
  room.emptySince = room.players.some((p) => p.connected) ? null : Date.now();
}

function beginRound(room) {
  room.currentPrompt = drawPrompt(room);
  room.submissions = [];
  room.roundWinner = null;
  room.stealDeadline = null;
  room.notice = null;
  room.players.forEach((player) => { player.sitOut = false; });
  room.roundNumber += 1;
  room.phase = "playing";
  room.roundDeadline = room.activeHouseRule?.id === "speed_round" ? Date.now() + SPEED_ROUND_MS : null;
}

function makeBlackDeck(room) {
  const packs = room.selectedPacks.length ? room.selectedPacks : ["main"];
  const availablePacks = getPackMap(room);
  const banned = bannedSet(room);
  const blackCards = packs.flatMap((pack) => availablePacks[pack]?.blackCards || []).filter((text) => !banned.has(cardKey(text)));
  return shuffle(blackCards.map((text, index) => ({ id: `b-${index}-${hash(text)}`, text })));
}

function drawPrompt(room) {
  // Reshuffle only the prompt deck when it runs dry, so nobody's hand gets duplicated cards.
  if (!room.blackDeck.length) room.blackDeck = makeBlackDeck(room);
  return room.blackDeck.pop();
}

function submittedIdSet(room) {
  return new Set(room.submissions.map((submission) => submission.playerId));
}

// Players the table is still waiting on: online, not the judge, no card played yet.
function pendingPlayers(room) {
  const judge = getJudge(room);
  const submitted = submittedIdSet(room);
  return room.players.filter((player) => player.connected && !player.sitOut && player.id !== judge?.id && !submitted.has(player.id));
}

function startJudging(room) {
  // Shuffle so the order cards were played in does not hint at who played them.
  room.submissions = shuffle(room.submissions);
  room.phase = "judging";
  room.roundDeadline = null;
}

export function checkSubmissionsComplete(room) {
  if (room.phase !== "playing" || !room.submissions.length) return false;
  if (pendingPlayers(room).length) return false;
  startJudging(room);
  return true;
}

function returnSubmittedCards(room, onlyPlayerId = null) {
  for (const submission of room.submissions) {
    if (onlyPlayerId && submission.playerId !== onlyPlayerId) continue;
    room.players.find((player) => player.id === submission.playerId)?.hand.push(...submission.cards);
  }
}

// Ends the round with no winner and no points. Played cards go back to their owners.
export function endRound(room, notice = "The host ended the round. Fresh prompt!", { rotateJudge = true } = {}) {
  if (room.phase !== "playing" && room.phase !== "judging") throw new Error("There is no round to end right now.");
  returnSubmittedCards(room);
  room.activeHouseRule = null;
  if (rotateJudge) room.currentJudgeIndex = nextConnectedJudgeIndex(room);
  beginRound(room);
  room.notice = notice;
}

// Hands the judging job to the next player who is online.
export function skipJudge(room, notice = null) {
  if (room.phase !== "playing" && room.phase !== "judging") throw new Error("There is no judge to skip right now.");
  const oldJudge = getJudge(room);
  const nextIndex = nextConnectedJudgeIndex(room);
  const next = room.players[nextIndex];
  if (!next?.connected || next.id === oldJudge?.id) throw new Error("Nobody else is online to judge yet.");

  // If the new judge had already played a card, they get it back.
  returnSubmittedCards(room, next.id);
  room.submissions = room.submissions.filter((submission) => submission.playerId !== next.id);
  room.currentJudgeIndex = nextIndex;
  room.notice = notice || `${oldJudge?.name || "The judge"} is away, so ${next.name} is judging this round.`;

  if (room.phase === "judging" && !room.submissions.length) {
    room.phase = "playing";
    room.roundDeadline = room.activeHouseRule?.id === "speed_round" ? Date.now() + SPEED_ROUND_MS : null;
  } else {
    checkSubmissionsComplete(room);
  }
}

// Time-based rules. Called a couple of times per second by the server; returns true if the room changed.
export function tickRoom(room, now = Date.now()) {
  if (room.phase === "playing" && room.roundDeadline && now >= room.roundDeadline) {
    const judge = getJudge(room);
    const submitted = submittedIdSet(room);
    const late = room.players.filter((player) => !player.sitOut && player.id !== judge?.id && !submitted.has(player.id));
    if (!room.submissions.length) {
      endRound(room, "Time's up and nobody played a card. Fresh prompt, same judge.", { rotateJudge: false });
    } else {
      startJudging(room);
      room.notice = `Time's up! Skipped this round: ${late.map((player) => player.name).join(", ")}.`;
    }
    return true;
  }

  if (room.phase === "roundResult" && room.roundWinner?.steal?.status === "pending" && room.stealDeadline && now >= room.stealDeadline) {
    const { candidateIds } = room.roundWinner.steal;
    const thief = room.players.find((player) => player.id === room.roundWinner.playerId);
    const victim = room.players.find((player) => player.id === candidateIds[Math.floor(Math.random() * candidateIds.length)]);
    if (thief && victim) applySteal(room, thief, victim);
    checkForGameWinner(room);
    return true;
  }

  if (room.phase === "playing" || room.phase === "judging") {
    const judge = getJudge(room);
    const online = room.players.filter((player) => player.connected).length;
    if (judge && !judge.connected && judge.disconnectedAt && now - judge.disconnectedAt >= JUDGE_GRACE_MS && online >= 2) {
      skipJudge(room);
      return true;
    }
  }
  return false;
}

function cardKey(text) {
  return String(text || "").trim().toLowerCase();
}

function bannedSet(room) {
  return new Set((room.bannedCards || []).map(cardKey));
}

// Someone reported a card: take it out of this room for everyone (decks, discard pile, hands).
// Returns what happened so the client can tell the reporter.
export function reportCard(room, text) {
  const key = cardKey(text);
  if (!key) throw new Error("Which card?");
  room.bannedCards = room.bannedCards || [];
  if (!room.bannedCards.some((item) => cardKey(item) === key)) room.bannedCards.push(String(text).trim().slice(0, 500));
  const keep = (card) => cardKey(card.text) !== key;
  room.whiteDeck = (room.whiteDeck || []).filter(keep);
  room.blackDeck = (room.blackDeck || []).filter(keep);
  room.discardPile = (room.discardPile || []).filter(keep);
  let replacedInHands = 0;
  if (room.phase !== "lobby") {
    for (const player of room.players) {
      const before = player.hand.length;
      player.hand = player.hand.filter(keep);
      replacedInHands += before - player.hand.length;
    }
    if (replacedInHands) refillHands(room);
  }
  let promptReplaced = false;
  if (room.currentPrompt && cardKey(room.currentPrompt.text) === key && room.phase === "playing" && !room.submissions.length) {
    room.currentPrompt = drawPrompt(room);
    promptReplaced = true;
  }
  room.notice = "A card was reported and removed from this game.";
  return { replacedInHands, promptReplaced };
}

// The host removed a player. Their cards go to the discard pile and they can't rejoin this room.
export function removePlayer(room, playerId, { ban = false } = {}) {
  const index = room.players.findIndex((player) => player.id === playerId);
  if (index < 0) return null;
  const player = room.players[index];
  const judge = getJudge(room);
  const wasJudge = judge?.id === playerId;
  const inRound = room.phase === "playing" || room.phase === "judging";

  if (ban) {
    room.bannedPlayerIds = [...(room.bannedPlayerIds || []), player.id];
    if (player.deviceId) room.bannedDeviceIds = [...(room.bannedDeviceIds || []), player.deviceId];
  }
  if (room.phase !== "lobby") {
    room.discardPile.push(...player.hand);
    if (room.phase !== "roundResult" && room.phase !== "gameOver") {
      room.discardPile.push(...room.submissions.filter((s) => s.playerId === playerId).flatMap((s) => s.cards));
      room.submissions = room.submissions.filter((s) => s.playerId !== playerId);
    }
  }
  room.players.splice(index, 1);
  if (index < room.currentJudgeIndex) room.currentJudgeIndex -= 1;
  if (room.players.length) room.currentJudgeIndex %= room.players.length;
  else room.currentJudgeIndex = 0;
  if (room.hostId === playerId) transferHost(room);
  room.emptySince = room.players.some((p) => p.connected) ? null : Date.now();

  if (inRound && wasJudge && room.players.length) {
    // Fresh round with the next player online as judge; everyone gets their played cards back.
    returnSubmittedCards(room);
    const next = room.players.findIndex((p, i) => i >= room.currentJudgeIndex && p.connected && !p.sitOut);
    room.currentJudgeIndex = next >= 0 ? next : Math.max(0, room.players.findIndex((p) => p.connected));
    room.activeHouseRule = null;
    beginRound(room);
    room.notice = `${player.name} was removed by the host. New round!`;
  } else {
    room.notice = `${player.name} was removed by the host.`;
    checkSubmissionsComplete(room);
  }
  return player;
}
