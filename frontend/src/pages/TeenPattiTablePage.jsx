import React, { useState, useEffect, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Eye, Flag, Trophy, LogOut, Clock, Volume2, VolumeX } from "lucide-react";
import NavBar from "../components/layout/NavBar.jsx";
import BottomNav from "../components/layout/BottomNav.jsx";
import GameIcon from "../components/ui/GameIcon.jsx";
import PlayingCard from "../components/teenpatti/PlayingCard.jsx";
import DealOverlay from "../components/teenpatti/DealOverlay.jsx";
import PotCounter from "../components/teenpatti/PotCounter.jsx";
import TeenPattiTable from "../components/teenpatti/TeenPattiTable.jsx";
import BetFeedbackOverlay from "../components/teenpatti/BetFeedbackOverlay.jsx";
import ActionButton from "../components/teenpatti/ActionButton.jsx";
import ShowdownPanel from "../components/teenpatti/ShowdownPanel.jsx";
import WinCelebrationOverlay from "../components/teenpatti/WinCelebrationOverlay.jsx";
import VariantPicker from "../components/teenpatti/VariantPicker.jsx";
import { useTeenPattiSocket } from "../hooks/useTeenPattiSocket.js";
import { useAuth } from "../context/AuthContext.jsx";
import {
  readMutedPreference,
  writeMutedPreference,
  attachAudioUnlockListener,
  playShuffleRiffle,
  playCardTick,
  playChipClink,
  playFlipWhoosh,
  playWinChime,
  playTurnTick,
} from "../utils/teenPattiAudio.js";

const RANK_VALS = {
  2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8,
  9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14,
};

function getWildIndicesForHand(hand, variantId, jokerCard) {
  if (!Array.isArray(hand) || hand.length === 0) return new Set();
  const wild = new Set();
  if (variantId === "ak47") {
    const ranks = new Set(["A", "K", "4", "7"]);
    hand.forEach((c, i) => {
      if (c && ranks.has(c.rank)) wild.add(i);
    });
  } else if (variantId === "love1942") {
    const ranks = new Set(["A", "9", "4", "2"]);
    hand.forEach((c, i) => {
      if (c && ranks.has(c.rank)) wild.add(i);
    });
  } else if (variantId === "joker" && jokerCard?.rank) {
    hand.forEach((c, i) => {
      if (c && c.rank === jokerCard.rank) wild.add(i);
    });
  } else if (variantId === "lowest_joker") {
    const vals = hand.map((c) => (c ? RANK_VALS[c.rank] ?? 99 : 99));
    const minVal = Math.min(...vals);
    vals.forEach((v, i) => {
      if (v === minVal) wild.add(i);
    });
  } else if (variantId === "highest_joker") {
    const vals = hand.map((c) => (c ? RANK_VALS[c.rank] ?? 0 : 0));
    const maxVal = Math.max(...vals);
    vals.forEach((v, i) => {
      if (v === maxVal) wild.add(i);
    });
  }
  return wild;
}

function createCelebrationParticles(iWon) {
  const count = iWon ? 32 : 16;
  const palette = iWon
    ? ["bg-gold", "bg-win", "bg-chalk", "bg-gold-deep"]
    : ["bg-gold/80", "bg-gold-deep/80"];
  return Array.from({ length: count }, (_, idx) => {
    const angle = idx * 2.3999632; // golden angle
    const radius = (iWon ? 44 : 28) + ((idx * 19) % (iWon ? 68 : 34));
    return {
      dx: Math.cos(angle) * radius,
      dy: Math.sin(angle) * radius * 0.85 - (iWon ? 16 : 8),
      scale: iWon ? 1.15 : 0.85,
      rotate: (idx % 2 === 0 ? 1 : -1) * (120 + (idx % 5) * 45),
      duration: iWon ? 1.15 + (idx % 4) * 0.08 : 0.95 + (idx % 3) * 0.08,
      delay: (idx % 6) * 0.03,
      w: iWon ? (idx % 2 === 0 ? 7 : 5) : 4,
      h: iWon ? (idx % 3 === 0 ? 10 : 5) : 4,
      colorClass: palette[idx % palette.length],
    };
  });
}

export default function TeenPattiTablePage() {
  const { tableId } = useParams();
  const { user, setCoins } = useAuth();
  const navigate = useNavigate();
  const shouldReduceMotion = useReducedMotion();
  const [now, setNow] = useState(() => Date.now());
  const [soundMuted, setSoundMuted] = useState(() => readMutedPreference());

  const {
    connected,
    table,
    myHand,
    showdownResult,
    roundResult,
    error,
    sideShowIncoming,
    sideShowOutcome,
    sideShowHands,
    variantOffer,
    variantNotice,
    dealEvent,
    startRound,
    bet,
    requestShowdown,
    seeHand,
    requestSideShow,
    respondToSideShow,
    chooseVariant,
    leaveTable,
    clearMyHand,
  } = useTeenPattiSocket(tableId, setCoins);

  const activeVariantChoice = table?.variantChoice ?? variantOffer ?? null;
  const prevRoundNumberRef = useRef(table?.roundNumber);

  const deckRef = useRef(null);
  const potRef = useRef(null);
  const handAreaRef = useRef(null);
  const handCardRefs = useRef({});
  const seatRefs = useRef({});
  const seatCardsRefs = useRef({});
  const bannerTitleRef = useRef(null);
  const dealTimeoutRef = useRef(null);
  const dealRafRef = useRef(null);
  const lastDealKeyRef = useRef(null);

  const prevSeatSnapRef = useRef({ roundNumber: null, status: null, byIndex: {} });
  const prevSideShowOutcomeRef = useRef(null);
  const betEffectTimeoutsRef = useRef([]);
  const soundTimersRef = useRef([]);
  const winTimerRef = useRef(null);
  const lastWinKeyRef = useRef(null);
  const lastTurnTickSecRef = useRef(null);
  const prevIsMyTurnRef = useRef(false);

  const [dealSequence, setDealSequence] = useState(null);
  const [shuffleKey, setShuffleKey] = useState(0);
  const [bootKey, setBootKey] = useState(0);
  const [jokerAnim, setJokerAnim] = useState({ key: 0, delaySec: 0 });
  const [betEffects, setBetEffects] = useState([]);
  const [winCelebration, setWinCelebration] = useState(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");

  useEffect(() => {
    const prevRound = prevRoundNumberRef.current;
    const nextRound = table?.roundNumber;
    const roundChanged =
      prevRound !== undefined && nextRound !== undefined && prevRound !== nextRound;
    prevRoundNumberRef.current = nextRound;

    if (roundChanged) {
      clearMyHand();
      return;
    }

    if (
      table?.status === "waiting" ||
      (table?.status === "finished" && (showdownResult || roundResult))
    ) {
      clearMyHand();
    }
  }, [table?.status, table?.roundNumber, showdownResult, roundResult, clearMyHand]);

  useEffect(() => {
    if (
      !table?.turnEndsAt &&
      !table?.sideShow?.expiresAt &&
      !activeVariantChoice?.expiresAt
    ) {
      return undefined;
    }
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [table?.turnEndsAt, table?.sideShow?.expiresAt, activeVariantChoice?.expiresAt]);

  const seats = table?.seats ?? [];
  const activeSeatedCount = seats.filter((s) => !s.leftTable).length;
  const mySeatIndex = seats.findIndex((s) => String(s.user) === String(user?._id));
  const mySeat = mySeatIndex !== -1 ? seats[mySeatIndex] : null;
  const betting = table?.status === "betting";
  const hasSeenHand = betting && Boolean(mySeat?.hasSeenHand);
  const isMyTurn =
    mySeatIndex !== -1 &&
    betting &&
    Boolean(mySeat?.isPlaying) &&
    table?.currentTurnSeatIndex === mySeatIndex;

  const activeCount = seats.filter((s) => s.isPlaying).length;
  const isHost = seats.length > 0 && String(seats[0]?.user) === String(user?._id);

  const pendingSideShow = table?.sideShow ?? null;
  const isSideShowTarget =
    (pendingSideShow && String(pendingSideShow.target) === String(user?._id)) ||
    Boolean(sideShowIncoming);

  const variantsList = variantOffer?.variants ?? table?.variants ?? [];
  const currentVariantId = table?.variant || "classic";
  const nextVariantId = table?.nextVariant || "classic";
  const currentVariant = variantsList.find((v) => v.id === currentVariantId) ?? null;
  const nextVariant = variantsList.find((v) => v.id === nextVariantId) ?? null;

  const latestDealCtxRef = useRef(null);
  latestDealCtxRef.current = {
    seats,
    jokerCard: table?.jokerCard,
    currentTurnSeatIndex: table?.currentTurnSeatIndex,
    cardsPerPlayer: currentVariant?.cardsPerPlayer ?? 3,
    userId: user?._id,
  };

  useEffect(() => {
    if (!dealEvent || table?.status !== "betting") {
      if (dealRafRef.current) {
        cancelAnimationFrame(dealRafRef.current);
        dealRafRef.current = null;
      }
      if (dealTimeoutRef.current) {
        clearTimeout(dealTimeoutRef.current);
        dealTimeoutRef.current = null;
      }
      setDealSequence(null);
      if (table?.status !== "betting") {
        setJokerAnim({ key: 0, delaySec: 0 });
      }
      return undefined;
    }

    if (lastDealKeyRef.current === dealEvent.key) {
      return undefined;
    }
    lastDealKeyRef.current = dealEvent.key;

    if (dealRafRef.current) {
      cancelAnimationFrame(dealRafRef.current);
      dealRafRef.current = null;
    }
    if (dealTimeoutRef.current) {
      clearTimeout(dealTimeoutRef.current);
      dealTimeoutRef.current = null;
    }

    if (typeof document !== "undefined" && document.hidden) {
      setDealSequence(null);
      setJokerAnim({ key: 0, delaySec: 0 });
      return undefined;
    }

    if (shouldReduceMotion) {
      setShuffleKey((k) => k + 1);
      setDealSequence(null);
      setJokerAnim({ key: 0, delaySec: 0 });
      return undefined;
    }

    const ctx = latestDealCtxRef.current;
    const cardsPerPlayer = ctx.cardsPerPlayer;
    const activeSeats = [];
    if (ctx.seats.length > 0) {
      const startIdx = Math.max(0, ctx.currentTurnSeatIndex ?? 0);
      for (let offset = 0; offset < ctx.seats.length; offset++) {
        const s = ctx.seats[(startIdx + offset) % ctx.seats.length];
        if (s && s.isPlaying && !s.waitingNextRound && !s.sittingOut && !s.leftTable) {
          activeSeats.push(s);
        }
      }
    }

    if (activeSeats.length === 0) {
      return undefined;
    }

    dealRafRef.current = requestAnimationFrame(() => {
      const deckRect = deckRef.current?.getBoundingClientRect();
      const potRect = potRef.current?.getBoundingClientRect();
      if (!deckRect) return;

      const deckCenter = {
        x: deckRect.left + deckRect.width / 2,
        y: deckRect.top + deckRect.height / 2,
      };
      const potCenter = potRect
        ? { x: potRect.left + potRect.width / 2, y: potRect.top + potRect.height / 2 }
        : deckCenter;

      const chips = [];
      activeSeats.forEach((s, idx) => {
        const sRect = seatRefs.current[s.seatIndex]?.getBoundingClientRect();
        if (!sRect) return;
        chips.push({
          id: `chip-${dealEvent.key}-${s.seatIndex}`,
          fromX: sRect.left + sRect.width / 2,
          fromY: sRect.top + sRect.height / 2,
          toX: potCenter.x,
          toY: potCenter.y,
          delaySec: 0.58 + idx * 0.035,
          durationSec: 0.36,
        });
      });

      const totalCards = activeSeats.length * cardsPerPlayer;
      const staggerSec = Math.min(0.09, 0.72 / Math.max(1, totalCards - 1));
      const dealStartSec = 1.02;
      const flightSec = 0.35;

      const cards = [];
      const landingBySeat = {};

      for (let r = 0; r < cardsPerPlayer; r++) {
        for (let p = 0; p < activeSeats.length; p++) {
          const s = activeSeats[p];
          const order = r * activeSeats.length + p;
          const delaySec = dealStartSec + order * staggerSec;
          const isMe = String(s.user) === String(ctx.userId);

          const targetEl = isMe
            ? handCardRefs.current[r] || handAreaRef.current
            : seatCardsRefs.current[s.seatIndex] || seatRefs.current[s.seatIndex];
          const tRect = targetEl?.getBoundingClientRect();

          const toX = tRect ? tRect.left + tRect.width / 2 : deckCenter.x;
          const toY = tRect ? tRect.top + tRect.height / 2 : deckCenter.y;
          const rotateDeg = isMe
            ? (r - (cardsPerPlayer - 1) / 2) * 8
            : (p % 2 === 0 ? -1 : 1) * (7 + r * 3);

          cards.push({
            id: `card-${dealEvent.key}-${s.seatIndex}-${r}`,
            fromX: deckCenter.x,
            fromY: deckCenter.y,
            toX,
            toY,
            rotateDeg,
            delaySec,
            durationSec: flightSec,
            isViewer: isMe,
          });

          if (!landingBySeat[s.seatIndex]) landingBySeat[s.seatIndex] = {};
          landingBySeat[s.seatIndex][r] = delaySec + flightSec;
        }
      }

      const lastLandSec =
        dealStartSec + Math.max(0, totalCards - 1) * staggerSec + flightSec;
      const jokerDelaySec = lastLandSec + 0.03;
      const totalDurationMs = Math.min(
        2480,
        Math.ceil((lastLandSec + (ctx.jokerCard ? 0.34 : 0.14)) * 1000)
      );

      setShuffleKey((k) => k + 1);
      setBootKey((k) => k + 1);
      setWinCelebration(null);
      if (winTimerRef.current) {
        clearTimeout(winTimerRef.current);
        winTimerRef.current = null;
      }

      soundTimersRef.current.forEach((id) => clearTimeout(id));
      soundTimersRef.current = [];
      playShuffleRiffle(soundMutedRef.current);
      cards.forEach((c) => {
        const tid = setTimeout(() => {
          playCardTick(soundMutedRef.current);
        }, Math.round(c.delaySec * 1000));
        soundTimersRef.current.push(tid);
      });

      dealRafRef.current = requestAnimationFrame(() => {
        dealRafRef.current = null;
        setJokerAnim(
          ctx.jokerCard
            ? { key: dealEvent.key, delaySec: jokerDelaySec }
            : { key: 0, delaySec: 0 }
        );
        setDealSequence({
          key: dealEvent.key,
          chips,
          cards,
          landingBySeat,
          jokerDelaySec,
          totalDurationMs,
        });

        dealTimeoutRef.current = setTimeout(() => {
          setDealSequence(null);
        }, totalDurationMs);
      });
    });
  }, [dealEvent, table?.status, shouldReduceMotion]);

  const soundMutedRef = useRef(soundMuted);
  soundMutedRef.current = soundMuted;

  useEffect(() => {
    return attachAudioUnlockListener();
  }, []);

  function toggleSoundMute() {
    setSoundMuted((prev) => {
      const next = !prev;
      writeMutedPreference(next);
      return next;
    });
  }

  // Betting & folding feedback animations (chips flying to pot, folded cards sliding to deck)
  useEffect(() => {
    const prev = prevSeatSnapRef.current;
    const currentRound = table?.roundNumber ?? null;
    const currentStatus = table?.status ?? null;

    if (
      prev.roundNumber === currentRound &&
      prev.status === "betting" &&
      currentStatus === "betting"
    ) {
      const potRect = potRef.current?.getBoundingClientRect();
      const deckRect = deckRef.current?.getBoundingClientRect();
      const spawned = [];
      let betSoundPlayed = false;

      seats.forEach((seat) => {
        const old = prev.byIndex[seat.seatIndex];
        if (!old) return;

        if (seat.currentStake > old.currentStake) {
          if (!betSoundPlayed) {
            playChipClink(soundMutedRef.current);
            betSoundPlayed = true;
          }
          if (
            potRect &&
            !shouldReduceMotion &&
            !(typeof document !== "undefined" && document.hidden)
          ) {
            const sRect = seatRefs.current[seat.seatIndex]?.getBoundingClientRect();
            if (sRect) {
              spawned.push({
                id: `bet-${Date.now()}-${seat.seatIndex}-${seat.currentStake}`,
                type: "bet-chip",
                fromX: sRect.left + sRect.width / 2,
                fromY: sRect.top + sRect.height / 2,
                toX: potRect.left + potRect.width / 2,
                toY: potRect.top + potRect.height / 2,
                ttl: 460,
              });
            }
          }
        }

        if (old.isPlaying && !seat.isPlaying) {
          const isMe = String(seat.user) === String(user?._id);
          const who = isMe ? "You" : seat.username || "Player";
          setLiveAnnouncement(`${who} folded`);

          if (
            deckRect &&
            !shouldReduceMotion &&
            !(typeof document !== "undefined" && document.hidden)
          ) {
            const fromEl = isMe
              ? handAreaRef.current
              : seatCardsRefs.current[seat.seatIndex] || seatRefs.current[seat.seatIndex];
            const fromRect = fromEl?.getBoundingClientRect();
            if (fromRect) {
              spawned.push({
                id: `fold-${Date.now()}-${seat.seatIndex}`,
                type: "fold-cards",
                fromX: fromRect.left + fromRect.width / 2,
                fromY: fromRect.top + fromRect.height / 2,
                toX: deckRect.left + deckRect.width / 2,
                toY: deckRect.top + deckRect.height / 2,
                ttl: 520,
              });
            }
          }
        }
      });

      if (spawned.length > 0) {
        setBetEffects((cur) => [...cur, ...spawned]);
        spawned.forEach((fx) => {
          const tid = setTimeout(() => {
            setBetEffects((cur) => cur.filter((x) => x.id !== fx.id));
          }, fx.ttl);
          betEffectTimeoutsRef.current.push(tid);
        });
      }
    }

    const byIndex = {};
    seats.forEach((s) => {
      byIndex[s.seatIndex] = { currentStake: s.currentStake, isPlaying: s.isPlaying };
    });
    prevSeatSnapRef.current = { roundNumber: currentRound, status: currentStatus, byIndex };
  }, [table, seats, shouldReduceMotion, user?._id]);

  // Accepted sideshow: flick loser's cards away
  useEffect(() => {
    if (!sideShowOutcome || sideShowOutcome === prevSideShowOutcomeRef.current) return;
    prevSideShowOutcomeRef.current = sideShowOutcome;

    if (
      !sideShowOutcome.accepted ||
      !sideShowOutcome.loserId ||
      shouldReduceMotion ||
      (typeof document !== "undefined" && document.hidden)
    ) {
      return;
    }

    const loserSeat = seats.find((s) => String(s.user) === String(sideShowOutcome.loserId));
    if (!loserSeat) return;

    const isMe = String(loserSeat.user) === String(user?._id);
    const fromEl = isMe
      ? handAreaRef.current
      : seatCardsRefs.current[loserSeat.seatIndex] || seatRefs.current[loserSeat.seatIndex];
    const fromRect = fromEl?.getBoundingClientRect();
    if (!fromRect) return;

    const fx = {
      id: `sideshow-flick-${Date.now()}-${loserSeat.seatIndex}`,
      type: "sideshow-flick",
      fromX: fromRect.left + fromRect.width / 2,
      fromY: fromRect.top + fromRect.height / 2,
    };
    setBetEffects((cur) => [...cur, fx]);
    const tid = setTimeout(() => {
      setBetEffects((cur) => cur.filter((x) => x.id !== fx.id));
    }, 560);
    betEffectTimeoutsRef.current.push(tid);
  }, [sideShowOutcome, seats, shouldReduceMotion, user?._id]);

  useEffect(() => {
    return () => {
      if (dealRafRef.current) {
        cancelAnimationFrame(dealRafRef.current);
        dealRafRef.current = null;
      }
      if (dealTimeoutRef.current) {
        clearTimeout(dealTimeoutRef.current);
        dealTimeoutRef.current = null;
      }
      if (winTimerRef.current) {
        clearTimeout(winTimerRef.current);
        winTimerRef.current = null;
      }
      soundTimersRef.current.forEach((id) => clearTimeout(id));
      soundTimersRef.current = [];
      betEffectTimeoutsRef.current.forEach((id) => clearTimeout(id));
      betEffectTimeoutsRef.current = [];
    };
  }, []);

  const isVariantChooser =
    activeVariantChoice &&
    String(activeVariantChoice.userId ?? activeVariantChoice.chooserId) === String(user?._id);

  const canStart =
    isHost &&
    (table?.status === "waiting" || table?.status === "finished") &&
    activeSeatedCount >= 2 &&
    !activeVariantChoice;

  const chaalAmount = (table?.minStake ?? 0) * (hasSeenHand ? 2 : 1);
  const sideShowCost = (table?.minStake ?? 0) * 2;
  const myCoins = user?.coins ?? 0;
  const canAffordChaal = myCoins >= chaalAmount;
  const canAffordSideShow = myCoins >= sideShowCost;

  const canSeeCards = betting && Boolean(mySeat?.isPlaying) && !hasSeenHand;
  const canShow = isMyTurn && betting && !pendingSideShow && activeCount === 2;

  const prevActiveSeat = (() => {
    if (mySeatIndex === -1 || seats.length < 2) return null;
    let i = (mySeatIndex - 1 + seats.length) % seats.length;
    for (let n = 0; n < seats.length; n++) {
      if (i !== mySeatIndex && seats[i].isPlaying) return seats[i];
      i = (i - 1 + seats.length) % seats.length;
    }
    return null;
  })();

  const canSideShow =
    isMyTurn &&
    betting &&
    !pendingSideShow &&
    activeCount >= 3 &&
    hasSeenHand &&
    Boolean(prevActiveSeat?.hasSeenHand);

  const sideShowSecondsLeft = pendingSideShow?.expiresAt
    ? Math.max(0, Math.ceil((new Date(pendingSideShow.expiresAt).getTime() - now) / 1000))
    : null;

  const findUsername = (userId, fallback) => {
    if (!userId) return fallback || "Player";
    if (String(userId) === String(user?._id)) return "You";
    const seat = seats.find((s) => String(s.user) === String(userId));
    return seat?.username || fallback || "Player";
  };

  const showdownWinnerId = showdownResult?.winnerId ?? showdownResult?.winner;
  const iWonFoldRound = String(roundResult?.winnerId) === String(user?._id);
  const iWonShowdown = String(showdownWinnerId) === String(user?._id);
  const settledWinnerId = !betting
    ? showdownWinnerId ?? roundResult?.winnerId ?? null
    : null;

  // Screen reader announcement for turn & last-5s soft audio tick
  useEffect(() => {
    if (isMyTurn && betting && !pendingSideShow) {
      if (!prevIsMyTurnRef.current) {
        setLiveAnnouncement("Your turn");
      }
      prevIsMyTurnRef.current = true;

      if (table?.turnEndsAt) {
        const secs = Math.ceil((new Date(table.turnEndsAt).getTime() - now) / 1000);
        if (secs >= 1 && secs <= 5 && secs !== lastTurnTickSecRef.current) {
          lastTurnTickSecRef.current = secs;
          playTurnTick(soundMutedRef.current);
        }
      }
    } else {
      prevIsMyTurnRef.current = false;
      lastTurnTickSecRef.current = null;
    }
  }, [isMyTurn, betting, pendingSideShow, table?.turnEndsAt, now]);

  // Win celebration: pot chip stream to winner seat + sparkle burst + chime + aria announcement
  useEffect(() => {
    const activeWinnerId = showdownWinnerId ?? roundResult?.winnerId ?? null;
    if (!activeWinnerId || betting) {
      lastWinKeyRef.current = null;
      return;
    }

    const winKey = `${table?.roundNumber ?? 0}-${activeWinnerId}-${showdownResult ? "sd" : "fold"}`;
    if (lastWinKeyRef.current === winKey) return;
    lastWinKeyRef.current = winKey;

    const iWon = String(activeWinnerId) === String(user?._id);
    const winnerName = iWon
      ? "You"
      : findUsername(
          activeWinnerId,
          showdownResult?.winnerUsername ?? roundResult?.winnerUsername
        );
    setLiveAnnouncement(iWon ? "You won!" : `${winnerName} won!`);

    const revealedCount = showdownResult
      ? (showdownResult.hands || []).filter((h) => Boolean(h.cards ?? h.hand)).length
      : 0;
    const baseDelaySec = showdownResult
      ? Math.min(1.0, Math.max(0.25, (revealedCount - 1) * 0.4 + 0.3))
      : 0.12;

    const chimeTid = setTimeout(() => {
      playWinChime(soundMutedRef.current);
    }, Math.round(baseDelaySec * 1000));
    soundTimersRef.current.push(chimeTid);

    if (shouldReduceMotion || (typeof document !== "undefined" && document.hidden)) {
      return;
    }

    const winRafId = requestAnimationFrame(() => {
      const winnerSeat = seats.find((s) => String(s.user) === String(activeWinnerId));
      const potRect = potRef.current?.getBoundingClientRect();
      const winRect = winnerSeat
        ? seatRefs.current[winnerSeat.seatIndex]?.getBoundingClientRect()
        : null;

      if (!potRect && !winRect) return;

      const potCenter = potRect
        ? { x: potRect.left + potRect.width / 2, y: potRect.top + potRect.height / 2 }
        : null;
      const winnerCenter = winRect
        ? { x: winRect.left + winRect.width / 2, y: winRect.top + winRect.height / 2 }
        : null;

      setWinCelebration({
        key: winKey,
        potCenter,
        winnerCenter,
        baseDelaySec,
        iWon,
        particles: createCelebrationParticles(iWon),
      });

      if (winTimerRef.current) clearTimeout(winTimerRef.current);
      winTimerRef.current = setTimeout(() => {
        setWinCelebration(null);
      }, Math.round((baseDelaySec + 1.8) * 1000));
    });

    return () => cancelAnimationFrame(winRafId);
  }, [
    showdownResult,
    roundResult,
    showdownWinnerId,
    betting,
    table?.roundNumber,
    seats,
    shouldReduceMotion,
    user?._id,
  ]);

  function handleSeeCards() {
    playFlipWhoosh(soundMuted);
    seeHand();
  }

  function handleLeave() {
    if (dealRafRef.current) {
      cancelAnimationFrame(dealRafRef.current);
      dealRafRef.current = null;
    }
    if (dealTimeoutRef.current) {
      clearTimeout(dealTimeoutRef.current);
      dealTimeoutRef.current = null;
    }
    if (winTimerRef.current) {
      clearTimeout(winTimerRef.current);
      winTimerRef.current = null;
    }
    soundTimersRef.current.forEach((id) => clearTimeout(id));
    soundTimersRef.current = [];
    betEffectTimeoutsRef.current.forEach((id) => clearTimeout(id));
    betEffectTimeoutsRef.current = [];
    setBetEffects([]);
    setWinCelebration(null);
    setDealSequence(null);
    leaveTable();
    navigate("/games/teenpatti");
  }

  const sideShowRequesterName = findUsername(
    pendingSideShow?.requester ?? sideShowIncoming?.requesterId,
    sideShowIncoming?.requesterUsername
  );
  const sideShowTargetName = findUsername(pendingSideShow?.target);
  const chooserName = findUsername(
    activeVariantChoice?.userId ?? activeVariantChoice?.chooserId,
    activeVariantChoice?.username
  );

  const cardsPerPlayer = currentVariant?.cardsPerPlayer ?? 3;
  const handCardsCount =
    hasSeenHand && myHand?.length
      ? myHand.length
      : cardsPerPlayer;
  const handCardSize = "hand5";
  const handWildSet =
    hasSeenHand && myHand?.length
      ? getWildIndicesForHand(myHand, currentVariantId, table?.jokerCard)
      : new Set();

  const displayVariant =
    table?.status === "finished" && !activeVariantChoice && nextVariant
      ? nextVariant
      : currentVariant;
  const isNextGameLabel = table?.status === "finished" && !activeVariantChoice;

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-void pb-20 sm:pb-0">
      <NavBar animateBalance />

      {/* Screen reader polite status announcements */}
      <div role="status" aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      {/* Slight ambient table dim during shuffle & deal (never blocks input) */}
      <AnimatePresence>
        {dealSequence && (
          <motion.div
            key="deal-dim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            className="pointer-events-none fixed inset-0 z-10 bg-void/45"
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      {/* Flying boot chips & dealt card backs overlay (pointer-events-none so buttons stay clickable) */}
      <div className="pointer-events-none fixed inset-0 z-40">
        <DealOverlay sequence={dealSequence} />
      </div>

      {/* Betting chips, fold slide, and sideshow flick overlays */}
      <BetFeedbackOverlay effects={betEffects} />

      {/* Winner pot chip stream and sparkle burst */}
      <WinCelebrationOverlay celebration={winCelebration} />

      <main className="relative z-20 mx-auto max-w-7xl px-3 py-2 sm:px-5">
        {/* Error */}
        {error && (
          <div className="mb-2 rounded-xl border border-loss/30 bg-loss/5 px-3 py-1.5">
            <p className="font-mono text-xs text-loss">{error}</p>
          </div>
        )}

        <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:gap-4">
          {/* Left Side: Table name, ID, game type, and table info */}
          <aside className="flex w-full shrink-0 flex-col gap-2.5 rounded-2xl border border-rim bg-elevated p-3 lg:sticky lg:top-4 lg:w-[236px] xl:w-[256px]">
            {/* Table name & ID */}
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <h1 className="flex items-center gap-1.5 font-display text-base font-bold text-chalk">
                  <GameIcon game="teenpatti" size={16} className="shrink-0 text-gold" />
                  <span className="truncate">{table?.tableName || "Table"}</span>
                </h1>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-fog">
                  <span className="font-semibold text-gold">#{tableId?.slice(-6)}</span>
                  <span>·</span>
                  <span>
                    {connected
                      ? `${activeSeatedCount}/${table?.maxSeats ?? 6} seated`
                      : "Connecting…"}
                  </span>
                </div>
              </div>
            </div>

            {/* Game Type / Variant */}
            {displayVariant && (
              <div className="rounded-xl border border-gold/20 bg-void/40 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-gold">
                    {isNextGameLabel ? "Next Game" : "Current Game"}
                  </span>
                  <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-fog">
                    {cardsPerPlayer} cards
                  </span>
                </div>
                <AnimatePresence mode="wait">
                  <motion.div
                    key={`${isNextGameLabel ? "next" : "cur"}-${displayVariant.id}`}
                    ref={bannerTitleRef}
                    initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                    transition={{ duration: 0.2 }}
                    className="mt-1"
                  >
                    <p className="font-display text-sm font-bold text-chalk">
                      {displayVariant.name}
                    </p>
                    {variantNotice && table?.status === "finished" && (
                      <p className="font-mono text-[10px] text-gold/80">
                        {variantNotice.byDefault ? "Default selection" : "Picked by winner"}
                      </p>
                    )}
                    <p className="mt-0.5 font-mono text-[11px] leading-snug text-fog">
                      {displayVariant.description}
                    </p>
                  </motion.div>
                </AnimatePresence>
              </div>
            )}

            {/* Table stats: Pot, Min Stake, Round */}
            <div className="grid grid-cols-3 gap-1.5 lg:grid-cols-2">
              <div className="rounded-xl border border-gold/20 bg-gold/5 px-2.5 py-1.5">
                <span className="block font-mono text-[9px] uppercase tracking-wider text-fog">
                  Pot
                </span>
                <PotCounter
                  value={table?.pot ?? 0}
                  bootKey={bootKey}
                  bootDelaySec={0.62}
                  className="font-mono text-sm font-bold leading-tight text-gold"
                />
              </div>
              <div className="rounded-xl border border-rim bg-void/40 px-2.5 py-1.5">
                <span className="block font-mono text-[9px] uppercase tracking-wider text-fog">
                  Min Stake
                </span>
                <span className="font-mono text-sm font-bold leading-tight text-chalk">
                  {table?.minStake ?? 10}
                </span>
              </div>
              <div className="rounded-xl border border-rim bg-void/40 px-2.5 py-1.5 lg:col-span-2 lg:flex lg:items-center lg:justify-between">
                <span className="block font-mono text-[9px] uppercase tracking-wider text-fog">
                  Round
                </span>
                <span className="font-mono text-xs font-semibold text-silver">
                  {table?.roundNumber ? `#${table.roundNumber}` : "Waiting"}
                  {table?.status ? ` · ${table.status}` : ""}
                </span>
              </div>
            </div>

            {/* Sound & Leave controls */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleSoundMute}
                aria-label={soundMuted ? "Unmute table sounds" : "Mute table sounds"}
                title={soundMuted ? "Unmute sounds" : "Mute sounds"}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-rim bg-void/50 px-2.5 py-1.5 font-mono text-xs text-silver transition-colors hover:border-gold/40 hover:text-gold"
              >
                {soundMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                <span>{soundMuted ? "Muted" : "Sound"}</span>
              </button>
              <button
                onClick={handleLeave}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-rim bg-void/50 px-3 py-1.5 font-mono text-xs text-silver transition-colors hover:border-loss/30 hover:text-loss"
              >
                <LogOut size={16} />
                Leave
              </button>
            </div>
          </aside>

          {/* Center: Felt table, Showdown/Results, Actions, Your Hand */}
          <div className="mx-auto flex w-full max-w-4xl min-w-0 flex-1 flex-col gap-2">
            {/* Oval felt table (>=640px) or compact mobile table (<640px) */}
            <TeenPattiTable
              table={table}
              seats={seats}
              mySeatIndex={mySeatIndex}
              userId={user?._id}
              betting={betting}
              pendingSideShow={pendingSideShow}
              winnerId={settledWinnerId}
              cardsPerPlayer={cardsPerPlayer}
              dealSequence={dealSequence}
              shuffleKey={shuffleKey}
              bootKey={bootKey}
              jokerAnim={jokerAnim}
              deckRef={deckRef}
              potRef={potRef}
              seatRefs={seatRefs}
              seatCardsRefs={seatCardsRefs}
            />

            {/* Fold-win result */}
            {roundResult && !showdownResult && (
              <motion.div
                initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ duration: 0.24 }}
                className="relative z-30 flex items-center justify-center gap-3 rounded-2xl border border-gold/30 bg-gold/5 px-4 py-2.5"
              >
                <Trophy size={20} className="shrink-0 text-gold" />
                <div className="text-left">
                  <p className="font-display text-base font-bold text-gold">
                    {iWonFoldRound
                      ? "You won!"
                      : `${findUsername(roundResult.winnerId, roundResult.winnerUsername)} won!`}
                  </p>
                  <p className="font-mono text-[11px] text-fog">
                    {iWonFoldRound
                      ? `Everyone else folded. You win ${roundResult.amount} coins.`
                      : `Everyone else folded (${roundResult.amount} coins).`}
                  </p>
                </div>
              </motion.div>
            )}

            {/* Showdown result */}
            {showdownResult && (
              <ShowdownPanel
                showdownResult={showdownResult}
                winnerId={showdownWinnerId}
                iWon={iWonShowdown}
                findUsername={findUsername}
              />
            )}

            {/* Actions */}
          <div className="relative z-30 rounded-2xl border border-rim bg-elevated px-3 py-2">
            {canStart && (
              <ActionButton
                onClick={startRound}
                className="w-full rounded-xl bg-gradient-to-r from-gold to-gold-deep py-2 font-display text-sm font-semibold uppercase tracking-wide text-void shadow-[0_0_16px_rgba(245,200,66,0.25)] transition-shadow hover:shadow-[0_0_26px_rgba(245,200,66,0.42)]"
              >
                Start Round ({nextVariant?.name || "Classic"})
              </ActionButton>
            )}

            {betting && mySeat?.waitingNextRound && (
              <p className="font-mono text-xs text-fog">
                Waiting for next round — you will be dealt in when this round finishes.
              </p>
            )}

            {betting && mySeat?.sittingOut && (
              <p className="font-mono text-xs text-fog">
                Sitting out — you need at least {table?.minStake} coins to play.
              </p>
            )}

            {betting && pendingSideShow && !isSideShowTarget && (
              <div className="flex items-center justify-between gap-2 font-mono text-xs text-info">
                <span>Side show pending: waiting for {sideShowTargetName}…</span>
                {sideShowSecondsLeft !== null && (
                  <span className="flex items-center gap-1 font-bold">
                    <Clock size={12} /> {sideShowSecondsLeft}s
                  </span>
                )}
              </div>
            )}

            {isMyTurn && betting && !pendingSideShow && (
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mr-1 font-mono text-xs font-semibold uppercase tracking-wider text-gold">
                    Your turn ({hasSeenHand ? "Seen" : "Blind"})
                  </span>
                  <ActionButton
                    onClick={() => bet("bet")}
                    disabled={!canAffordChaal}
                    className="rounded-xl border border-rim bg-raised px-3.5 py-1.5 font-display text-sm font-semibold text-chalk transition-colors hover:border-rim-bright"
                  >
                    Chaal
                    <span className="font-mono text-xs text-fog">({chaalAmount})</span>
                  </ActionButton>
                  <ActionButton
                    onClick={() => bet("fold")}
                    className="rounded-xl border border-loss/30 bg-loss/10 px-3.5 py-1.5 font-display text-sm font-semibold text-loss transition-colors hover:bg-loss/15"
                  >
                    <Flag size={13} />
                    Fold
                  </ActionButton>
                  {canShow && (
                    <ActionButton
                      onClick={requestShowdown}
                      disabled={!canAffordChaal}
                      className="rounded-xl border border-gold/30 bg-gold/10 px-3.5 py-1.5 font-display text-sm font-semibold text-gold transition-colors hover:bg-gold/15"
                    >
                      <Trophy size={13} />
                      Show
                      <span className="font-mono text-xs text-gold/80">({chaalAmount})</span>
                    </ActionButton>
                  )}
                  {canSideShow && (
                    <ActionButton
                      onClick={requestSideShow}
                      disabled={!canAffordSideShow}
                      className="rounded-xl border border-info/30 bg-info/10 px-3.5 py-1.5 font-display text-sm font-semibold text-info transition-colors hover:bg-info/15"
                    >
                      Sideshow
                      <span className="font-mono text-xs text-info/80">({sideShowCost})</span>
                    </ActionButton>
                  )}
                </div>
                {!canAffordChaal && (
                  <p className="mt-1.5 font-mono text-[11px] text-loss">
                    Insufficient balance ({chaalAmount} coins needed) — you can only Fold.
                  </p>
                )}
                {canSideShow && !canAffordSideShow && canAffordChaal && (
                  <p className="mt-1.5 font-mono text-[11px] text-fog">
                    Insufficient balance ({sideShowCost} coins needed) for Sideshow.
                  </p>
                )}
                {activeCount >= 3 && hasSeenHand && prevActiveSeat && !prevActiveSeat.hasSeenHand && (
                  <p className="mt-1.5 font-mono text-[11px] text-fog">
                    Sideshow needs {prevActiveSeat.username || "the previous player"} to have seen their cards.
                  </p>
                )}
              </div>
            )}

            {!isMyTurn &&
              betting &&
              !mySeat?.waitingNextRound &&
              !mySeat?.sittingOut &&
              !pendingSideShow && (
                <div className="flex items-center justify-between gap-2 font-mono text-xs text-fog">
                  <span>
                    Waiting for{" "}
                    {findUsername(seats[table?.currentTurnSeatIndex]?.user, "another player")}'s
                    turn…
                  </span>
                </div>
              )}

            {(table?.status === "waiting" || table?.status === "finished") && !canStart && (
              <p className="font-mono text-xs text-fog">
                {activeVariantChoice
                  ? isVariantChooser
                    ? "Pick the next game before starting."
                    : `Waiting for ${chooserName} to pick the next game…`
                  : activeSeatedCount < 2
                  ? "Waiting for more players to join…"
                  : table?.status === "finished"
                  ? "Round over. Waiting for the host to start the next round…"
                  : "Waiting for host to start…"}
              </p>
            )}

            {!table && <p className="font-mono text-xs text-fog">Loading table…</p>}
          </div>

          {/* Side-show outcome */}
          {sideShowOutcome && (
            <div className="rounded-2xl border border-info/30 bg-info/5 px-4 py-2.5">
              <p className="font-mono text-xs text-chalk">
                {sideShowOutcome.expired
                  ? "Side show expired — nobody folded."
                  : !sideShowOutcome.accepted
                  ? "Side show declined — nobody folded."
                  : String(sideShowOutcome.loserId) === String(user?._id)
                  ? "Side show accepted: you had the lower hand and folded."
                  : `Side show accepted: ${findUsername(
                      sideShowOutcome.loserId,
                      sideShowOutcome.loserUsername
                    )} folded.`}
              </p>
              {sideShowHands && (
                <div className="mt-2 flex flex-wrap items-center gap-4 border-t border-info/20 pt-2">
                  <div className="flex flex-col items-center gap-1">
                    <span className="font-mono text-[10px] text-fog">
                      {findUsername(sideShowHands.requesterId, sideShowHands.requesterUsername)}
                    </span>
                    <div className="flex gap-1">
                      {sideShowHands.requesterHand?.map((c, idx) => (
                        <PlayingCard
                          key={idx}
                          card={c}
                          hidden={false}
                          size={sideShowHands.requesterHand.length >= 4 ? "sm" : "md"}
                        />
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <span className="font-mono text-[10px] text-fog">
                      {findUsername(sideShowHands.targetId, sideShowHands.targetUsername)}
                    </span>
                    <div className="flex gap-1">
                      {sideShowHands.targetHand?.map((c, idx) => (
                        <PlayingCard
                          key={idx}
                          card={c}
                          hidden={false}
                          size={sideShowHands.targetHand.length >= 4 ? "sm" : "md"}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Side-show incoming (target) */}
          <AnimatePresence>
            {isSideShowTarget && (
              <motion.div
                key="sideshow-banner"
                initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -10 }}
                transition={{ duration: 0.22, ease: "easeOut" }}
                className="relative z-30 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-info/50 bg-info/10 px-4 py-2.5 shadow-[0_0_18px_rgba(99,102,241,0.2)]"
              >
                <div>
                  <p className="font-display text-sm font-semibold text-chalk">
                    Side show requested by {sideShowRequesterName}!
                  </p>
                  <p className="font-mono text-[11px] text-fog">
                    Compare hands privately — lower hand folds.
                    {sideShowSecondsLeft !== null ? ` (${sideShowSecondsLeft}s)` : ""}
                  </p>
                </div>
                <div className="flex gap-2">
                  <ActionButton
                    onClick={() => respondToSideShow(true)}
                    className="rounded-xl bg-win px-4 py-1.5 font-display text-sm font-semibold text-void"
                  >
                    Accept
                  </ActionButton>
                  <ActionButton
                    onClick={() => respondToSideShow(false)}
                    className="rounded-xl border border-rim bg-elevated px-4 py-1.5 font-display text-sm font-semibold text-chalk"
                  >
                    Decline
                  </ActionButton>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Hand */}
          <div className="relative z-30 overflow-hidden rounded-2xl border border-rim bg-elevated px-2.5 py-2 sm:px-3">
            <div className="absolute inset-0 bg-gradient-to-br from-[#0A1A10]/60 via-[#0D1117] to-[#0A100A]/60" />
            <div className="relative flex flex-col items-center">
              <div className="mb-1.5 flex w-full items-center justify-between gap-2">
                <p className="font-mono text-[11px] uppercase tracking-widest text-fog">
                  Your hand
                </p>
                {canSeeCards ? (
                  <ActionButton
                    onClick={handleSeeCards}
                    className="rounded-lg border border-rim bg-raised px-3 py-1 font-mono text-xs text-silver transition-colors hover:border-gold/30 hover:text-gold"
                  >
                    <Eye size={13} />
                    See cards
                  </ActionButton>
                ) : !betting ? (
                  <span className="font-mono text-[11px] text-fog">
                    Cards appear when the round starts
                  </span>
                ) : mySeat?.waitingNextRound ? (
                  <span className="font-mono text-[11px] text-fog">Waiting for next round</span>
                ) : mySeat?.sittingOut ? (
                  <span className="font-mono text-[11px] text-fog">Sitting out</span>
                ) : !mySeat?.isPlaying && betting ? (
                  <span className="font-mono text-[11px] text-loss">Folded</span>
                ) : null}
              </div>

              <div
                ref={handAreaRef}
                className={`flex flex-wrap justify-center gap-1.5 sm:gap-3 transition-opacity duration-200 ${
                  betting && mySeat && !mySeat.isPlaying && !mySeat.waitingNextRound && !mySeat.sittingOut
                    ? "opacity-40"
                    : ""
                }`}
              >
                {(hasSeenHand && myHand?.length
                  ? myHand
                  : Array.from({ length: handCardsCount }, () => null)
                ).map((card, i) => {
                  const landDelay = dealSequence?.landingBySeat?.[mySeatIndex]?.[i];
                  const waitForDeal = Boolean(dealSequence && !hasSeenHand && landDelay != null);
                  const viewerFolded = Boolean(betting && mySeat && !mySeat.isPlaying);

                  return (
                    <motion.div
                      key={waitForDeal ? `deal-${dealSequence.key}-${i}` : `hand-${i}`}
                      ref={(el) => {
                        handCardRefs.current[i] = el;
                      }}
                      initial={waitForDeal ? { opacity: 0, scale: 0.85, y: -8 } : false}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      transition={
                        waitForDeal
                          ? {
                              delay: Math.max(0, landDelay - 0.06),
                              duration: 0.18,
                              type: "spring",
                              stiffness: 420,
                              damping: 24,
                            }
                          : { duration: 0.12 }
                      }
                    >
                      <PlayingCard
                        card={card}
                        hidden={!card || !hasSeenHand || viewerFolded}
                        size={handCardSize}
                        isWild={Boolean(!viewerFolded && hasSeenHand && handWildSet.has(i))}
                        revealDelay={i * 0.12}
                        interactive={Boolean(!viewerFolded && hasSeenHand && card)}
                      />
                    </motion.div>
                  );
                })}
              </div>
            </div>
          </div>
          </div>

          {/* Winner Game Picker — right side panel on desktop */}
          <AnimatePresence>
            {activeVariantChoice && (
              <aside className="w-full shrink-0 lg:sticky lg:top-4 lg:w-[340px] xl:w-[370px]">
                <VariantPicker
                  activeVariantChoice={activeVariantChoice}
                  isVariantChooser={isVariantChooser}
                  chooserName={chooserName}
                  variantsList={variantsList}
                  onChooseVariant={chooseVariant}
                  bannerTitleRef={bannerTitleRef}
                />
              </aside>
            )}
          </AnimatePresence>
        </div>
      </main>

      <BottomNav />
    </div>
  );
}