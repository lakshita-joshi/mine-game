import User from "../models/User.js";

const WELCOME_BONUS = 1000;
const BASE_BONUS = 50;
const STREAK_BONUS_PER_DAY = 10;
const MAX_STREAK_BONUS_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export class AlreadyClaimedError extends Error {
  constructor(message = "Daily bonus already claimed") {
    super(message);
    this.statusCode = 400;
  }
}

export async function claimDailyBonus(userId) {
  const user = await User.findById(userId);
  if (!user) {
    const err = new Error("User not found");
    err.statusCode = 404;
    throw err;
  }

  const now = Date.now();
  const last = user.lastDailyClaim ? user.lastDailyClaim.getTime() : 0;
  const hoursSinceLast = (now - last) / (1000 * 60 * 60);

  if (last && hoursSinceLast < 24) {
    throw new AlreadyClaimedError("Daily bonus already claimed");
  }

  const newStreak = last && hoursSinceLast <= 48 ? user.dailyStreak + 1 : 1;
  const streakDays = Math.min(newStreak, MAX_STREAK_BONUS_DAYS);
  const bonus = BASE_BONUS + streakDays * STREAK_BONUS_PER_DAY;
  const cutoff = new Date(now - DAY_MS);

  const updated = await User.findOneAndUpdate(
    {
      _id: userId,
      $or: [{ lastDailyClaim: null }, { lastDailyClaim: { $lte: cutoff } }],
    },
    {
      $inc: { coins: bonus },
      $set: { dailyStreak: newStreak, lastDailyClaim: new Date(now) },
    },
    { new: true }
  );

  if (!updated) {
    throw new AlreadyClaimedError("Daily bonus already claimed");
  }

  return {
    bonus,
    newStreak,
    coins: updated.coins,
    nextClaimAt: new Date(now + DAY_MS).toISOString(),
  };
}

export async function claimWelcomeBonus(userId) {
  const updated = await User.findOneAndUpdate(
    { _id: userId, welcomeBonusClaimed: { $ne: true } },
    {
      $inc: { coins: WELCOME_BONUS },
      $set: { welcomeBonusClaimed: true },
    },
    { new: true }
  );

  if (!updated) {
    const exists = await User.exists({ _id: userId });
    if (!exists) {
      const err = new Error("User not found");
      err.statusCode = 404;
      throw err;
    }
    throw new AlreadyClaimedError("Welcome bonus already claimed");
  }

  return {
    bonus: WELCOME_BONUS,
    coins: updated.coins,
    welcomeBonusClaimed: true,
  };
}

export async function getPromotionsStatus(userId) {
  const user = await User.findById(userId).select(
    "coins welcomeBonusClaimed lastDailyClaim dailyStreak"
  );
  if (!user) {
    const err = new Error("User not found");
    err.statusCode = 404;
    throw err;
  }

  const now = Date.now();
  const lastMs = user.lastDailyClaim ? user.lastDailyClaim.getTime() : 0;
  const hoursSinceLast = lastMs ? (now - lastMs) / (1000 * 60 * 60) : Infinity;
  const dailyEligible = !lastMs || hoursSinceLast >= 24;
  const currentStreak = lastMs && hoursSinceLast <= 48 ? user.dailyStreak : 0;
  const nextStreak = dailyEligible ? currentStreak + 1 : currentStreak;
  const nextBonus =
    BASE_BONUS +
    Math.min(Math.max(1, nextStreak), MAX_STREAK_BONUS_DAYS) * STREAK_BONUS_PER_DAY;

  return {
    welcome: {
      amount: WELCOME_BONUS,
      claimed: Boolean(user.welcomeBonusClaimed),
      eligible: !user.welcomeBonusClaimed,
    },
    daily: {
      baseAmount: BASE_BONUS,
      perDayBonus: STREAK_BONUS_PER_DAY,
      maxStreakDays: MAX_STREAK_BONUS_DAYS,
      streak: currentStreak,
      nextBonus,
      eligible: dailyEligible,
      claimedToday: !dailyEligible,
      nextClaimAt: !dailyEligible && lastMs ? new Date(lastMs + DAY_MS).toISOString() : null,
      lastDailyClaim: user.lastDailyClaim ? user.lastDailyClaim.toISOString() : null,
    },
  };
}