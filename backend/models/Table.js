import mongoose from "mongoose";

const cardSchema = new mongoose.Schema(
  {
    rank: { type: String, required: true },
    suit: { type: String, required: true },
  },
  { _id: false }
);

const seatSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    username: { type: String, default: "" },
    seatIndex: { type: Number, required: true },
    hand: { type: [cardSchema], select: false }, // hidden until showdown/see
    isPlaying: { type: Boolean, default: true }, // false once folded, sitting out, or waiting
    hasSeenHand: { type: Boolean, default: false },
    leftTable: { type: Boolean, default: false },
    sittingOut: { type: Boolean, default: false }, // insufficient coins at round start
    waitingNextRound: { type: Boolean, default: false }, // joined mid-round
    currentStake: { type: Number, default: 0 }, // total chips this player has put in, this round
  },
  { _id: false }
);

const sideShowSchema = new mongoose.Schema(
  {
    roundNumber: { type: Number, required: true },
    requester: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    target: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    expiresAt: { type: Date, required: true },
  },
  { _id: false }
);

const variantChoiceSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    username: { type: String, default: "" },
    expiresAt: { type: Date, required: true },
    roundNumber: { type: Number, required: true },
  },
  { _id: false }
);

const tableSchema = new mongoose.Schema(
  {
    tableName: { type: String, required: true },
    minStake: { type: Number, required: true, default: 10 },
    maxSeats: { type: Number, default: 6, min: 2, max: 6 },
    status: {
      type: String,
      enum: ["waiting", "dealing", "betting", "showdown", "finished"],
      default: "waiting",
    },
    seats: { type: [seatSchema], default: [] },
    pot: { type: Number, default: 0 },
    currentTurnSeatIndex: { type: Number, default: 0 },
    roundNumber: { type: Number, default: 0 },
    turnEndsAt: { type: Date, default: null },
    sideShow: { type: sideShowSchema, default: null },

    // Game variant state (Phase 2)
    variant: { type: String, default: "classic" },
    nextVariant: { type: String, default: "classic" },
    variantChoice: { type: variantChoiceSchema, default: null },
    jokerCard: { type: cardSchema, default: null },

    // Provably-fair fields — same pattern as Mines/Crash
    serverSeed: { type: String, select: false },
    serverSeedHash: { type: String },
    clientSeed: { type: String },
    nonce: { type: Number, default: 0 },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
  }
);

export default mongoose.model("Table", tableSchema);