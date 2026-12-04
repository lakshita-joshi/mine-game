import mongoose from "mongoose";
import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import User from "../models/User.js";
import walletRoutes from "../routes/walletRoutes.js";
import { signToken } from "../utils/jwt.js";

let replSet;

function createApp() {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/wallet", walletRoutes);
  return app;
}

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || "promo-test-secret";
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());
}, 60000);

afterAll(async () => {
  await mongoose.disconnect();
  if (replSet) await replSet.stop();
});

beforeEach(async () => {
  await User.deleteMany({});
});

async function createAuthedUser(overrides = {}) {
  const user = await User.create({
    username: `u_${Math.random().toString(36).slice(2, 8)}`,
    email: `${Math.random().toString(36).slice(2)}@test.com`,
    passwordHash: "hashed",
    coins: 1000,
    ...overrides,
  });
  const token = signToken({ userId: user._id.toString() });
  return { user, cookie: `token=${token}` };
}

describe("Promotions & Wallet Bonus API", () => {
  test("GET /api/wallet/promotions returns welcome and daily eligibility for a new user", async () => {
    const app = createApp();
    const { cookie } = await createAuthedUser();

    const res = await request(app)
      .get("/api/wallet/promotions")
      .set("Cookie", [cookie]);

    expect(res.status).toBe(200);
    expect(res.body.welcome).toEqual({
      amount: 1000,
      claimed: false,
      eligible: true,
    });
    expect(res.body.daily).toMatchObject({
      streak: 0,
      nextBonus: 60,
      eligible: true,
      claimedToday: false,
      nextClaimAt: null,
    });
  });

  test("POST /api/wallet/claim-welcome credits +1000 coins once and rejects duplicate or concurrent claims", async () => {
    const app = createApp();
    const { user, cookie } = await createAuthedUser({ coins: 1000 });

    const [r1, r2] = await Promise.all([
      request(app).post("/api/wallet/claim-welcome").set("Cookie", [cookie]),
      request(app).post("/api/wallet/claim-welcome").set("Cookie", [cookie]),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 400]);

    const successRes = r1.status === 200 ? r1 : r2;
    expect(successRes.body).toEqual({
      bonus: 1000,
      coins: 2000,
      welcomeBonusClaimed: true,
    });

    const freshUser = await User.findById(user._id);
    expect(freshUser.coins).toBe(2000);
    expect(freshUser.welcomeBonusClaimed).toBe(true);

    const statusRes = await request(app)
      .get("/api/wallet/promotions")
      .set("Cookie", [cookie]);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.welcome).toEqual({
      amount: 1000,
      claimed: true,
      eligible: false,
    });
  });

  test("POST /api/wallet/claim-daily enforces 24h cooldown and increments/resets 7-day streak", async () => {
    const app = createApp();
    const { user, cookie } = await createAuthedUser({ coins: 1000 });

    // Day 1 claim -> +60
    const first = await request(app)
      .post("/api/wallet/claim-daily")
      .set("Cookie", [cookie]);
    expect(first.status).toBe(200);
    expect(first.body.bonus).toBe(60);
    expect(first.body.newStreak).toBe(1);
    expect(first.body.coins).toBe(1060);

    // Repeat immediately -> 400
    const repeat = await request(app)
      .post("/api/wallet/claim-daily")
      .set("Cookie", [cookie]);
    expect(repeat.status).toBe(400);

    // Promotions reflects cooldown
    const cooldownStatus = await request(app)
      .get("/api/wallet/promotions")
      .set("Cookie", [cookie]);
    expect(cooldownStatus.status).toBe(200);
    expect(cooldownStatus.body.daily.eligible).toBe(false);
    expect(cooldownStatus.body.daily.claimedToday).toBe(true);
    expect(cooldownStatus.body.daily.streak).toBe(1);
    expect(cooldownStatus.body.daily.nextClaimAt).toBeTruthy();

    // Simulate 30h ago -> streak increments to 2 (+70)
    await User.updateOne(
      { _id: user._id },
      { $set: { lastDailyClaim: new Date(Date.now() - 30 * 60 * 60 * 1000) } }
    );
    const day2 = await request(app)
      .post("/api/wallet/claim-daily")
      .set("Cookie", [cookie]);
    expect(day2.status).toBe(200);
    expect(day2.body.newStreak).toBe(2);
    expect(day2.body.bonus).toBe(70);
    expect(day2.body.coins).toBe(1130);

    // Simulate 60h ago -> streak resets to 1 (+60)
    await User.updateOne(
      { _id: user._id },
      { $set: { lastDailyClaim: new Date(Date.now() - 60 * 60 * 60 * 1000) } }
    );
    const reset = await request(app)
      .post("/api/wallet/claim-daily")
      .set("Cookie", [cookie]);
    expect(reset.status).toBe(200);
    expect(reset.body.newStreak).toBe(1);
    expect(reset.body.bonus).toBe(60);
    expect(reset.body.coins).toBe(1190);
  });
});
