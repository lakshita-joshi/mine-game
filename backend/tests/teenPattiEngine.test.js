import { jest } from "@jest/globals";
import mongoose from "mongoose";
import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import User from "../models/User.js";
import Table from "../models/Table.js";
import GameSession from "../models/GameSession.js";
import tableRoutes from "../routes/tableRoutes.js";
import { signToken } from "../utils/jwt.js";
import {
  joinTable,
  startRound,
  chooseVariant,
  expireVariantChoice,
  seeHand,
  placeBet,
  requestShowdown,
  requestSideShow,
  resolveSideShow,
  leaveTable,
} from "../services/teenpattiEngine.js";
import { createTeenPattiSocketManager } from "../sockets/teenpattiSocket.js";
import { clearAllTableTimers } from "../utils/turnTimers.js";

let replSet;

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());
}, 60000);

afterAll(async () => {
  await mongoose.disconnect();
  if (replSet) await replSet.stop();
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Table.deleteMany({}),
    GameSession.deleteMany({}),
  ]);
});

async function createUser(username, coins = 1000, extra = {}) {
  return User.create({
    username,
    email: `${username.toLowerCase()}-${Math.random().toString(36).slice(2)}@test.com`,
    passwordHash: "hashed",
    coins,
    ...extra,
  });
}

async function createTable(opts = {}) {
  return Table.create({
    tableName: opts.tableName || "Test Table",
    minStake: opts.minStake ?? 10,
    maxSeats: opts.maxSeats ?? 6,
  });
}

async function totalCoinsAndPot(users, tableId) {
  const freshUsers = await User.find({ _id: { $in: users.map((u) => u._id) } });
  const userSum = freshUsers.reduce((sum, u) => sum + u.coins, 0);
  const table = tableId ? await Table.findById(tableId) : null;
  return userSum + (table?.pot ?? 0);
}

function createMockIo() {
  const roomEvents = [];
  const socketEvents = [];
  let nextSocketId = 1;

  const io = {
    to(room) {
      return {
        emit(event, payload) {
          roomEvents.push({ room, event, payload });
        },
      };
    },
    clearEvents() {
      roomEvents.length = 0;
      socketEvents.length = 0;
    },
    roomEvents,
    socketEvents,
  };

  function connectSocket(user) {
    const handlers = {};
    const rooms = new Set();
    const socket = {
      id: `sock-${nextSocketId++}`,
      userId: user._id.toString(),
      username: user.username,
      on(event, fn) {
        handlers[event] = fn;
      },
      join(room) {
        rooms.add(room);
      },
      leave(room) {
        rooms.delete(room);
      },
      emit(event, payload) {
        socketEvents.push({ socketId: this.id, userId: this.userId, event, payload });
      },
      rooms,
      async trigger(event, payload) {
        return handlers[event]?.(payload);
      },
    };
    return socket;
  }

  return { io, connectSocket };
}

describe("Teen Patti Engine & Socket Phase 1", () => {
  test("1. Five simultaneous Show calls pay the pot once and conserve coins", async () => {
    const alice = await createUser("alice", 500);
    const bob = await createUser("bob", 500);
    const table = await createTable({ minStake: 10 });
    const initialTotal = await totalCoinsAndPot([alice, bob], table._id);

    await joinTable(table._id, alice._id);
    await joinTable(table._id, bob._id);
    await startRound(table._id, alice._id);

    const results = await Promise.allSettled([
      requestShowdown(table._id, alice._id),
      requestShowdown(table._id, alice._id),
      requestShowdown(table._id, alice._id),
      requestShowdown(table._id, alice._id),
      requestShowdown(table._id, alice._id),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(4);
    expect(fulfilled[0].value.amount).toBe(30); // 20 boot + 10 blind show cost
    expect(await totalCoinsAndPot([alice, bob], table._id)).toBe(initialTotal);

    const sessions = await GameSession.find({ gameType: "teenpatti" }).select("+serverSeed +gameData");
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((s) => s.status === "cashed_out")).toHaveLength(1);
    expect(sessions.filter((s) => s.status === "busted")).toHaveLength(1);
    expect(sessions[0].serverSeed).toBe(fulfilled[0].value.serverSeed);

    clearAllTableTimers(table._id);
  });

  test("2. Two simultaneous Start calls charge one boot per player", async () => {
    const alice = await createUser("alice", 500);
    const bob = await createUser("bob", 500);
    const table = await createTable({ minStake: 25 });
    const initialTotal = await totalCoinsAndPot([alice, bob], table._id);

    await joinTable(table._id, alice._id);
    await joinTable(table._id, bob._id);

    const results = await Promise.allSettled([
      startRound(table._id, alice._id),
      startRound(table._id, alice._id),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);

    const freshAlice = await User.findById(alice._id);
    const freshBob = await User.findById(bob._id);
    const freshTable = await Table.findById(table._id);
    expect(freshAlice.coins).toBe(475);
    expect(freshBob.coins).toBe(475);
    expect(freshTable.pot).toBe(50);
    expect(await totalCoinsAndPot([alice, bob], table._id)).toBe(initialTotal);
  });

  test("3. A broke player sits out or aborts start without anyone losing coins", async () => {
    const alice = await createUser("alice", 100);
    const bob = await createUser("bob", 100);
    const charlie = await createUser("charlie", 100);
    const table = await createTable({ minStake: 20 });

    await joinTable(table._id, alice._id);
    await joinTable(table._id, bob._id);
    await joinTable(table._id, charlie._id);

    // Make bob broke before round starts
    await User.findByIdAndUpdate(bob._id, { coins: 5 });
    const total3 = await totalCoinsAndPot([alice, bob, charlie], table._id);

    const started = await startRound(table._id, alice._id);
    expect(started.pot).toBe(40);
    expect(started.seats[1].isPlaying).toBe(false);
    expect(started.seats[1].sittingOut).toBe(true);
    expect(started.seats[1].currentStake).toBe(0);
    expect((await User.findById(bob._id)).coins).toBe(5);
    expect(await totalCoinsAndPot([alice, bob, charlie], table._id)).toBe(total3);

    // Finish round via fold (charlie wins and picks classic)
    await placeBet(table._id, alice._id, { action: "fold" });
    await chooseVariant(table._id, charlie._id, "classic");
    expect(await totalCoinsAndPot([alice, bob, charlie], table._id)).toBe(total3);

    // Now make charlie broke too (only 1 eligible player left) -> start must fail & charge nobody
    await User.findByIdAndUpdate(charlie._id, { coins: 5 });
    const aliceBefore = (await User.findById(alice._id)).coins;
    await expect(startRound(table._id, alice._id)).rejects.toThrow(/2 eligible/i);
    expect((await User.findById(alice._id)).coins).toBe(aliceBefore);
  });

  test("4. A mid-round joiner cannot act or win, and already-seated refresh works on full table", async () => {
    const alice = await createUser("alice", 200);
    const bob = await createUser("bob", 200);
    const charlie = await createUser("charlie", 200);
    const table = await createTable({ minStake: 10, maxSeats: 3 });
    const initialTotal = await totalCoinsAndPot([alice, bob, charlie], table._id);

    await joinTable(table._id, alice._id);
    await joinTable(table._id, bob._id);
    await startRound(table._id, alice._id);

    // Charlie joins mid-round (table is now full at 3/3)
    const { table: afterJoin } = await joinTable(table._id, charlie._id);
    const charlieSeat = afterJoin.seats.find((s) => s.user.equals(charlie._id));
    expect(charlieSeat.isPlaying).toBe(false);
    expect(charlieSeat.waitingNextRound).toBe(true);

    // Refreshing on a full table must succeed (already seated checked before maxSeats)
    const { alreadySeated } = await joinTable(table._id, alice._id);
    expect(alreadySeated).toBe(true);

    // Mid-round joiner cannot act
    await expect(seeHand(table._id, charlie._id)).rejects.toThrow();
    await expect(placeBet(table._id, charlie._id, { action: "bet" })).rejects.toThrow();
    await expect(requestShowdown(table._id, charlie._id)).rejects.toThrow();

    // Alice folds -> Bob wins pot, not Charlie
    const foldRes = await placeBet(table._id, alice._id, { action: "fold" });
    expect(foldRes.roundResult.winnerId.toString()).toBe(bob._id.toString());
    expect((await User.findById(charlie._id)).coins).toBe(200);
    expect(await totalCoinsAndPot([alice, bob, charlie], table._id)).toBe(initialTotal);
  });

  test("5. Invalid, unauthorized, or repeated side-show responses are rejected; tie folds requester", async () => {
    const alice = await createUser("alice", 500);
    const bob = await createUser("bob", 500);
    const charlie = await createUser("charlie", 500);
    const table = await createTable({ minStake: 10 });
    const initialTotal = await totalCoinsAndPot([alice, bob, charlie], table._id);

    await joinTable(table._id, alice._id);
    await joinTable(table._id, bob._id);
    await joinTable(table._id, charlie._id);
    await startRound(table._id, alice._id);

    // No pending side-show -> rejected
    await expect(resolveSideShow(table._id, bob._id, true)).rejects.toThrow(/No pending side-show/i);

    // All see hands; Alice bets, Bob requests side-show with Alice (previous active)
    await seeHand(table._id, alice._id);
    await seeHand(table._id, bob._id);
    await seeHand(table._id, charlie._id);
    await placeBet(table._id, alice._id, { action: "bet" });

    // Force identical hands for Alice and Bob to verify tie loses for requester (Bob)
    await Table.updateOne(
      { _id: table._id },
      {
        $set: {
          "seats.0.hand": [
            { rank: "A", suit: "S" },
            { rank: "K", suit: "H" },
            { rank: "Q", suit: "D" },
          ],
          "seats.1.hand": [
            { rank: "A", suit: "C" },
            { rank: "K", suit: "D" },
            { rank: "Q", suit: "S" },
          ],
        },
      }
    );

    const reqRes = await requestSideShow(table._id, bob._id);
    expect(reqRes.targetId.toString()).toBe(alice._id.toString());

    // Wrong user (Charlie) tries to respond -> rejected
    await expect(resolveSideShow(table._id, charlie._id, true)).rejects.toThrow(/Only the target/i);

    // Target (Alice) accepts -> tie makes requester (Bob) fold, turn moves to Charlie
    const res = await resolveSideShow(table._id, alice._id, true);
    expect(res.accepted).toBe(true);
    expect(res.loserId.toString()).toBe(bob._id.toString());
    expect(res.table.currentTurnSeatIndex).toBe(2);

    // Repeated response -> rejected
    await expect(resolveSideShow(table._id, alice._id, true)).rejects.toThrow(/No pending side-show/i);
    expect(await totalCoinsAndPot([alice, bob, charlie], table._id)).toBe(initialTotal);
  });

  test("6 & 7. No hand reaches unseen player; Show rejected with 3 active players; fold reveals serverSeed", async () => {
    const alice = await createUser("alice", 500);
    const bob = await createUser("bob", 500);
    const charlie = await createUser("charlie", 500);
    const table = await createTable({ minStake: 10 });
    const initialTotal = await totalCoinsAndPot([alice, bob, charlie], table._id);

    const { io, connectSocket } = createMockIo();
    const manager = createTeenPattiSocketManager(io);

    const sAlice = connectSocket(alice);
    const sBob = connectSocket(bob);
    const sCharlie = connectSocket(charlie);
    [sAlice, sBob, sCharlie].forEach((s) => manager.registerSocketHandlers(s));

    await sAlice.trigger("teenpatti:join", { tableId: table._id.toString() });
    await sBob.trigger("teenpatti:join", { tableId: table._id.toString() });
    await sCharlie.trigger("teenpatti:join", { tableId: table._id.toString() });

    io.clearEvents();
    await sAlice.trigger("teenpatti:start", { tableId: table._id.toString() });

    // No private-hand emitted at start!
    expect(io.roomEvents.filter((e) => e.event === "teenpatti:private-hand")).toHaveLength(0);
    // Public update never contains hand or serverSeed
    const updateEv = io.roomEvents.find((e) => e.event === "teenpatti:update");
    expect(updateEv.payload.serverSeed).toBeUndefined();
    expect(updateEv.payload.seats[0].hand).toBeUndefined();

    // request-hand before See emits nothing
    io.clearEvents();
    await sAlice.trigger("teenpatti:request-hand", { tableId: table._id.toString() });
    expect(io.socketEvents.filter((e) => e.event === "teenpatti:private-hand")).toHaveLength(0);

    // Show with 3 active players is rejected
    await sAlice.trigger("teenpatti:showdown", { tableId: table._id.toString() });
    expect(io.socketEvents.some((e) => e.event === "teenpatti:error" && /2 players/.test(e.payload.error))).toBe(true);

    // Only Alice presses See -> only user:alice receives private-hand
    io.clearEvents();
    await sAlice.trigger("teenpatti:see-hand", { tableId: table._id.toString() });
    const handEvents = io.roomEvents.filter((e) => e.event === "teenpatti:private-hand");
    expect(handEvents).toHaveLength(1);
    expect(handEvents[0].room).toBe(`user:${alice._id}`);
    expect(handEvents[0].payload.hand).toHaveLength(3);

    // Now request-hand returns cards for Alice (who saw) but not Bob (who didn't)
    io.clearEvents();
    await sAlice.trigger("teenpatti:request-hand", { tableId: table._id.toString() });
    await sBob.trigger("teenpatti:request-hand", { tableId: table._id.toString() });
    expect(io.socketEvents.filter((e) => e.event === "teenpatti:private-hand")).toHaveLength(1);
    expect(io.socketEvents[0].userId).toBe(alice._id.toString());

    // Fold down to 1 winner -> round-result includes serverSeed
    await sAlice.trigger("teenpatti:bet", { tableId: table._id.toString(), action: "fold" });
    io.clearEvents();
    await sBob.trigger("teenpatti:bet", { tableId: table._id.toString(), action: "fold" });
    const roundResEv = io.roomEvents.find((e) => e.event === "teenpatti:round-result");
    expect(roundResEv).toBeDefined();
    expect(roundResEv.payload.serverSeed).toMatch(/^[a-f0-9]{64}$/);
    expect(await totalCoinsAndPot([alice, bob, charlie], table._id)).toBe(initialTotal);

    clearAllTableTimers(table._id);
  });

  test("8. Missing and malformed payloads and bad IDs do not crash socket handlers or HTTP API", async () => {
    const alice = await createUser("alice", 500);
    const bannedUser = await createUser("banned", 500, { isBanned: true });
    const { io, connectSocket } = createMockIo();
    const manager = createTeenPattiSocketManager(io);
    const sAlice = connectSocket(alice);
    manager.registerSocketHandlers(sAlice);

    // Missing / malformed socket payloads emit teenpatti:error instead of throwing
    for (const bad of [undefined, null, {}, { tableId: "not-an-id" }, { tableId: 123 }]) {
      io.clearEvents();
      await sAlice.trigger("teenpatti:join", bad);
      await sAlice.trigger("teenpatti:start", bad);
      await sAlice.trigger("teenpatti:see-hand", bad);
      await sAlice.trigger("teenpatti:bet", bad);
      await sAlice.trigger("teenpatti:showdown", bad);
      await sAlice.trigger("teenpatti:leave", bad);
      await sAlice.trigger("teenpatti:request-hand", bad);
      await sAlice.trigger("teenpatti:sideshow-request", bad);
      await sAlice.trigger("teenpatti:sideshow-respond", bad);
      expect(io.socketEvents.filter((e) => e.event === "teenpatti:error")).toHaveLength(9);
    }

    // HTTP GET /api/tables/:id with invalid ObjectId returns 404, banned user gets 403
    const testApp = express();
    testApp.use(express.json());
    testApp.use(cookieParser());
    testApp.use("/api/tables", tableRoutes);

    const aliceToken = signToken({ userId: alice._id.toString(), role: "user" });
    const badRes = await request(testApp)
      .get("/api/tables/not-an-object-id")
      .set("Cookie", [`token=${aliceToken}`]);
    expect(badRes.status).toBe(404);

    const bannedToken = signToken({ userId: bannedUser._id.toString(), role: "user" });
    const bannedRes = await request(testApp)
      .get("/api/tables")
      .set("Cookie", [`token=${bannedToken}`]);
    expect(bannedRes.status).toBe(403);
  });

  test("9. Reconnect within 30 s keeps the player in the round", async () => {
    const alice = await createUser("alice", 500);
    const bob = await createUser("bob", 500);
    const table = await createTable({ minStake: 10 });
    const initialTotal = await totalCoinsAndPot([alice, bob], table._id);

    const scheduled = [];
    const origSetTimeout = global.setTimeout;
    const origClearTimeout = global.clearTimeout;
    const cleared = new Set();

    const setTimeoutSpy = jest.spyOn(global, "setTimeout").mockImplementation((fn, ms) => {
      const handle = { fn, ms, id: scheduled.length + 1 };
      scheduled.push(handle);
      return handle;
    });
    const clearTimeoutSpy = jest.spyOn(global, "clearTimeout").mockImplementation((handle) => {
      if (handle?.id) cleared.add(handle.id);
    });

    try {
      const { io, connectSocket } = createMockIo();
      const manager = createTeenPattiSocketManager(io);

      const sAlice1 = connectSocket(alice);
      const sBob = connectSocket(bob);
      manager.registerSocketHandlers(sAlice1);
      manager.registerSocketHandlers(sBob);

      await sAlice1.trigger("teenpatti:join", { tableId: table._id.toString() });
      await sBob.trigger("teenpatti:join", { tableId: table._id.toString() });
      await sAlice1.trigger("teenpatti:start", { tableId: table._id.toString() });

      const turnTimerCount = scheduled.length;
      expect(turnTimerCount).toBeGreaterThanOrEqual(1);

      // Alice disconnects (e.g. page refresh) -> schedules 30s disconnect removal
      sAlice1.trigger("disconnect");
      const disconnectTimer = scheduled.slice(turnTimerCount).find((t) => t.ms === 30000);
      expect(disconnectTimer).toBeDefined();

      // Alice reconnects before 30s -> clears the disconnect timer while turn timer keeps running
      const sAlice2 = connectSocket(alice);
      manager.registerSocketHandlers(sAlice2);
      await sAlice2.trigger("teenpatti:join", { tableId: table._id.toString() });
      expect(cleared.has(disconnectTimer.id)).toBe(true);
      expect(cleared.has(scheduled[turnTimerCount - 1].id)).toBe(false);

      // Table is still betting with both seats active
      let freshTable = await Table.findById(table._id);
      expect(freshTable.status).toBe("betting");
      expect(freshTable.seats.every((s) => s.isPlaying && !s.leftTable)).toBe(true);

      // If Bob disconnects and never reconnects, firing his 30s timer removes him & settles to Alice
      const beforeBobDc = scheduled.length;
      sBob.trigger("disconnect");
      const bobDisconnectTimer = scheduled.slice(beforeBobDc).find((t) => t.ms === 30000);
      expect(bobDisconnectTimer).toBeDefined();
      await bobDisconnectTimer.fn();

      freshTable = await Table.findById(table._id);
      expect(freshTable.status).toBe("finished");
      expect(freshTable.seats).toHaveLength(1);
      expect(freshTable.seats[0].user.toString()).toBe(alice._id.toString());
      expect(await totalCoinsAndPot([alice, bob], table._id)).toBe(initialTotal);
    } finally {
      setTimeoutSpy.mockRestore();
      clearTimeoutSpy.mockRestore();
      global.setTimeout = origSetTimeout;
      global.clearTimeout = origClearTimeout;
      clearAllTableTimers(table._id);
    }
  });

  test("10. Startup recovery refunds a running round and creates no GameSession", async () => {
    const alice = await createUser("alice", 500);
    const bob = await createUser("bob", 500);
    const table = await createTable({ minStake: 15 });
    const initialTotal = await totalCoinsAndPot([alice, bob], table._id);

    await joinTable(table._id, alice._id);
    await joinTable(table._id, bob._id);
    await startRound(table._id, alice._id);
    await placeBet(table._id, alice._id, { action: "bet" }); // Alice put 30, Bob put 15, pot = 45

    const { io } = createMockIo();
    const manager = createTeenPattiSocketManager(io);
    const recovered = await manager.recoverOnStartup();

    expect(recovered).toHaveLength(1);
    const freshTable = await Table.findById(table._id).select("+serverSeed");
    expect(freshTable.status).toBe("waiting");
    expect(freshTable.pot).toBe(0);
    expect(freshTable.serverSeed).toBeUndefined();
    expect(freshTable.seats.every((s) => s.currentStake === 0)).toBe(true);

    expect((await User.findById(alice._id)).coins).toBe(500);
    expect((await User.findById(bob._id)).coins).toBe(500);
    expect(await GameSession.countDocuments({ gameType: "teenpatti" })).toBe(0);
    expect(await totalCoinsAndPot([alice, bob], table._id)).toBe(initialTotal);

    clearAllTableTimers(table._id);
  });

  test("11. Explicit leave removes player immediately and deletes empty tables", async () => {
    const alice = await createUser("alice", 300);
    const bob = await createUser("bob", 300);
    const table = await createTable({ minStake: 10 });
    const initialTotal = await totalCoinsAndPot([alice, bob], table._id);

    await joinTable(table._id, alice._id);
    await joinTable(table._id, bob._id);
    await startRound(table._id, alice._id);

    // Alice leaves mid-round -> folded immediately, Bob wins pot, Alice removed post-round
    const res1 = await leaveTable(table._id, alice._id, { requireSeated: true });
    expect(res1.roundResult.winnerId.toString()).toBe(bob._id.toString());
    expect(res1.table.seats).toHaveLength(1);
    expect(res1.table.seats[0].user.toString()).toBe(bob._id.toString());
    expect(res1.table.seats[0].seatIndex).toBe(0);

    // Bob leaves -> table deleted
    const res2 = await leaveTable(table._id, bob._id, { requireSeated: true });
    expect(res2.deleted).toBe(true);
    expect(await Table.findById(table._id)).toBeNull();
    expect(await totalCoinsAndPot([alice, bob], null)).toBe(initialTotal);

    clearAllTableTimers(table._id);
  });

  test("12. Phase 2: only winner can choose, choice lasts one round, timeout gives Classic", async () => {
    const alice = await createUser("alice", 500);
    const bob = await createUser("bob", 500);
    const table = await createTable({ minStake: 10 });
    const initialTotal = await totalCoinsAndPot([alice, bob], table._id);

    const { io, connectSocket } = createMockIo();
    const manager = createTeenPattiSocketManager(io);
    const sAlice = connectSocket(alice);
    const sBob = connectSocket(bob);
    manager.registerSocketHandlers(sAlice);
    manager.registerSocketHandlers(sBob);

    await sAlice.trigger("teenpatti:join", { tableId: table._id.toString() });
    await sBob.trigger("teenpatti:join", { tableId: table._id.toString() });

    // Round 1 is always Classic
    await sAlice.trigger("teenpatti:start", { tableId: table._id.toString() });
    let fresh = await Table.findById(table._id);
    expect(fresh.variant).toBe("classic");

    // Alice folds -> Bob wins Round 1 and gets variant-offer
    io.clearEvents();
    await sAlice.trigger("teenpatti:bet", { tableId: table._id.toString(), action: "fold" });
    const offerEv = io.roomEvents.find((e) => e.event === "teenpatti:variant-offer");
    expect(offerEv).toBeDefined();
    expect(offerEv.payload.chooserId.toString()).toBe(bob._id.toString());
    expect(offerEv.payload.variants).toHaveLength(10);

    // Host cannot start while variantChoice is pending
    await sAlice.trigger("teenpatti:start", { tableId: table._id.toString() });
    expect(
      io.socketEvents.some((e) => e.event === "teenpatti:error" && /choose the next game/i.test(e.payload.error))
    ).toBe(true);

    // Non-winner (Alice) cannot choose
    io.clearEvents();
    await sAlice.trigger("teenpatti:choose-variant", {
      tableId: table._id.toString(),
      variantId: "best_of_5",
    });
    expect(
      io.socketEvents.some((e) => e.event === "teenpatti:error" && /Only the round winner/i.test(e.payload.error))
    ).toBe(true);

    // Unknown variant is rejected
    io.clearEvents();
    await sBob.trigger("teenpatti:choose-variant", {
      tableId: table._id.toString(),
      variantId: "unknown_game",
    });
    expect(
      io.socketEvents.some((e) => e.event === "teenpatti:error" && /Unknown game variant/i.test(e.payload.error))
    ).toBe(true);

    // Winner (Bob) chooses Best of Five
    io.clearEvents();
    await sBob.trigger("teenpatti:choose-variant", {
      tableId: table._id.toString(),
      variantId: "best_of_5",
    });
    const chosenEv = io.roomEvents.find((e) => e.event === "teenpatti:variant-chosen");
    expect(chosenEv.payload).toEqual({ variantId: "best_of_5", byDefault: false });

    // Round 2 deals 5 cards each under best_of_5 and resets nextVariant to classic
    await sAlice.trigger("teenpatti:start", { tableId: table._id.toString() });
    fresh = await Table.findById(table._id).select("+seats.hand");
    expect(fresh.variant).toBe("best_of_5");
    expect(fresh.nextVariant).toBe("classic");
    expect(fresh.seats[0].hand).toHaveLength(5);
    expect(fresh.seats[1].hand).toHaveLength(5);

    // Showdown includes usedIndices and handName
    io.clearEvents();
    await sAlice.trigger("teenpatti:showdown", { tableId: table._id.toString() });
    const sdEv = io.roomEvents.find((e) => e.event === "teenpatti:showdown-result");
    expect(sdEv.payload.hands[0].usedIndices).toHaveLength(3);
    expect(sdEv.payload.hands[0].handName).toBeTruthy();

    // Timeout on Round 2 choice defaults back to Classic for Round 3
    const expired = await expireVariantChoice(table._id, fresh.roundNumber);
    expect(expired.variantId).toBe("classic");
    expect(expired.byDefault).toBe(true);

    await sAlice.trigger("teenpatti:start", { tableId: table._id.toString() });
    fresh = await Table.findById(table._id).select("+seats.hand");
    expect(fresh.variant).toBe("classic");
    expect(fresh.seats[0].hand).toHaveLength(3);
    expect(await totalCoinsAndPot([alice, bob], table._id)).toBe(initialTotal);

    clearAllTableTimers(table._id);
  });

  test("13. Phase 2: Joker deals turned-up jokerCard and winner leaving resets to Classic", async () => {
    const alice = await createUser("alice", 500);
    const bob = await createUser("bob", 500);
    const charlie = await createUser("charlie", 500);
    const table = await createTable({ minStake: 10 });
    const initialTotal = await totalCoinsAndPot([alice, bob, charlie], table._id);

    await joinTable(table._id, alice._id);
    await joinTable(table._id, bob._id);
    await joinTable(table._id, charlie._id);

    await startRound(table._id, alice._id);
    // Alice and Bob fold -> Charlie wins
    await placeBet(table._id, alice._id, { action: "fold" });
    await placeBet(table._id, bob._id, { action: "fold" });

    // Charlie picks Joker
    await chooseVariant(table._id, charlie._id, "joker");
    const jokerRound = await startRound(table._id, alice._id);
    expect(jokerRound.variant).toBe("joker");
    expect(jokerRound.jokerCard).toBeTruthy();
    expect(jokerRound.jokerCard.rank).toBeTruthy();

    // Charlie wins again, then leaves while choosing -> nextVariant defaults to classic
    await placeBet(table._id, alice._id, { action: "fold" });
    await placeBet(table._id, bob._id, { action: "fold" });

    const leaveRes = await leaveTable(table._id, charlie._id, { requireSeated: true });
    expect(leaveRes.variantChoiceDefaulted).toBe(true);
    expect(leaveRes.table.variantChoice).toBeNull();
    expect(leaveRes.table.nextVariant).toBe("classic");

    // Host can immediately start Round 3 as Classic
    const round3 = await startRound(table._id, alice._id);
    expect(round3.variant).toBe("classic");
    expect(round3.jokerCard).toBeNull();
    expect(await totalCoinsAndPot([alice, bob, charlie], table._id)).toBe(initialTotal);

    clearAllTableTimers(table._id);
  });
});