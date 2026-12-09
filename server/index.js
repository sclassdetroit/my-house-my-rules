import express from "express";
import http from "node:http";
import cors from "cors";
import { Server } from "socket.io";
import {
  PACKS,
  addCustomPack,
  activateHouseRule,
  advanceAfterResult,
  addLatePlayer,
  createRoom,
  endRound,
  handleDisconnect,
  getPackMap,
  leaveLobby,
  makePlayer,
  makeRoomCode,
  maybeStartWaitingRound,
  pickWinner,
  publicRoom,
  reconnectPlayer,
  removePlayer,
  reportCard,
  selectRoomPacks,
  skipJudge,
  startGame,
  stealPoint,
  submitCards,
  tickRoom
} from "./utils/gameLogic.js";
import { entitlementsFromTransactions, hasActiveAllAccess, purchasesEnforced } from "./utils/purchases.js";

const PORT = process.env.PORT || 3001;
const allowedOriginPatterns = [
  /^http:\/\/localhost:\d+$/,
  /^http:\/\/127\.0\.0\.1:\d+$/,
  /^https:\/\/[a-z0-9-]+\.netlify\.app$/,
  /^https:\/\/[a-z0-9-]+\.onrender\.com$/,
  // The iOS app (Capacitor) loads its bundled web files from this origin.
  /^capacitor:\/\/localhost$/,
  /^ionic:\/\/localhost$/
];
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin(origin, callback) {
      if (!origin || allowedOriginPatterns.some((pattern) => pattern.test(origin))) {
        callback(null, true);
        return;
      }
      callback(new Error("Origin not allowed"));
    },
    methods: ["GET", "POST"]
  }
});

const rooms = new Map();

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOriginPatterns.some((pattern) => pattern.test(origin))) {
      callback(null, true);
      return;
    }
    callback(new Error("Origin not allowed"));
  }
}));
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

app.get("/packs", (_req, res) => {
  res.set("X-Purchases-Enforced", String(purchasesEnforced()));
  res.json(
    Object.entries(PACKS).map(([id, pack]) => ({
      id,
      name: pack.name,
      blackCards: pack.blackCards.length,
      whiteCards: pack.whiteCards.length
    }))
  );
});

io.on("connection", (socket) => {
  socket.on("createRoom", ({ name, deviceId }, callback) => {
    try {
      const roomCode = makeRoomCode(rooms);
      const host = makePlayer({ id: crypto.randomUUID(), socketId: socket.id, name, isHost: true, deviceId });
      const room = createRoom({ roomCode, host });
      rooms.set(roomCode, room);
      socket.join(roomCode);
      socket.data.roomCode = roomCode;
      socket.data.playerId = host.id;
      emitRoom(room);
      callback?.({ ok: true, playerId: host.id, room: publicRoom(room, host.id) });
    } catch (error) {
      callback?.({ ok: false, error: error.message });
    }
  });

  socket.on("joinRoom", ({ roomCode, name, deviceId }, callback) => {
    try {
      const code = String(roomCode || "").trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) throw new Error("Room not found.");
      if (deviceId && room.bannedDeviceIds?.includes(String(deviceId))) throw new Error("The host removed you from this room.");
      const player = makePlayer({ id: crypto.randomUUID(), socketId: socket.id, name, deviceId });
      // Works in the lobby and in a game that is already running (late joiners sit out the current round).
      addLatePlayer(room, player);
      socket.join(code);
      socket.data.roomCode = code;
      socket.data.playerId = player.id;
      io.to(code).emit("playerJoined", { player: { ...player, hand: [] } });
      emitRoom(room);
      callback?.({ ok: true, playerId: player.id, room: publicRoom(room, player.id) });
    } catch (error) {
      callback?.({ ok: false, error: error.message });
    }
  });

  socket.on("reconnectPlayer", ({ roomCode, playerId }, callback) => {
    try {
      const room = rooms.get(String(roomCode || "").trim().toUpperCase());
      if (!room) throw new Error("Room not found.");
      if (room.bannedPlayerIds?.includes(playerId)) throw new Error("The host removed you from this room.");
      const player = reconnectPlayer(room, { playerId, socketId: socket.id });
      if (!player) throw new Error("Player not found.");
      maybeStartWaitingRound(room);
      socket.join(room.roomCode);
      socket.data.roomCode = room.roomCode;
      socket.data.playerId = player.id;
      emitRoom(room);
      callback?.({ ok: true, room: publicRoom(room, player.id) });
    } catch (error) {
      callback?.({ ok: false, error: error.message });
    }
  });

  socket.on("selectPacks", ({ packs }, callback) => {
    withRoom(socket, callback, (room, player) => {
      requireHost(room, player);
      selectRoomPacks(room, packs);
      emitRoom(room);
      callback?.({ ok: true });
    });
  });

  // iPhone app: "here is what I bought". transactions = StoreKit 2 signed transaction strings (JWS).
  // Verified offline against Apple's root certificates; kept on this player for as long as they're in the room.
  socket.on("syncPurchases", async ({ transactions } = {}, callback) => {
    try {
      const room = rooms.get(socket.data.roomCode);
      const player = room?.players.find((p) => p.id === socket.data.playerId);
      if (!player) throw new Error("You are not in a room.");
      const entitlements = await entitlementsFromTransactions(transactions);
      player.entitlements = entitlements;
      if (entitlements.rejected.length) console.log("[purchases] skipped transactions", { room: room.roomCode, reasons: entitlements.rejected });
      emitRoom(room);
      callback?.({
        ok: true,
        enforced: purchasesEnforced(),
        packs: entitlements.packs,
        allAccess: hasActiveAllAccess(entitlements),
        allAccessExpiresAt: entitlements.allAccessExpiresAt
      });
    } catch (error) {
      callback?.({ ok: false, error: error.message });
    }
  });

  socket.on("importCustomPack", ({ packText, pack }, callback) => {
    withRoom(socket, callback, (room, player) => {
      requireHost(room, player);
      if (room.phase !== "lobby") throw new Error("Import custom packs before starting the game.");
      const savedPack = addCustomPack(room, pack || packText);
      emitRoom(room);
      callback?.({ ok: true, pack: savedPack });
    });
  });

  socket.on("activateHouseRule", (_payload, callback) => {
    withRoom(socket, callback, (room, player) => {
      requireHost(room, player);
      const rule = activateHouseRule(room);
      emitRoom(room);
      callback?.({ ok: true, rule });
    });
  });

  socket.on("startGame", (_payload, callback) => {
    withRoom(socket, callback, (room, player) => {
      requireHost(room, player);
      if (room.phase !== "lobby") throw new Error("The game has already started.");
      startGame(room);
      io.to(room.roomCode).emit("dealCards");
      emitRoom(room);
      callback?.({ ok: true });
    });
  });

  socket.on("submitCard", ({ cardIds }, callback) => {
    withRoom(socket, callback, (room, player) => {
      submitCards(room, player.id, cardIds);
      if (room.phase === "judging") io.to(room.roomCode).emit("revealSubmissions");
      emitRoom(room);
      callback?.({ ok: true });
    });
  });

  socket.on("pickWinner", ({ submissionId }, callback) => {
    withRoom(socket, callback, (room, player) => {
      const judge = room.players[room.currentJudgeIndex];
      if (judge?.id !== player.id) throw new Error("Only the judge can pick.");
      pickWinner(room, submissionId);
      if (room.phase === "gameOver") io.to(room.roomCode).emit("endGame", { winner: room.winner });
      emitRoom(room);
      callback?.({ ok: true });
    });
  });

  socket.on("stealPoint", ({ victimId }, callback) => {
    withRoom(socket, callback, (room, player) => {
      stealPoint(room, player.id, victimId);
      if (room.phase === "gameOver") io.to(room.roomCode).emit("endGame", { winner: room.winner });
      emitRoom(room);
      callback?.({ ok: true });
    });
  });

  // Host tools for when a round gets stuck (for example, the judge dropped off).
  socket.on("skipJudge", (_payload, callback) => {
    withRoom(socket, callback, (room, player) => {
      requireHost(room, player);
      skipJudge(room);
      emitRoom(room);
      callback?.({ ok: true });
    });
  });

  socket.on("endRound", (_payload, callback) => {
    withRoom(socket, callback, (room, player) => {
      requireHost(room, player);
      endRound(room);
      emitRoom(room);
      callback?.({ ok: true });
    });
  });

  socket.on("nextRound", (_payload, callback) => {
    withRoom(socket, callback, (room, player) => {
      requireHostOrJudge(room, player);
      if (room.phase !== "roundResult") throw new Error("Finish judging first.");
      advanceAfterResult(room);
      io.to(room.roomCode).emit("dealCards");
      emitRoom(room);
      callback?.({ ok: true });
    });
  });

  // Safety tools (App Store guideline 1.2): the host can remove a player, anyone can report a card.
  socket.on("kickPlayer", ({ playerId }, callback) => {
    withRoom(socket, callback, (room, player) => {
      requireHost(room, player);
      if (playerId === player.id) throw new Error("You can't remove yourself. Use Exit Game instead.");
      const target = room.players.find((p) => p.id === playerId);
      if (!target) throw new Error("That player already left.");
      const targetSocketId = target.socketId;
      removePlayer(room, playerId, { ban: true });
      console.log("[safety] player removed", { room: room.roomCode, name: target.name });
      if (targetSocketId) {
        io.to(targetSocketId).emit("kicked", { roomCode: room.roomCode });
        const targetSocket = io.sockets.sockets.get(targetSocketId);
        if (targetSocket) {
          targetSocket.leave(room.roomCode);
          targetSocket.data.roomCode = null;
          targetSocket.data.playerId = null;
        }
      }
      emitRoom(room);
      callback?.({ ok: true });
    });
  });

  socket.on("reportCard", ({ text, reason }, callback) => {
    withRoom(socket, callback, (room, player) => {
      const result = reportCard(room, text);
      // Shows up in the Render logs so reports can be reviewed and bad cards removed from the built-in packs.
      console.log("[report] card reported", {
        room: room.roomCode,
        reporter: player.name,
        reason: String(reason || "").slice(0, 200),
        text: String(text || "").slice(0, 300),
        packs: room.selectedPacks
      });
      emitRoom(room);
      callback?.({ ok: true, ...result });
    });
  });

  socket.on("leaveRoom", (_payload, callback) => {
    withRoom(socket, callback, (room) => {
      const roomCode = room.roomCode;
      if (room.phase === "lobby") leaveLobby(room, socket.data.playerId);
      else handleDisconnect(room, socket.id);
      socket.leave(roomCode);
      socket.data.roomCode = null;
      socket.data.playerId = null;
      emitRoom(room);
      callback?.({ ok: true });
    });
  });

  socket.on("disconnect", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room) return;
    handleDisconnect(room, socket.id);
    emitRoom(room);
  });
});

setInterval(() => {
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const [code, room] of rooms) {
    if (room.emptySince && room.emptySince < cutoff) {
      rooms.delete(code);
    }
  }
}, 60 * 1000);

// Speed Round timer, judge-away grace period, and steal timeout all live on the server.
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    try {
      if (tickRoom(room, now)) emitRoom(room);
    } catch (error) {
      console.error("[tick] failed", room.roomCode, error);
    }
  }
}, 500);

function withRoom(socket, callback, handler) {
  try {
    const room = rooms.get(socket.data.roomCode);
    if (!room) throw new Error("You are not in a room.");
    const player = room.players.find((p) => p.id === socket.data.playerId);
    if (!player) throw new Error("Player not found.");
    handler(room, player);
  } catch (error) {
    callback?.({ ok: false, error: error.message });
  }
}

function requireHost(room, player) {
  if (room.hostId !== player.id) throw new Error("Only the host can do that.");
}

function requireHostOrJudge(room, player) {
  const judge = room.players[room.currentJudgeIndex];
  if (room.hostId !== player.id && judge?.id !== player.id) {
    throw new Error("Only the host or judge can do that.");
  }
}

function emitRoom(room) {
  for (const player of room.players) {
    if (player.socketId) {
      io.to(player.socketId).emit("roomUpdated", publicRoom(room, player.id));
    }
  }
}

server.listen(PORT, "0.0.0.0", () => {
  console.log(`My House My Rules server running on http://localhost:${PORT}`);
});
