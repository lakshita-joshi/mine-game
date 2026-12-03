import mongoose from "mongoose";
import { z } from "zod";
import Table from "../models/Table.js";

const createTableSchema = z.object({
  tableName: z.string().trim().min(1).max(40),
  minStake: z.number().int().min(1).max(10000).default(10),
  maxSeats: z.number().int().min(2).max(6).default(6),
});

export async function createTable(req, res) {
  try {
    const parsed = createTableSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0].message });
    }

    const table = await Table.create(parsed.data);
    return res.status(201).json({ table });
  } catch (err) {
    console.error("createTable failed:", err.message);
    return res.status(500).json({ error: "Failed to create table" });
  }
}

export async function listTables(req, res) {
  try {
    const tables = await Table.find({ status: { $in: ["waiting", "betting", "finished"] } })
      .sort({ createdAt: -1 })
      .limit(50)
      .select("tableName minStake maxSeats status seats.leftTable createdAt");

    const withCounts = tables.map((t) => ({
      _id: t._id,
      tableName: t.tableName,
      minStake: t.minStake,
      maxSeats: t.maxSeats,
      status: t.status,
      seatedCount: t.seats.filter((s) => !s.leftTable).length,
    }));

    return res.json({ tables: withCounts });
  } catch (err) {
    console.error("listTables failed:", err.message);
    return res.status(500).json({ error: "Failed to load tables" });
  }
}

export async function getTable(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ error: "Table not found" });
    }

    const table = await Table.findById(req.params.id).select(
      "tableName minStake maxSeats status pot currentTurnSeatIndex roundNumber turnEndsAt sideShow variant nextVariant variantChoice jokerCard seats.user seats.username seats.seatIndex seats.isPlaying seats.hasSeenHand seats.leftTable seats.sittingOut seats.waitingNextRound seats.currentStake"
    );
    if (!table) return res.status(404).json({ error: "Table not found" });
    return res.json({ table });
  } catch (err) {
    console.error("getTable failed:", err.message);
    return res.status(500).json({ error: "Failed to load table" });
  }
}