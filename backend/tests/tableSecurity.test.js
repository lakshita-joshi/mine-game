import mongoose from "mongoose";
import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import User from "../models/User.js";
import Table from "../models/Table.js";
import tableRoutes from "../routes/tableRoutes.js";
import { signToken } from "../utils/jwt.js";
import { joinTable, startRound } from "../services/teenpattiEngine.js";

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
  await Promise.all([User.deleteMany({}), Table.deleteMany({})]);
});

async function createUser(username, coins = 1000) {
  return User.create({
    username,
    email: `${username.toLowerCase()}-${Math.random().toString(36).slice(2)}@test.com`,
    passwordHash: "hashed",
    coins,
  });
}

describe("Table API security regression tests", () => {
  test("GET /api/tables/:id and GET /api/tables do not leak hands, serverSeed, or remainingDeckOrder during a live round", async () => {
    const alice = await createUser("alice", 500);
    const bob = await createUser("bob", 500);
    const charlie = await createUser("charlie", 500);
    const outsider = await createUser("outsider", 500);

    const table = await Table.create({
      tableName: "Secret Cards Test",
      minStake: 10,
      maxSeats: 6,
    });

    await joinTable(table._id, alice._id);
    await joinTable(table._id, bob._id);
    await joinTable(table._id, charlie._id);

    await startRound(table._id, alice._id);

    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use("/api/tables", tableRoutes);

    const seatedToken = signToken({ userId: bob._id.toString(), role: "user" });
    const outsiderToken = signToken({ userId: outsider._id.toString(), role: "user" });

    // 1. Seated player calling GET /api/tables/:id
    const seatedRes = await request(app)
      .get(`/api/tables/${table._id}`)
      .set("Cookie", [`token=${seatedToken}`]);
    expect(seatedRes.status).toBe(200);
    const seatedJson = JSON.stringify(seatedRes.body);
    expect(seatedJson).not.toContain('"hand"');
    expect(seatedJson).not.toContain('"serverSeed"');
    expect(seatedJson).not.toContain('"remainingDeckOrder"');

    // Verify expected public seat metadata is still present
    expect(seatedRes.body.table.seats).toHaveLength(3);
    expect(seatedRes.body.table.seats[0]).toHaveProperty("username");
    expect(seatedRes.body.table.seats[0]).toHaveProperty("seatIndex");

    // 2. Non-seated logged-in user calling GET /api/tables/:id
    const outsiderRes = await request(app)
      .get(`/api/tables/${table._id}`)
      .set("Cookie", [`token=${outsiderToken}`]);
    expect(outsiderRes.status).toBe(200);
    const outsiderJson = JSON.stringify(outsiderRes.body);
    expect(outsiderJson).not.toContain('"hand"');
    expect(outsiderJson).not.toContain('"serverSeed"');
    expect(outsiderJson).not.toContain('"remainingDeckOrder"');

    // 3. List endpoint GET /api/tables
    const listRes = await request(app)
      .get("/api/tables")
      .set("Cookie", [`token=${outsiderToken}`]);
    expect(listRes.status).toBe(200);
    const listJson = JSON.stringify(listRes.body);
    expect(listJson).not.toContain('"hand"');
    expect(listJson).not.toContain('"serverSeed"');
    expect(listJson).not.toContain('"remainingDeckOrder"');
  });
});
