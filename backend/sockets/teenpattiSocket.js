import mongoose from "mongoose";
import { z } from "zod";
import {
  joinTable,
  startRound,
  chooseVariant,
  expireVariantChoice,
  seeHand,
  getSeenHand,
  placeBet,
  requestShowdown,
  autoFoldCurrentPlayer,
  requestSideShow,
  resolveSideShow,
  expireSideShow,
  leaveTable,
  recoverRunningTables,
} from "../services/teenpattiEngine.js";
import { getPublicVariantList } from "../utils/teenPattiVariants.js";
import { getBalance, InsufficientFundsError } from "../services/walletService.js";
import {
  scheduleTurnTimeout,
  clearTurnTimeout,
  scheduleSideShowTimeout,
  clearSideShowTimeout,
  scheduleVariantChoiceTimeout,
  clearVariantChoiceTimeout,
  scheduleDisconnectTimeout,
  clearDisconnectTimeout,
  clearAllTableTimers,
} from "../utils/turnTimers.js";

const objectIdSchema = z
  .string()
  .refine((val) => mongoose.isValidObjectId(val), { message: "Invalid table ID" });

const tableIdPayloadSchema = z.object({ tableId: objectIdSchema });
const betPayloadSchema = z.object({
  tableId: objectIdSchema,
  action: z.enum(["bet", "fold"]),
});
const sideShowRespondPayloadSchema = z.object({
  tableId: objectIdSchema,
  accepted: z.boolean(),
});
const chooseVariantPayloadSchema = z.object({
  tableId: objectIdSchema,
  variantId: z.string().min(1),
});

// Strips hidden hands and serverSeed from all public broadcasts.
export function publicTableView(table) {
  return {
    _id: table._id,
    tableName: table.tableName,
    status: table.status,
    pot: table.pot,
    minStake: table.minStake,
    maxSeats: table.maxSeats,
    currentTurnSeatIndex: table.currentTurnSeatIndex,
    roundNumber: table.roundNumber,
    turnEndsAt: table.turnEndsAt ?? null,
    variant: table.variant || "classic",
    nextVariant: table.nextVariant || "classic",
    jokerCard: table.jokerCard || null,
    variantChoice: table.variantChoice
      ? {
          userId: table.variantChoice.userId,
          username: table.variantChoice.username || "",
          expiresAt: table.variantChoice.expiresAt,
          roundNumber: table.variantChoice.roundNumber,
        }
      : null,
    variants: getPublicVariantList(),
    sideShow: table.sideShow
      ? {
          roundNumber: table.sideShow.roundNumber,
          requester: table.sideShow.requester,
          target: table.sideShow.target,
          expiresAt: table.sideShow.expiresAt,
        }
      : null,
    seats: table.seats.map((s) => ({
      user: s.user,
      username: s.username || "",
      seatIndex: s.seatIndex,
      isPlaying: s.isPlaying,
      hasSeenHand: s.hasSeenHand,
      leftTable: s.leftTable,
      sittingOut: !!s.sittingOut,
      waitingNextRound: !!s.waitingNextRound,
      currentStake: s.currentStake,
    })),
  };
}

function getSafeErrorMessage(err) {
  if (!err) return "Something went wrong";
  if (err instanceof InsufficientFundsError) return err.message;
  if (err.name === "VersionError") return "Someone else acted first — please try again";
  if (
    err.name === "MongoError" ||
    err.name === "MongoServerError" ||
    err.name === "CastError" ||
    err.name === "TypeError" ||
    err.name === "ReferenceError"
  ) {
    return "Request could not be processed";
  }
  return err.message || "Request failed";
}

function parsePayload(socket, schema, raw) {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message || "Invalid request payload";
    socket.emit("teenpatti:error", { error: msg });
    return null;
  }
  return parsed.data;
}

export function createTeenPattiSocketManager(io) {
  // tableId -> Map<userId, Set<socketId>>
  const tableUserSockets = new Map();

  function trackJoin(tableId, userId, socketId) {
    const tKey = String(tableId);
    const uKey = String(userId);
    let usersMap = tableUserSockets.get(tKey);
    if (!usersMap) {
      usersMap = new Map();
      tableUserSockets.set(tKey, usersMap);
    }
    let socketsSet = usersMap.get(uKey);
    if (!socketsSet) {
      socketsSet = new Set();
      usersMap.set(uKey, socketsSet);
    }
    socketsSet.add(socketId);
    clearDisconnectTimeout(tKey, uKey);
  }

  function untrackSocket(tableId, userId, socketId) {
    const tKey = String(tableId);
    const uKey = String(userId);
    const usersMap = tableUserSockets.get(tKey);
    if (!usersMap) return 0;
    const socketsSet = usersMap.get(uKey);
    if (!socketsSet) return 0;
    socketsSet.delete(socketId);
    const remaining = socketsSet.size;
    if (remaining === 0) usersMap.delete(uKey);
    if (usersMap.size === 0) tableUserSockets.delete(tKey);
    return remaining;
  }

  function clearUserTableSockets(tableId, userId) {
    const tKey = String(tableId);
    const uKey = String(userId);
    const usersMap = tableUserSockets.get(tKey);
    if (usersMap) {
      usersMap.delete(uKey);
      if (usersMap.size === 0) tableUserSockets.delete(tKey);
    }
    clearDisconnectTimeout(tKey, uKey);
  }

  function getConnectedSocketCount(tableId, userId) {
    return tableUserSockets.get(String(tableId))?.get(String(userId))?.size ?? 0;
  }

  async function emitBalances(table, extraUserIds = []) {
    const userIds = new Set(extraUserIds.map(String));
    for (const seat of table?.seats ?? []) {
      userIds.add(String(seat.user));
    }
    for (const userId of userIds) {
      try {
        const balance = await getBalance(userId);
        io.to(`user:${userId}`).emit("teenpatti:balance", { balance });
      } catch (err) {
        console.error("balance emit failed:", err.message);
      }
    }
  }

  function armVariantOfferIfPending(tableId, table) {
    if (!table?.variantChoice) {
      clearVariantChoiceTimeout(tableId);
      return;
    }

    const { userId, expiresAt, roundNumber } = table.variantChoice;
    const variants = getPublicVariantList();

    io.to(`table:${tableId}`).emit("teenpatti:variant-offer", {
      chooserId: userId,
      variants,
      expiresAt,
    });

    scheduleVariantChoiceTimeout(tableId, async () => {
      try {
        const res = await expireVariantChoice(tableId, roundNumber);
        if (!res) return;
        io.to(`table:${tableId}`).emit("teenpatti:variant-chosen", {
          variantId: res.variantId,
          byDefault: true,
        });
        io.to(`table:${tableId}`).emit("teenpatti:update", publicTableView(res.table));
      } catch (err) {
        console.error("expireVariantChoice timer failed:", err.message);
      }
    });
  }

  function emitRoundEndIfSettled(tableId, roundResult, table) {
    if (!roundResult) return;
    clearTurnTimeout(tableId);
    clearSideShowTimeout(tableId);
    io.to(`table:${tableId}`).emit("teenpatti:round-result", roundResult);
    armVariantOfferIfPending(tableId, table);
  }

  function armTurnTimerIfBetting(tableId, table) {
    if (table?.status === "betting" && !table.sideShow) {
      const expectedRound = table.roundNumber;
      const expectedTurn = table.currentTurnSeatIndex;
      scheduleTurnTimeout(tableId, async () => {
        try {
          const res = await autoFoldCurrentPlayer(tableId, expectedRound, expectedTurn);
          if (!res) return;
          if (res.deleted) {
            clearAllTableTimers(tableId);
            return;
          }
          if (res.table) {
            io.to(`table:${tableId}`).emit("teenpatti:update", publicTableView(res.table));
            emitRoundEndIfSettled(tableId, res.roundResult, res.table);
            if (!res.roundResult && res.turnChanged) {
              armTurnTimerIfBetting(tableId, res.table);
            }
            await emitBalances(res.table);
          }
        } catch (err) {
          console.error("autoFoldCurrentPlayer timer failed:", err.message);
        }
      });
    } else {
      clearTurnTimeout(tableId);
    }
  }

  function armSideShowTimer(tableId, roundNumber) {
    scheduleSideShowTimeout(tableId, async () => {
      try {
        const res = await expireSideShow(tableId, roundNumber);
        if (!res) return;
        io.to(`table:${tableId}`).emit("teenpatti:sideshow-result", {
          accepted: false,
          expired: true,
          loserId: null,
          loserUsername: null,
          requesterId: res.requesterId,
          targetId: res.targetId,
        });
        io.to(`table:${tableId}`).emit("teenpatti:update", publicTableView(res.table));
        armTurnTimerIfBetting(tableId, res.table);
      } catch (err) {
        console.error("expireSideShow timer failed:", err.message);
      }
    });
  }

  function scheduleUserDisconnectRemoval(tableId, userId) {
    scheduleDisconnectTimeout(tableId, userId, async () => {
      try {
        if (getConnectedSocketCount(tableId, userId) > 0) return;
        const res = await leaveTable(tableId, userId);
        if (!res) return;
        if (res.deleted) {
          clearAllTableTimers(tableId);
          return;
        }
        if (res.sideShowCleared) {
          clearSideShowTimeout(tableId);
        }
        if (res.variantChoiceDefaulted) {
          clearVariantChoiceTimeout(tableId);
          io.to(`table:${tableId}`).emit("teenpatti:variant-chosen", {
            variantId: "classic",
            byDefault: true,
          });
        }
        if (res.table) {
          io.to(`table:${tableId}`).emit("teenpatti:update", publicTableView(res.table));
          emitRoundEndIfSettled(tableId, res.roundResult, res.table);
          if (!res.roundResult && res.turnChanged) {
            armTurnTimerIfBetting(tableId, res.table);
          }
          await emitBalances(res.table, [userId]);
        }
      } catch (err) {
        console.error("disconnect removal failed:", err.message);
      }
    });
  }

  async function recoverOnStartup() {
    const recoveredTables = await recoverRunningTables();
    for (const table of recoveredTables) {
      const tableId = String(table._id);
      clearTurnTimeout(tableId);
      clearSideShowTimeout(tableId);
      clearVariantChoiceTimeout(tableId);
      for (const seat of table.seats) {
        if (getConnectedSocketCount(tableId, seat.user) === 0) {
          scheduleUserDisconnectRemoval(tableId, seat.user);
        }
      }
      await emitBalances(table);
    }
    return recoveredTables;
  }

  function registerSocketHandlers(socket) {
    socket.join(`user:${socket.userId}`);
    socket.joinedTables = socket.joinedTables ?? new Set();

    socket.on("disconnect", () => {
      for (const tableId of socket.joinedTables) {
        try {
          const remaining = untrackSocket(tableId, socket.userId, socket.id);
          if (remaining === 0) {
            scheduleUserDisconnectRemoval(tableId, socket.userId);
          }
        } catch (err) {
          console.error("disconnect cleanup failed:", err.message);
        }
      }
    });

    socket.on("teenpatti:join", async (raw) => {
      try {
        const data = parsePayload(socket, tableIdPayloadSchema, raw);
        if (!data) return;
        const { tableId } = data;

        const { table } = await joinTable(tableId, socket.userId, socket.username);
        socket.join(`table:${tableId}`);
        socket.joinedTables.add(tableId);
        trackJoin(tableId, socket.userId, socket.id);

        io.to(`table:${tableId}`).emit("teenpatti:seats", publicTableView(table));
      } catch (err) {
        socket.emit("teenpatti:error", { error: getSafeErrorMessage(err) });
      }
    });

    socket.on("teenpatti:start", async (raw) => {
      try {
        const data = parsePayload(socket, tableIdPayloadSchema, raw);
        if (!data) return;
        const { tableId } = data;

        const table = await startRound(tableId, socket.userId);
        clearSideShowTimeout(tableId);
        clearVariantChoiceTimeout(tableId);

        io.to(`table:${tableId}`).emit("teenpatti:round-started", {
          status: table.status,
          roundNumber: table.roundNumber,
          serverSeedHash: table.serverSeedHash,
          currentTurnSeatIndex: table.currentTurnSeatIndex,
          pot: table.pot,
          turnEndsAt: table.turnEndsAt,
          variant: table.variant,
          nextVariant: table.nextVariant,
          jokerCard: table.jokerCard || null,
          variantChoice: null,
        });
        io.to(`table:${tableId}`).emit("teenpatti:update", publicTableView(table));
        armTurnTimerIfBetting(tableId, table);
        await emitBalances(table);
      } catch (err) {
        socket.emit("teenpatti:error", { error: getSafeErrorMessage(err) });
      }
    });

    socket.on("teenpatti:choose-variant", async (raw) => {
      try {
        const data = parsePayload(socket, chooseVariantPayloadSchema, raw);
        if (!data) return;
        const { tableId, variantId } = data;

        const res = await chooseVariant(tableId, socket.userId, variantId);
        clearVariantChoiceTimeout(tableId);

        io.to(`table:${tableId}`).emit("teenpatti:variant-chosen", {
          variantId: res.variantId,
          byDefault: res.byDefault,
        });
        io.to(`table:${tableId}`).emit("teenpatti:update", publicTableView(res.table));
      } catch (err) {
        socket.emit("teenpatti:error", { error: getSafeErrorMessage(err) });
      }
    });

    socket.on("teenpatti:see-hand", async (raw) => {
      try {
        const data = parsePayload(socket, tableIdPayloadSchema, raw);
        if (!data) return;
        const { tableId } = data;

        const { table, hand } = await seeHand(tableId, socket.userId);
        io.to(`user:${socket.userId}`).emit("teenpatti:private-hand", { hand });
        io.to(`table:${tableId}`).emit("teenpatti:update", publicTableView(table));
      } catch (err) {
        socket.emit("teenpatti:error", { error: getSafeErrorMessage(err) });
      }
    });

    socket.on("teenpatti:request-hand", async (raw) => {
      try {
        const data = parsePayload(socket, tableIdPayloadSchema, raw);
        if (!data) return;
        const { tableId } = data;

        const hand = await getSeenHand(tableId, socket.userId);
        if (hand) {
          socket.emit("teenpatti:private-hand", { hand });
        }
      } catch (err) {
        socket.emit("teenpatti:error", { error: getSafeErrorMessage(err) });
      }
    });

    socket.on("teenpatti:bet", async (raw) => {
      try {
        const data = parsePayload(socket, betPayloadSchema, raw);
        if (!data) return;
        const { tableId, action } = data;

        const res = await placeBet(tableId, socket.userId, { action });
        if (res.deleted) {
          clearAllTableTimers(tableId);
          return;
        }
        io.to(`table:${tableId}`).emit("teenpatti:update", publicTableView(res.table));
        emitRoundEndIfSettled(tableId, res.roundResult, res.table);
        if (!res.roundResult && res.turnChanged) {
          armTurnTimerIfBetting(tableId, res.table);
        }
        await emitBalances(res.table);
      } catch (err) {
        socket.emit("teenpatti:error", { error: getSafeErrorMessage(err) });
      }
    });

    socket.on("teenpatti:showdown", async (raw) => {
      try {
        const data = parsePayload(socket, tableIdPayloadSchema, raw);
        if (!data) return;
        const { tableId } = data;

        const result = await requestShowdown(tableId, socket.userId);
        clearTurnTimeout(tableId);
        clearSideShowTimeout(tableId);

        io.to(`table:${tableId}`).emit("teenpatti:showdown-result", {
          winnerId: result.winnerId,
          winnerUsername: result.winnerUsername,
          amount: result.amount,
          serverSeed: result.serverSeed,
          hands: result.hands,
        });
        if (result.table) {
          io.to(`table:${tableId}`).emit("teenpatti:update", publicTableView(result.table));
          armVariantOfferIfPending(tableId, result.table);
          await emitBalances(result.table);
        }
      } catch (err) {
        socket.emit("teenpatti:error", { error: getSafeErrorMessage(err) });
      }
    });

    socket.on("teenpatti:leave", async (raw) => {
      try {
        const data = parsePayload(socket, tableIdPayloadSchema, raw);
        if (!data) return;
        const { tableId } = data;

        socket.leave(`table:${tableId}`);
        socket.joinedTables.delete(tableId);
        clearUserTableSockets(tableId, socket.userId);

        const res = await leaveTable(tableId, socket.userId, { requireSeated: true });
        if (!res) return;
        if (res.deleted) {
          clearAllTableTimers(tableId);
          await emitBalances(null, [socket.userId]);
          return;
        }
        if (res.sideShowCleared) {
          clearSideShowTimeout(tableId);
        }
        if (res.variantChoiceDefaulted) {
          clearVariantChoiceTimeout(tableId);
          io.to(`table:${tableId}`).emit("teenpatti:variant-chosen", {
            variantId: "classic",
            byDefault: true,
          });
        }
        if (res.table) {
          io.to(`table:${tableId}`).emit("teenpatti:update", publicTableView(res.table));
          emitRoundEndIfSettled(tableId, res.roundResult, res.table);
          if (!res.roundResult && res.turnChanged) {
            armTurnTimerIfBetting(tableId, res.table);
          }
          await emitBalances(res.table, [socket.userId]);
        }
      } catch (err) {
        socket.emit("teenpatti:error", { error: getSafeErrorMessage(err) });
      }
    });

    socket.on("teenpatti:sideshow-request", async (raw) => {
      try {
        const data = parsePayload(socket, tableIdPayloadSchema, raw);
        if (!data) return;
        const { tableId } = data;

        const {
          table,
          requesterId,
          requesterUsername,
          targetId,
          roundNumber,
          expiresAt,
        } = await requestSideShow(tableId, socket.userId);

        clearTurnTimeout(tableId);
        armSideShowTimer(tableId, roundNumber);

        io.to(`table:${tableId}`).emit("teenpatti:update", publicTableView(table));
        io.to(`user:${String(targetId)}`).emit("teenpatti:sideshow-incoming", {
          tableId,
          requesterId,
          requesterUsername,
          expiresAt,
        });
        await emitBalances(table);
      } catch (err) {
        socket.emit("teenpatti:error", { error: getSafeErrorMessage(err) });
      }
    });

    socket.on("teenpatti:sideshow-respond", async (raw) => {
      try {
        const data = parsePayload(socket, sideShowRespondPayloadSchema, raw);
        if (!data) return;
        const { tableId, accepted } = data;

        const res = await resolveSideShow(tableId, socket.userId, accepted);
        clearSideShowTimeout(tableId);

        if (res.accepted && res.privateHands) {
          const { requesterId, targetId } = res.privateHands;
          io.to(`user:${String(requesterId)}`).emit("teenpatti:sideshow-hands", res.privateHands);
          io.to(`user:${String(targetId)}`).emit("teenpatti:sideshow-hands", res.privateHands);
        }

        io.to(`table:${tableId}`).emit("teenpatti:sideshow-result", {
          accepted: res.accepted,
          loserId: res.loserId ?? null,
          loserUsername: res.loserUsername ?? null,
          requesterId: res.requesterId,
          targetId: res.targetId,
        });

        if (res.deleted) {
          clearAllTableTimers(tableId);
          return;
        }

        if (res.table) {
          io.to(`table:${tableId}`).emit("teenpatti:update", publicTableView(res.table));
          emitRoundEndIfSettled(tableId, res.roundResult, res.table);
          if (!res.roundResult) {
            armTurnTimerIfBetting(tableId, res.table);
          }
          await emitBalances(res.table);
        }
      } catch (err) {
        socket.emit("teenpatti:error", { error: getSafeErrorMessage(err) });
      }
    });
  }

  return {
    registerSocketHandlers,
    recoverOnStartup,
  };
}
