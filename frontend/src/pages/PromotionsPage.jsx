import React, { useEffect, useState, useCallback } from "react";
import { Gift, Flame, CheckCircle2, Clock, AlertTriangle, Coins } from "lucide-react";
import NavBar from "../components/layout/NavBar.jsx";
import BottomNav from "../components/layout/BottomNav.jsx";
import Badge from "../components/ui/Badge.jsx";
import { walletApi } from "../api/minesApi.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";

const DAY_MS = 24 * 60 * 60 * 1000;
const STREAK_DAYS = [1, 2, 3, 4, 5, 6, 7];

function formatCountdown(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hrs = String(Math.floor(totalSec / 3600)).padStart(2, "0");
  const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, "0");
  const secs = String(totalSec % 60).padStart(2, "0");
  return `${hrs}:${mins}:${secs}`;
}

function buildFallbackStatus(user) {
  const lastMs = user?.lastDailyClaim ? new Date(user.lastDailyClaim).getTime() : 0;
  const hoursSince = lastMs ? (Date.now() - lastMs) / (1000 * 60 * 60) : Infinity;
  const dailyEligible = !lastMs || hoursSince >= 24;
  const streak = lastMs && hoursSince <= 48 ? user?.dailyStreak ?? 0 : 0;
  const nextDay = Math.min(7, Math.max(1, dailyEligible ? streak + 1 : streak));

  return {
    welcome: {
      amount: 1000,
      claimed: Boolean(user?.welcomeBonusClaimed),
      eligible: !user?.welcomeBonusClaimed,
    },
    daily: {
      baseAmount: 50,
      perDayBonus: 10,
      maxStreakDays: 7,
      streak,
      nextBonus: 50 + nextDay * 10,
      eligible: dailyEligible,
      claimedToday: !dailyEligible,
      nextClaimAt: !dailyEligible && lastMs ? new Date(lastMs + DAY_MS).toISOString() : null,
      lastDailyClaim: user?.lastDailyClaim || null,
    },
  };
}

export default function PromotionsPage() {
  const { user, setCoins, refreshUser } = useAuth();
  const addToast = useToast();

  const [promo, setPromo] = useState(() => buildFallbackStatus(user));
  const [loading, setLoading] = useState(true);
  const [claimingWelcome, setClaimingWelcome] = useState(false);
  const [claimingDaily, setClaimingDaily] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const loadPromotions = useCallback(async () => {
    try {
      const data = await walletApi.promotions();
      setPromo(data);
      setError("");
    } catch (err) {
      setError(err.message || "Could not load promotions");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPromotions();
  }, [loadPromotions]);

  useEffect(() => {
    if (!promo?.daily?.nextClaimAt) return undefined;
    const endMs = new Date(promo.daily.nextClaimAt).getTime();
    if (Number.isNaN(endMs)) return undefined;

    const id = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= endMs) {
        loadPromotions();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [promo?.daily?.nextClaimAt, loadPromotions]);

  async function handleClaimWelcome() {
    if (claimingWelcome || !promo.welcome.eligible) return;
    setClaimingWelcome(true);
    setError("");
    try {
      const res = await walletApi.claimWelcome();
      setCoins(res.coins);
      setPromo((prev) => ({
        ...prev,
        welcome: { ...prev.welcome, claimed: true, eligible: false },
      }));
      addToast(`Welcome bonus claimed! +${res.bonus.toLocaleString()} coins`, "success");
      refreshUser();
    } catch (err) {
      const msg = err.message || "Could not claim welcome bonus";
      setError(msg);
      addToast(msg, "error");
      loadPromotions();
    } finally {
      setClaimingWelcome(false);
    }
  }

  async function handleClaimDaily() {
    if (claimingDaily || !promo.daily.eligible) return;
    setClaimingDaily(true);
    setError("");
    try {
      const res = await walletApi.claimDaily();
      setCoins(res.coins);
      const nextClaimAt =
        res.nextClaimAt || new Date(Date.now() + DAY_MS).toISOString();
      const nextStreak = res.newStreak;
      const nextDay = Math.min(7, nextStreak + 1);
      setPromo((prev) => ({
        ...prev,
        daily: {
          ...prev.daily,
          streak: nextStreak,
          nextBonus: 50 + nextDay * 10,
          eligible: false,
          claimedToday: true,
          nextClaimAt,
          lastDailyClaim: new Date().toISOString(),
        },
      }));
      addToast(
        `Daily bonus claimed! +${res.bonus.toLocaleString()} coins (${nextStreak}d streak)`,
        "success"
      );
      refreshUser();
    } catch (err) {
      const msg = err.message || "Could not claim daily bonus";
      setError(msg);
      addToast(msg, "error");
      loadPromotions();
    } finally {
      setClaimingDaily(false);
    }
  }

  const nextClaimMs = promo.daily.nextClaimAt
    ? Math.max(0, new Date(promo.daily.nextClaimAt).getTime() - now)
    : 0;
  const dailyReady = promo.daily.eligible && nextClaimMs === 0;
  const welcomeReady = promo.welcome.eligible;
  const activeStreakDays = Math.min(promo.daily.streak || 0, 7);

  return (
    <div className="min-h-screen w-full bg-void pb-20 sm:pb-0">
      <NavBar />

      <main className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-chalk">Promotions</h1>
            <p className="mt-0.5 font-mono text-xs text-fog">
              Bonuses, streaks, and rewards
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-gold/20 bg-elevated px-3 py-1.5">
            <Coins size={16} strokeWidth={1.75} className="text-gold" aria-hidden="true" />
            <span className="font-mono text-xs text-fog">Balance:</span>
            <span className="font-mono text-sm font-bold text-gold">
              {(user?.coins ?? 0).toLocaleString()}
            </span>
          </div>
        </div>

        {error && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-loss/30 bg-loss/5 px-4 py-2.5 font-mono text-xs text-loss">
            <AlertTriangle size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          {/* Welcome Bonus */}
          <div
            className={`relative overflow-hidden rounded-2xl border bg-elevated p-5 ${
              welcomeReady ? "border-gold/25" : "border-rim"
            }`}
          >
            {welcomeReady && (
              <div className="absolute right-0 top-0 h-20 w-20 rounded-full bg-gold/6 blur-2xl" />
            )}
            <div className="relative flex h-full flex-col justify-between">
              <div>
                <div className="mb-3 flex items-start justify-between gap-2">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-gold/20 bg-gold/10">
                    <Gift size={24} strokeWidth={1.75} className="text-gold" aria-hidden="true" />
                  </div>
                  <Badge variant={welcomeReady ? "new" : "popular"}>
                    {welcomeReady ? "New" : "Claimed"}
                  </Badge>
                </div>
                <h2 className="font-display text-base font-semibold text-chalk">
                  Welcome Bonus
                </h2>
                <p className="mt-1.5 font-mono text-xs text-fog">
                  Claim a one-time {promo.welcome.amount.toLocaleString()} free coins reward for joining VaultPlay.
                </p>

                <div className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-gold/20 bg-void/50 px-2.5 py-1">
                  <Coins size={16} strokeWidth={1.75} className="text-gold" aria-hidden="true" />
                  <span className="font-mono text-xs font-bold text-gold">
                    +{promo.welcome.amount.toLocaleString()} coins
                  </span>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-fog/70">
                  {promo.welcome.claimed ? "Status: Redeemed" : "One-time offer"}
                </span>
                <button
                  type="button"
                  onClick={handleClaimWelcome}
                  disabled={loading || claimingWelcome || !welcomeReady}
                  className={[
                    "inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-display text-xs font-semibold transition-all",
                    welcomeReady && !loading
                      ? "bg-gradient-to-r from-gold to-gold-deep text-void shadow-[0_0_10px_rgba(245,200,66,0.2)] hover:shadow-[0_0_18px_rgba(245,200,66,0.35)]"
                      : "cursor-not-allowed border border-rim bg-raised text-fog",
                  ].join(" ")}
                >
                  {promo.welcome.claimed ? (
                    <>
                      <CheckCircle2 size={16} strokeWidth={1.75} className="text-win" aria-hidden="true" />
                      Claimed
                    </>
                  ) : claimingWelcome ? (
                    "Claiming…"
                  ) : (
                    `Claim +${promo.welcome.amount.toLocaleString()}`
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Daily Bonus Streak */}
          <div
            className={`relative overflow-hidden rounded-2xl border bg-elevated p-5 ${
              dailyReady ? "border-gold/25" : "border-rim"
            }`}
          >
            {dailyReady && (
              <div className="absolute right-0 top-0 h-20 w-20 rounded-full bg-gold/6 blur-2xl" />
            )}
            <div className="relative flex h-full flex-col justify-between">
              <div>
                <div className="mb-3 flex items-start justify-between gap-2">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-gold/20 bg-gold/10">
                    <Flame size={24} strokeWidth={1.75} className="text-gold" aria-hidden="true" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    {promo.daily.streak > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-gold/25 bg-gold/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-gold">
                        {promo.daily.streak}d streak
                      </span>
                    )}
                    <Badge variant={dailyReady ? "hot" : "popular"}>
                      {dailyReady ? "Ready" : "Active"}
                    </Badge>
                  </div>
                </div>
                <h2 className="font-display text-base font-semibold text-chalk">
                  Daily Bonus Streak
                </h2>
                <p className="mt-1.5 font-mono text-xs text-fog">
                  Claim once every 24h and build up to a 7-day streak ({promo.daily.baseAmount + promo.daily.perDayBonus}–{promo.daily.baseAmount + promo.daily.maxStreakDays * promo.daily.perDayBonus} coins/day).
                </p>

                {/* 7-day streak meter */}
                <div className="mt-3 grid grid-cols-7 gap-1">
                  {STREAK_DAYS.map((day) => {
                    const completed = day <= activeStreakDays;
                    const isNext = dailyReady && day === Math.min(7, activeStreakDays + 1);
                    const reward = promo.daily.baseAmount + day * promo.daily.perDayBonus;
                    return (
                      <div
                        key={day}
                        title={`Day ${day}: +${reward} coins`}
                        className={[
                          "rounded-lg border px-1 py-1 text-center font-mono transition-colors",
                          completed
                            ? "border-gold/50 bg-gold/15 text-gold"
                            : isNext
                            ? "border-gold/30 bg-gold/5 text-chalk"
                            : "border-rim bg-void/40 text-fog",
                        ].join(" ")}
                      >
                        <span className="block text-[9px]">D{day}</span>
                        <span className="block text-[10px] font-semibold">{reward}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between gap-2">
                {!dailyReady && nextClaimMs > 0 ? (
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-fog">
                    <Clock size={16} strokeWidth={1.75} className="text-gold/80" aria-hidden="true" />
                    Next in {formatCountdown(nextClaimMs)}
                  </span>
                ) : (
                  <span className="font-mono text-[10px] uppercase tracking-wider text-fog/70">
                    Resets every 24h
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleClaimDaily}
                  disabled={loading || claimingDaily || !dailyReady}
                  className={[
                    "inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-display text-xs font-semibold transition-all",
                    dailyReady && !loading
                      ? "bg-gradient-to-r from-gold to-gold-deep text-void shadow-[0_0_10px_rgba(245,200,66,0.2)] hover:shadow-[0_0_18px_rgba(245,200,66,0.35)]"
                      : "cursor-not-allowed border border-rim bg-raised text-fog",
                  ].join(" ")}
                >
                  {!dailyReady ? (
                    <>
                      <CheckCircle2 size={16} strokeWidth={1.75} className="text-win" aria-hidden="true" />
                      Claimed
                    </>
                  ) : claimingDaily ? (
                    "Claiming…"
                  ) : (
                    `Claim +${promo.daily.nextBonus}`
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>

      <BottomNav />
    </div>
  );
}
