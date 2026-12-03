import mongoose from "mongoose";
import Table from "../models/Table.js";
import User from "../models/User.js";
import GameSession from "../models/GameSession.js";
import { generateSeedPair } from "../utils/provablyFair.js";
import { dealHands } from "../utils/dealCards.js";
import { getVariantConfig, isKnownVariant } from "../utils/teenPattiVariants.js";
import {
  TURN_TIMEOUT_MS,
  SIDE_SHOW_TIMEOUT_MS,
  VARIANT_CHOICE_TIMEOUT_MS,
} from "../utils/turnTimers.js";
import { deductStake, creditPayout, getBalance } from "./walletService.js";

// In-process per-table async lock. Assumes this app runs on a single server instance.
const tableLocks = new Map();

export async function withTableLock(tableId, fn) {
  const key = String(tableId);
  const prev = tableLocks.get(key) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current);
  tableLocks.set(key, chained);

  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (tableLocks.get(key) === chained) {
      tableLocks.delete(key);
    }
  }
}

async function runInTransaction(fn) {
  try {
    return await mongoose.connection.transaction(async (session) => {
      return await fn(session);
    });
  } catch (err) {
    const msg = err?.message || "";
    if (
      err?.code === 20 ||
      err?.codeName === "IllegalOperation" ||
      msg.includes("Transaction numbers are only allowed on a replica set") ||
      msg.includes("Sessions are not supported")
    ) {
      throw new Error(
        "MongoDB transactions require a replica set (see backend/README.md for local setup)"
      );
    }
    throw err;
  }
}

function advanceTurn(table) {
  const seatCount = table.seats.length;
  if (seatCount === 0) {
    table.currentTurnSeatIndex = 0;
    return;
  }
  let next = (table.currentTurnSeatIndex + 1) % seatCount;
  let loops = 0;
  while (!table.seats[next].isPlaying && loops < seatCount) {
    next = (next + 1) % seatCount;
    loops += 1;
  }
  table.currentTurnSeatIndex = next;
}

function findPreviousActiveSeat(table, seatIndex) {
  const seatCount = table.seats.length;
  let prev = (seatIndex - 1 + seatCount) % seatCount;
  let loops = 0;
  while (loops < seatCount) {
    if (prev !== seatIndex && table.seats[prev].isPlaying) {
      return table.seats[prev];
    }
    prev = (prev - 1 + seatCount) % seatCount;
    loops += 1;
  }
  return null;
}

async function settleRound({ table, winnerSeat, reason, session }) {
  const payout = table.pot;
  const serverSeed = table.serverSeed;
  const variantConfig = getVariantConfig(table.variant);
  const evalCtx = { jokerCard: table.jokerCard };

  await creditPayout(winnerSeat.user, payout, session);

  // Record one GameSession per participant who put chips into this round
  const participants = table.seats.filter((s) => s.currentStake > 0);
  if (participants.length > 0) {
    const gameHands = participants.map((s) => ({
      userId: s.user,
      username: s.username,
      hand: s.hand,
      stake: s.currentStake,
      folded: !s.isPlaying,
    }));

    const sessionDocs = participants.map((s) => {
      const isWinner = s.user.equals(winnerSeat.user);
      return {
        user: s.user,
        gameType: "teenpatti",
        stake: s.currentStake,
        status: isWinner ? "cashed_out" : "busted",
        payout: isWinner ? payout : 0,
        serverSeed,
        serverSeedHash: table.serverSeedHash,
        clientSeed: table.clientSeed,
        nonce: table.nonce,
        gameData: {
          tableId: table._id,
          roundNumber: table.roundNumber,
          hands: gameHands,
          variant: variantConfig.id,
          jokerCard: table.jokerCard || null,
          reason,
        },
      };
    });

    await GameSession.create(sessionDocs, { session, ordered: true });
  }

  const showdownHands = table.seats.map((s) => {
    if (!s.isPlaying) {
      return { userId: s.user, username: s.username, hand: null };
    }
    const evaluated = variantConfig.evaluate(s.hand, evalCtx);
    return {
      userId: s.user,
      username: s.username,
      hand: s.hand,
      handName: evaluated.handName,
      usedIndices: evaluated.usedIndices,
      wildIndices: evaluated.wildIndices,
    };
  });

  const roundResult = {
    winnerId: winnerSeat.user,
    winnerUsername: winnerSeat.username || "",
    amount: payout,
    reason,
    serverSeed,
  };

  table.status = "finished";
  table.pot = 0;
  table.sideShow = null;
  table.turnEndsAt = null;

  // Remove players who left during the round and reindex remaining seats
  table.seats = table.seats.filter((s) => !s.leftTable);
  table.seats.forEach((s, i) => {
    s.seatIndex = i;
  });
  table.currentTurnSeatIndex = 0;

  // Offer next game choice to the winner if they are still seated
  const winnerStillSeated = table.seats.some((s) => s.user.equals(winnerSeat.user));
  table.nextVariant = "classic";
  if (winnerStillSeated) {
    table.variantChoice = {
      userId: winnerSeat.user,
      username: winnerSeat.username || "",
      expiresAt: new Date(Date.now() + VARIANT_CHOICE_TIMEOUT_MS),
      roundNumber: table.roundNumber,
    };
  } else {
    table.variantChoice = null;
  }

  return { roundResult, showdownHands };
}

async function saveOrDeleteTable(table, session) {
  if (table.seats.length === 0) {
    await Table.findByIdAndDelete(table._id, { session });
    return { table: null, deleted: true };
  }
  await table.save({ session });
  return { table, deleted: false };
}

export async function joinTable(tableId, userId, username = "") {
  return withTableLock(tableId, async () => {
    const table = await Table.findById(tableId);
    if (!table) throw new Error("Table not found");

    // Always check "already seated" before "table full" so refreshes on full tables work
    const existingSeat = table.seats.find((s) => s.user.equals(userId));
    if (existingSeat) {
      let dirty = false;
      if (!existingSeat.username) {
        const user = await User.findById(userId).select("username");
        if (user?.username) {
          existingSeat.username = user.username;
          dirty = true;
        }
      }
      if (existingSeat.leftTable) {
        // Rejoining before round ends clears leftTable but keeps folded state
        existingSeat.leftTable = false;
        dirty = true;
      }
      if (dirty) await table.save();
      return { table, alreadySeated: true };
    }

    if (table.seats.length >= table.maxSeats) {
      throw new Error("Table is full");
    }

    const user = await User.findById(userId).select("username coins");
    if (!user) throw new Error("User not found");

    if ((user.coins ?? 0) < table.minStake) {
      throw new Error(`Insufficient balance — need at least ${table.minStake} coins to join`);
    }

    const midRound = table.status === "betting";
    table.seats.push({
      user: userId,
      username: username || user.username,
      seatIndex: table.seats.length,
      isPlaying: !midRound,
      hasSeenHand: false,
      leftTable: false,
      sittingOut: false,
      waitingNextRound: midRound,
      currentStake: 0,
    });

    await table.save();
    return { table, alreadySeated: false };
  });
}

export async function startRound(tableId, userId) {
  return withTableLock(tableId, () =>
    runInTransaction(async (session) => {
      if (!userId) throw new Error("Only the host can start the round");

      const table = await Table.findById(tableId)
        .select("+seats.hand +serverSeed")
        .session(session);
      if (!table) throw new Error("Table not found");
      if (table.status === "betting") throw new Error("A round is already in progress");
      if (table.variantChoice) {
        throw new Error("Waiting for the round winner to choose the next game");
      }
      if (!table.seats[0]?.user.equals(userId)) {
        throw new Error("Only the host can start the round");
      }

      const activeSeated = table.seats.filter((s) => !s.leftTable);
      const eligibleIds = new Set();

      for (const seat of activeSeated) {
        if (!seat.username) {
          const u = await User.findById(seat.user).select("username").session(session);
          if (u?.username) seat.username = u.username;
        }
        const bal = await getBalance(seat.user, session);
        if (bal >= table.minStake) {
          eligibleIds.add(seat.user.toString());
        }
      }

      if (eligibleIds.size < 2) {
        throw new Error("Need at least 2 eligible players with enough coins to start");
      }

      // Remove leftTable seats and reindex only once we know the round can start
      table.seats = activeSeated;
      table.seats.forEach((s, i) => {
        s.seatIndex = i;
      });

      const activeVariant = getVariantConfig(table.nextVariant || "classic");
      const { serverSeed, serverSeedHash } = generateSeedPair();
      const clientSeed = `table-${table._id}`;
      const nonce = table.roundNumber + 1;

      const { hands, remainingDeckOrder } = dealHands({
        serverSeed,
        clientSeed,
        nonce,
        playerCount: eligibleIds.size,
        cardsPerPlayer: activeVariant.cardsPerPlayer,
      });

      let pot = 0;
      let handIdx = 0;
      for (const seat of table.seats) {
        seat.hasSeenHand = false;
        seat.currentStake = 0;
        seat.hand = [];
        seat.waitingNextRound = false;

        if (eligibleIds.has(seat.user.toString())) {
          await deductStake(seat.user, table.minStake, session);
          seat.hand = hands[handIdx++];
          seat.isPlaying = true;
          seat.sittingOut = false;
          seat.currentStake = table.minStake;
          pot += table.minStake;
        } else {
          seat.isPlaying = false;
          seat.sittingOut = true;
        }
      }

      const firstTurnIndex = table.seats.findIndex((s) => s.isPlaying);

      table.status = "betting";
      table.pot = pot;
      table.roundNumber = nonce;
      table.currentTurnSeatIndex = firstTurnIndex;
      table.serverSeed = serverSeed;
      table.serverSeedHash = serverSeedHash;
      table.clientSeed = clientSeed;
      table.nonce = nonce;
      table.sideShow = null;
      table.turnEndsAt = new Date(Date.now() + TURN_TIMEOUT_MS);

      // Selected variant applies to this one round; next round resets to Classic
      table.variant = activeVariant.id;
      table.nextVariant = "classic";
      table.variantChoice = null;
      table.jokerCard = activeVariant.usesJokerCard ? remainingDeckOrder[0] || null : null;

      await table.save({ session });
      return table;
    })
  );
}

export async function chooseVariant(tableId, userId, variantId) {
  return withTableLock(tableId, async () => {
    const table = await Table.findById(tableId);
    if (!table) throw new Error("Table not found");
    const seated = table.seats.find((s) => s.user.equals(userId) && !s.leftTable);
    if (!seated) throw new Error("You are not seated at this table");
    if (!table.variantChoice) throw new Error("No game choice is currently pending");
    if (table.variantChoice.roundNumber !== table.roundNumber) {
      throw new Error("Game choice is no longer valid for this round");
    }
    if (!table.variantChoice.userId.equals(userId)) {
      throw new Error("Only the round winner can choose the next game");
    }
    if (!isKnownVariant(variantId)) {
      throw new Error("Unknown game variant");
    }

    table.nextVariant = variantId;
    table.variantChoice = null;
    await table.save();
    return { table, variantId, byDefault: false };
  });
}

export async function expireVariantChoice(tableId, expectedRoundNumber) {
  return withTableLock(tableId, async () => {
    const table = await Table.findById(tableId);
    if (
      !table ||
      !table.variantChoice ||
      table.variantChoice.roundNumber !== expectedRoundNumber
    ) {
      return null;
    }

    table.nextVariant = "classic";
    table.variantChoice = null;
    await table.save();
    return { table, variantId: "classic", byDefault: true };
  });
}

export async function seeHand(tableId, userId) {
  return withTableLock(tableId, async () => {
    const table = await Table.findById(tableId).select("+seats.hand");
    if (!table) throw new Error("Table not found");
    const seat = table.seats.find((s) => s.user.equals(userId) && !s.leftTable);
    if (!seat) throw new Error("You are not seated at this table");
    if (table.status !== "betting") throw new Error("No round in progress");
    if (!seat.isPlaying) throw new Error("You are not active in this round");
    if (!seat.hand?.length) throw new Error("No hand dealt");

    if (!seat.hasSeenHand) {
      seat.hasSeenHand = true;
      await table.save();
    }
    return { table, hand: seat.hand };
  });
}

export async function getSeenHand(tableId, userId) {
  return withTableLock(tableId, async () => {
    const table = await Table.findById(tableId).select("+seats.hand");
    if (!table) return null;
    const seat = table.seats.find((s) => s.user.equals(userId) && !s.leftTable);
    if (!seat) throw new Error("You are not seated at this table");
    if (table.status === "betting" && seat.isPlaying && seat.hasSeenHand && seat.hand?.length) {
      return seat.hand;
    }
    return null;
  });
}

/**
 * Valid actions: "bet" (Chaal) and "fold".
 * Blind bets cost minStake, seen bets cost minStake * 2.
 */
export async function placeBet(tableId, userId, { action }) {
  return withTableLock(tableId, () =>
    runInTransaction(async (session) => {
      const table = await Table.findById(tableId)
        .select("+seats.hand +serverSeed")
        .session(session);
      if (!table) throw new Error("Table not found");

      const seatIndex = table.seats.findIndex((s) => s.user.equals(userId) && !s.leftTable);
      if (seatIndex === -1) throw new Error("You are not seated at this table");
      if (table.status !== "betting") throw new Error("Betting is not open");
      if (table.sideShow) throw new Error("Cannot act while a side-show is pending");
      if (table.currentTurnSeatIndex !== seatIndex) throw new Error("Not your turn");

      const seat = table.seats[seatIndex];
      if (!seat.isPlaying) throw new Error("You have already folded");

      if (action === "fold") {
        seat.isPlaying = false;
      } else if (action === "bet") {
        const amount = table.minStake * (seat.hasSeenHand ? 2 : 1);
        await deductStake(userId, amount, session);
        seat.currentStake += amount;
        table.pot += amount;
      } else {
        throw new Error("Invalid action");
      }

      const stillIn = table.seats.filter((s) => s.isPlaying);
      if (stillIn.length === 1) {
        const { roundResult } = await settleRound({
          table,
          winnerSeat: stillIn[0],
          reason: "fold",
          session,
        });
        const { table: savedTable, deleted } = await saveOrDeleteTable(table, session);
        return { table: savedTable, deleted, roundResult, turnChanged: false };
      }

      advanceTurn(table);
      table.turnEndsAt = new Date(Date.now() + TURN_TIMEOUT_MS);
      await table.save({ session });
      return { table, deleted: false, roundResult: null, turnChanged: true };
    })
  );
}

export async function requestSideShow(tableId, requesterId) {
  return withTableLock(tableId, () =>
    runInTransaction(async (session) => {
      const table = await Table.findById(tableId).session(session);
      if (!table) throw new Error("Table not found");
      if (table.status !== "betting") {
        throw new Error("Side-show is only available during betting");
      }
      if (table.sideShow) {
        throw new Error("A side-show is already pending");
      }

      const requesterIndex = table.seats.findIndex(
        (s) => s.user.equals(requesterId) && !s.leftTable
      );
      if (requesterIndex === -1) throw new Error("You are not seated at this table");
      if (table.currentTurnSeatIndex !== requesterIndex) throw new Error("Not your turn");

      const requester = table.seats[requesterIndex];
      if (!requester.isPlaying) throw new Error("You have already folded");
      if (!requester.hasSeenHand) {
        throw new Error("You must see your hand before requesting a side-show");
      }

      const activeSeats = table.seats.filter((s) => s.isPlaying);
      if (activeSeats.length < 3) {
        throw new Error("Side-show requires at least 3 active players");
      }

      const target = findPreviousActiveSeat(table, requesterIndex);
      if (!target || target.user.equals(requesterId)) {
        throw new Error("No other active player to side-show with");
      }
      if (!target.hasSeenHand) {
        throw new Error("The other player hasn't seen their hand yet");
      }

      const cost = table.minStake * 2;
      await deductStake(requesterId, cost, session);
      requester.currentStake += cost;
      table.pot += cost;

      const expiresAt = new Date(Date.now() + SIDE_SHOW_TIMEOUT_MS);
      table.sideShow = {
        roundNumber: table.roundNumber,
        requester: requester.user,
        target: target.user,
        expiresAt,
      };
      table.turnEndsAt = null;

      await table.save({ session });
      return {
        table,
        requesterId: requester.user,
        requesterUsername: requester.username || "",
        targetId: target.user,
        targetUsername: target.username || "",
        roundNumber: table.roundNumber,
        expiresAt,
      };
    })
  );
}

export async function resolveSideShow(tableId, responderUserId, accepted) {
  return withTableLock(tableId, () =>
    runInTransaction(async (session) => {
      const table = await Table.findById(tableId)
        .select("+seats.hand +serverSeed")
        .session(session);
      if (!table) throw new Error("Table not found");
      if (table.status !== "betting") throw new Error("No round in progress");

      const responderSeat = table.seats.find(
        (s) => s.user.equals(responderUserId) && !s.leftTable
      );
      if (!responderSeat) throw new Error("You are not seated at this table");

      const pending = table.sideShow;
      if (!pending) throw new Error("No pending side-show request");
      if (pending.roundNumber !== table.roundNumber) {
        throw new Error("Side-show request is no longer valid for this round");
      }
      if (!pending.target.equals(responderUserId)) {
        throw new Error("Only the target player can respond to this side-show");
      }

      const requesterIndex = table.seats.findIndex((s) => s.user.equals(pending.requester));
      const requesterSeat = table.seats[requesterIndex];
      const targetSeat = responderSeat;

      if (!requesterSeat || !requesterSeat.isPlaying || !targetSeat.isPlaying) {
        throw new Error("Side-show participants are no longer active");
      }

      table.sideShow = null;
      table.currentTurnSeatIndex = requesterIndex;

      if (!accepted) {
        advanceTurn(table);
        table.turnEndsAt = new Date(Date.now() + TURN_TIMEOUT_MS);
        await table.save({ session });
        return {
          accepted: false,
          loserId: null,
          loserUsername: null,
          requesterId: requesterSeat.user,
          targetId: targetSeat.user,
          privateHands: null,
          table,
          deleted: false,
          roundResult: null,
        };
      }

      const variantConfig = getVariantConfig(table.variant);
      const evalCtx = { jokerCard: table.jokerCard };
      const requesterEval = variantConfig.evaluate(requesterSeat.hand, evalCtx);
      const targetEval = variantConfig.evaluate(targetSeat.hand, evalCtx);
      const cmp = variantConfig.compare(requesterEval, targetEval);

      // Tie is a loss for the requester
      const loserSeat = cmp > 0 ? targetSeat : requesterSeat;
      loserSeat.isPlaying = false;

      const privateHands = {
        requesterId: requesterSeat.user,
        requesterUsername: requesterSeat.username || "",
        requesterHand: requesterSeat.hand,
        targetId: targetSeat.user,
        targetUsername: targetSeat.username || "",
        targetHand: targetSeat.hand,
      };

      const stillIn = table.seats.filter((s) => s.isPlaying);
      if (stillIn.length === 1) {
        const { roundResult } = await settleRound({
          table,
          winnerSeat: stillIn[0],
          reason: "fold",
          session,
        });
        const { table: savedTable, deleted } = await saveOrDeleteTable(table, session);
        return {
          accepted: true,
          loserId: loserSeat.user,
          loserUsername: loserSeat.username || "",
          requesterId: requesterSeat.user,
          targetId: targetSeat.user,
          privateHands,
          table: savedTable,
          deleted,
          roundResult,
        };
      }

      advanceTurn(table);
      table.turnEndsAt = new Date(Date.now() + TURN_TIMEOUT_MS);
      await table.save({ session });
      return {
        accepted: true,
        loserId: loserSeat.user,
        loserUsername: loserSeat.username || "",
        requesterId: requesterSeat.user,
        targetId: targetSeat.user,
        privateHands,
        table,
        deleted: false,
        roundResult: null,
      };
    })
  );
}

export async function expireSideShow(tableId, expectedRoundNumber) {
  return withTableLock(tableId, async () => {
    const table = await Table.findById(tableId);
    if (
      !table ||
      table.status !== "betting" ||
      !table.sideShow ||
      table.sideShow.roundNumber !== expectedRoundNumber
    ) {
      return null;
    }

    const { requester, target } = table.sideShow;
    const requesterIndex = table.seats.findIndex((s) => s.user.equals(requester));
    table.sideShow = null;

    if (requesterIndex !== -1) {
      table.currentTurnSeatIndex = requesterIndex;
    }
    advanceTurn(table);
    table.turnEndsAt = new Date(Date.now() + TURN_TIMEOUT_MS);
    await table.save();

    return { table, requesterId: requester, targetId: target };
  });
}

export async function autoFoldCurrentPlayer(
  tableId,
  expectedRoundNumber,
  expectedTurnSeatIndex
) {
  return withTableLock(tableId, () =>
    runInTransaction(async (session) => {
      const table = await Table.findById(tableId)
        .select("+seats.hand +serverSeed")
        .session(session);
      if (!table || table.status !== "betting" || table.sideShow) return null;
      if (expectedRoundNumber !== undefined && table.roundNumber !== expectedRoundNumber) {
        return null;
      }
      if (
        expectedTurnSeatIndex !== undefined &&
        table.currentTurnSeatIndex !== expectedTurnSeatIndex
      ) {
        return null;
      }

      const seat = table.seats[table.currentTurnSeatIndex];
      if (!seat || !seat.isPlaying) return null;

      seat.isPlaying = false;

      const stillIn = table.seats.filter((s) => s.isPlaying);
      if (stillIn.length === 1) {
        const { roundResult } = await settleRound({
          table,
          winnerSeat: stillIn[0],
          reason: "fold",
          session,
        });
        const { table: savedTable, deleted } = await saveOrDeleteTable(table, session);
        return { table: savedTable, deleted, roundResult, turnChanged: false };
      }

      advanceTurn(table);
      table.turnEndsAt = new Date(Date.now() + TURN_TIMEOUT_MS);
      await table.save({ session });
      return { table, deleted: false, roundResult: null, turnChanged: true };
    })
  );
}

export async function requestShowdown(tableId, userId) {
  return withTableLock(tableId, () =>
    runInTransaction(async (session) => {
      if (!userId) throw new Error("User is required");

      const table = await Table.findById(tableId)
        .select("+seats.hand +serverSeed")
        .session(session);
      if (!table) throw new Error("Table not found");
      if (table.status !== "betting") throw new Error("Betting is not open");
      if (table.sideShow) throw new Error("Cannot call Show while a side-show is pending");

      const seatIndex = table.seats.findIndex((s) => s.user.equals(userId) && !s.leftTable);
      if (seatIndex === -1) throw new Error("You are not seated at this table");

      const callerSeat = table.seats[seatIndex];
      if (!callerSeat.isPlaying) throw new Error("You have already folded");
      if (table.currentTurnSeatIndex !== seatIndex) throw new Error("Not your turn");

      const activeSeats = table.seats.filter((s) => s.isPlaying);
      if (activeSeats.length !== 2) {
        throw new Error("Show is only allowed when exactly 2 players are active");
      }

      const cost = table.minStake * (callerSeat.hasSeenHand ? 2 : 1);
      await deductStake(userId, cost, session);
      callerSeat.currentStake += cost;
      table.pot += cost;

      const opponentSeat = activeSeats.find((s) => !s.user.equals(userId));
      const variantConfig = getVariantConfig(table.variant);
      const evalCtx = { jokerCard: table.jokerCard };
      const callerEval = variantConfig.evaluate(callerSeat.hand, evalCtx);
      const opponentEval = variantConfig.evaluate(opponentSeat.hand, evalCtx);
      const cmp = variantConfig.compare(callerEval, opponentEval);

      // Caller must strictly win; on an exact tie the caller loses
      const winnerSeat = cmp > 0 ? callerSeat : opponentSeat;

      const { roundResult, showdownHands } = await settleRound({
        table,
        winnerSeat,
        reason: "showdown",
        session,
      });

      const { table: savedTable, deleted } = await saveOrDeleteTable(table, session);

      return {
        winnerId: roundResult.winnerId,
        winnerUsername: roundResult.winnerUsername,
        amount: roundResult.amount,
        serverSeed: roundResult.serverSeed,
        hands: showdownHands,
        table: savedTable,
        deleted,
        roundResult,
      };
    })
  );
}

export async function leaveTable(tableId, userId, { requireSeated = false } = {}) {
  return withTableLock(tableId, () =>
    runInTransaction(async (session) => {
      const table = await Table.findById(tableId)
        .select("+seats.hand +serverSeed")
        .session(session);
      if (!table) {
        if (requireSeated) throw new Error("Table not found");
        return null;
      }

      const seatIndex = table.seats.findIndex((s) => s.user.equals(userId) && !s.leftTable);
      if (seatIndex === -1) {
        if (requireSeated) throw new Error("You are not seated at this table");
        return null;
      }

      const seat = table.seats[seatIndex];
      seat.leftTable = true;

      let turnChanged = false;
      let sideShowCleared = false;
      let variantChoiceDefaulted = false;
      let roundResult = null;

      if (
        table.sideShow &&
        (table.sideShow.requester.equals(userId) || table.sideShow.target.equals(userId))
      ) {
        table.sideShow = null;
        sideShowCleared = true;
      }

      if (table.variantChoice && table.variantChoice.userId.equals(userId)) {
        table.variantChoice = null;
        table.nextVariant = "classic";
        variantChoiceDefaulted = true;
      }

      if (table.status === "betting") {
        if (seat.isPlaying) {
          seat.isPlaying = false;
          const stillIn = table.seats.filter((s) => s.isPlaying);
          if (stillIn.length === 1) {
            const settled = await settleRound({
              table,
              winnerSeat: stillIn[0],
              reason: "fold",
              session,
            });
            roundResult = settled.roundResult;
          } else if (table.currentTurnSeatIndex === seatIndex) {
            advanceTurn(table);
            table.turnEndsAt = new Date(Date.now() + TURN_TIMEOUT_MS);
            turnChanged = true;
          } else if (sideShowCleared) {
            table.turnEndsAt = new Date(Date.now() + TURN_TIMEOUT_MS);
            turnChanged = true;
          }
        } else if (sideShowCleared) {
          table.turnEndsAt = new Date(Date.now() + TURN_TIMEOUT_MS);
          turnChanged = true;
        }
      }

      if (table.status !== "betting") {
        table.seats = table.seats.filter((s) => !s.leftTable);
        table.seats.forEach((s, i) => {
          s.seatIndex = i;
        });
        if (table.currentTurnSeatIndex >= table.seats.length) {
          table.currentTurnSeatIndex = 0;
        }
      }

      const { table: savedTable, deleted } = await saveOrDeleteTable(table, session);
      return {
        table: savedTable,
        deleted,
        roundResult,
        turnChanged,
        sideShowCleared,
        variantChoiceDefaulted,
      };
    })
  );
}

export async function recoverRunningTables() {
  const stuck = await Table.find({
    $or: [{ status: "betting" }, { variantChoice: { $ne: null } }],
  }).select("_id");
  const recovered = [];

  for (const { _id } of stuck) {
    const res = await withTableLock(_id, () =>
      runInTransaction(async (session) => {
        const doc = await Table.findById(_id)
          .select("+seats.hand +serverSeed")
          .session(session);
        if (!doc) return null;

        if (doc.status === "betting") {
          for (const seat of doc.seats) {
            if (seat.currentStake > 0) {
              await creditPayout(seat.user, seat.currentStake, session);
            }
            seat.currentStake = 0;
            seat.hasSeenHand = false;
            seat.hand = [];
            seat.isPlaying = true;
            seat.sittingOut = false;
            seat.waitingNextRound = false;
          }

          doc.seats = doc.seats.filter((s) => !s.leftTable);
          doc.seats.forEach((s, i) => {
            s.seatIndex = i;
          });

          doc.pot = 0;
          doc.status = "waiting";
          doc.currentTurnSeatIndex = 0;
          doc.serverSeed = undefined;
          doc.serverSeedHash = undefined;
          doc.clientSeed = undefined;
          doc.sideShow = null;
          doc.turnEndsAt = null;
          doc.variant = "classic";
          doc.nextVariant = "classic";
          doc.variantChoice = null;
          doc.jokerCard = null;

          const { table: saved } = await saveOrDeleteTable(doc, session);
          return saved ? { table: saved, wasRunning: true } : null;
        }

        if (doc.variantChoice) {
          doc.variantChoice = null;
          doc.nextVariant = "classic";
          await doc.save({ session });
          return { table: doc, wasRunning: false };
        }

        return null;
      })
    );

    if (res?.wasRunning && res.table) {
      recovered.push(res.table);
    }
  }

  return recovered;
}