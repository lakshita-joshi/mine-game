import User from "../models/User.js";

export class InsufficientFundsError extends Error {
  constructor() {
    super("Insufficient coin balance");
    this.name = "InsufficientFundsError";
    this.statusCode = 400;
  }
}

export async function deductStake(userId, amount, session = null) {
  const options = { new: true };
  if (session) options.session = session;
  const user = await User.findOneAndUpdate(
    { _id: userId, coins: { $gte: amount } },
    { $inc: { coins: -amount } },
    options
  );
  if (!user) throw new InsufficientFundsError();
  return user.coins;
}

export async function creditPayout(userId, amount, session = null) {
  const options = { new: true };
  if (session) options.session = session;
  const user = await User.findOneAndUpdate(
    { _id: userId },
    { $inc: { coins: amount } },
    options
  );
  if (!user) throw new Error("User not found");
  return user.coins;
}

export async function getBalance(userId, session = null) {
  let query = User.findById(userId).select("coins");
  if (session) query = query.session(session);
  const user = await query;
  return user?.coins ?? 0;
}