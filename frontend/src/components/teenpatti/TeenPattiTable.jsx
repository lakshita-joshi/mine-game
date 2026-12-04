import React, { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import Deck from "./Deck.jsx";
import JokerCardSlot from "./JokerCardSlot.jsx";
import PotCounter from "./PotCounter.jsx";
import TurnRing from "./TurnRing.jsx";

// Precomputed oval anchors (% of oval stage), always keeping viewer at index 0 (bottom center)
const OVAL_ANCHORS = {
  1: [{ x: 50, y: 88 }],
  2: [
    { x: 50, y: 88 },
    { x: 50, y: 12 },
  ],
  3: [
    { x: 50, y: 88 },
    { x: 16, y: 22 },
    { x: 84, y: 22 },
  ],
  4: [
    { x: 50, y: 88 },
    { x: 10, y: 50 },
    { x: 50, y: 12 },
    { x: 90, y: 50 },
  ],
  5: [
    { x: 50, y: 88 },
    { x: 11, y: 62 },
    { x: 22, y: 14 },
    { x: 78, y: 14 },
    { x: 89, y: 62 },
  ],
  6: [
    { x: 50, y: 88 },
    { x: 12, y: 68 },
    { x: 14, y: 20 },
    { x: 50, y: 10 },
    { x: 86, y: 20 },
    { x: 88, y: 68 },
  ],
};

function useIsSmUp() {
  const [matches, setMatches] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(min-width: 640px)").matches : true
  );

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const mq = window.matchMedia("(min-width: 640px)");
    const onChange = (e) => setMatches(e.matches);
    setMatches(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return matches;
}

function getSeatMeta(seat, betting) {
  if (seat.waitingNextRound) {
    return { badge: "Waiting", badgeTone: "bg-raised text-fog", stakeText: null, isFolded: false };
  }
  if (seat.sittingOut) {
    return { badge: "Sitting out", badgeTone: "bg-raised text-fog", stakeText: null, isFolded: false };
  }
  if (seat.leftTable) {
    return { badge: "Left", badgeTone: "bg-raised text-fog", stakeText: null, isFolded: true };
  }
  if (!seat.isPlaying) {
    return {
      badge: betting ? "Folded" : "Ready",
      badgeTone: betting ? "bg-loss/15 text-loss" : "bg-raised text-silver",
      stakeText: seat.currentStake > 0 ? `${seat.currentStake}` : null,
      isFolded: betting,
    };
  }
  return {
    badge: seat.hasSeenHand ? "Seen" : "Blind",
    badgeTone: seat.hasSeenHand ? "bg-gold/15 text-gold" : "bg-raised text-silver",
    stakeText: `${seat.currentStake}`,
    isFolded: false,
  };
}

function PotChipStack({ pot, minStake, shouldReduceMotion }) {
  const chipCount =
    pot <= 0 ? 0 : Math.min(6, Math.max(1, Math.ceil(pot / Math.max(1, (minStake || 10) * 2))));

  if (chipCount === 0) {
    return (
      <div className="flex h-4 w-4 items-center justify-center rounded-full border-2 border-dashed border-gold/60 bg-gold-deep/70">
        <div className="h-1 w-1 rounded-full bg-void" />
      </div>
    );
  }

  return (
    <div className="relative h-6 w-5 shrink-0" aria-hidden="true">
      <AnimatePresence>
        {Array.from({ length: chipCount }, (_, idx) => (
          <motion.div
            key={idx}
            initial={shouldReduceMotion ? false : { scale: 0.5, opacity: 0, y: -6 }}
            animate={{ scale: 1, opacity: 1, y: -idx * 2.5 }}
            exit={{ scale: 0.5, opacity: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            style={{ zIndex: idx + 1 }}
            className="absolute bottom-0 left-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-dashed border-gold bg-gradient-to-b from-gold to-gold-deep shadow-sm"
          >
            <div className="h-1.5 w-1.5 rounded-full bg-void/75" />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

function SeatCards({
  seat,
  cardsPerPlayer,
  dealSequence,
  seatCardsRefs,
  shouldReduceMotion,
}) {
  return (
    <AnimatePresence>
      {seat.showMiniCards && (
        <motion.div
          key={`cards-wrap-${seat.seatIndex}`}
          ref={(el) => {
            seatCardsRefs.current[seat.seatIndex] = el;
          }}
          initial={false}
          exit={
            shouldReduceMotion
              ? { opacity: 0, transition: { duration: 0.12 } }
              : { opacity: 0, scale: 0.5, y: -12, transition: { duration: 0.25, ease: "easeIn" } }
          }
          className="flex shrink-0 items-center -space-x-1.5"
          aria-hidden="true"
        >
          {Array.from({ length: cardsPerPlayer }, (_, cardIdx) => {
            const landDelay = dealSequence?.landingBySeat?.[seat.seatIndex]?.[cardIdx];
            const waitForDeal = Boolean(dealSequence && landDelay != null && !shouldReduceMotion);

            return (
              <motion.div
                key={
                  waitForDeal
                    ? `seat-card-${dealSequence.key}-${seat.seatIndex}-${cardIdx}`
                    : `seat-card-${seat.seatIndex}-${cardIdx}`
                }
                initial={waitForDeal ? { opacity: 0, scale: 0.6 } : false}
                animate={{ opacity: 1, scale: 1 }}
                transition={
                  waitForDeal
                    ? {
                        delay: Math.max(0, landDelay - 0.05),
                        duration: 0.16,
                        type: "spring",
                        stiffness: 420,
                        damping: 24,
                      }
                    : { duration: 0.12 }
                }
                className="flex h-5 w-3.5 items-center justify-center rounded-[3px] border border-gold/60 bg-gradient-to-br from-[#2A2108] via-[#15110A] to-[#2A2108] shadow-sm"
              >
                <span className="text-[7px] leading-none text-gold/75">♦</span>
              </motion.div>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default function TeenPattiTable({
  table,
  seats,
  mySeatIndex,
  userId,
  betting,
  pendingSideShow,
  winnerId = null,
  cardsPerPlayer,
  dealSequence,
  shuffleKey,
  bootKey,
  jokerAnim,
  deckRef,
  potRef,
  seatRefs,
  seatCardsRefs,
}) {
  const isSmUp = useIsSmUp();
  const shouldReduceMotion = useReducedMotion();

  const visibleSeats = seats.map((s) => {
    const isMe = String(s.user) === String(userId);
    const isTurn =
      table?.currentTurnSeatIndex === s.seatIndex && betting && !pendingSideShow;
    const isWinner = Boolean(!betting && winnerId && String(s.user) === String(winnerId));
    const isSideShowInvolved = Boolean(
      pendingSideShow &&
        (String(pendingSideShow.requester) === String(s.user) ||
          String(pendingSideShow.target) === String(s.user))
    );
    const showMiniCards =
      betting &&
      s.isPlaying &&
      !isMe &&
      !s.waitingNextRound &&
      !s.sittingOut &&
      !s.leftTable;

    return {
      ...s,
      isMe,
      isTurn,
      isWinner,
      isSideShowInvolved,
      showMiniCards,
      displayName: isMe ? "You" : s.username || "Player",
      meta: getSeatMeta(s, betting),
    };
  });

  // Rotate seats so viewer is always at index 0 (bottom center)
  const viewerIdx = mySeatIndex >= 0 ? mySeatIndex : 0;
  const rotatedSeats =
    visibleSeats.length > 0
      ? visibleSeats.map((_, i) => visibleSeats[(viewerIdx + i) % visibleSeats.length])
      : [];

  const anchorList =
    OVAL_ANCHORS[Math.min(6, Math.max(1, rotatedSeats.length))] ?? OVAL_ANCHORS[6];

  // Compact mobile (< 640px) layout: compact felt bar + readable seat list
  if (!isSmUp) {
    return (
      <div className="flex flex-col gap-2">
        <div className="relative rounded-2xl border border-gold/20 bg-elevated px-4 py-4">
          <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl bg-gradient-to-br from-[#0A1F12]/80 via-[#0D1117] to-[#0A130C]/80" />
          <div className="relative flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 pl-8 pt-2">
              <Deck
                deckRef={deckRef}
                shuffleKey={shuffleKey}
                isShuffling={Boolean(dealSequence)}
                size="sm"
              />
              {table?.jokerCard && (
                <JokerCardSlot
                  card={table.jokerCard}
                  animateKey={jokerAnim.key}
                  flipDelaySec={jokerAnim.delaySec}
                />
              )}
            </div>

            <div className="flex flex-col items-end gap-1">
              <div
                ref={potRef}
                className="flex items-center gap-2 rounded-xl border border-gold/30 bg-void/75 px-3 py-1.5 shadow-[0_0_12px_rgba(245,200,66,0.12)]"
              >
                <PotChipStack
                  pot={table?.pot ?? 0}
                  minStake={table?.minStake ?? 10}
                  shouldReduceMotion={shouldReduceMotion}
                />
                <div className="text-right">
                  <span className="block font-mono text-[9px] uppercase leading-none tracking-wider text-fog">
                    Pot
                  </span>
                  <PotCounter
                    value={table?.pot ?? 0}
                    bootKey={bootKey}
                    bootDelaySec={0.62}
                    className="font-mono text-sm font-bold leading-tight text-gold"
                  />
                </div>
              </div>
              <span className="font-mono text-[10px] text-fog">
                {dealSequence
                  ? "Shuffling & dealing…"
                  : betting
                  ? `Round #${table?.roundNumber ?? 1}`
                  : `Min ${table?.minStake ?? 10}`}
              </span>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-rim bg-elevated p-2.5">
          <h2 className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-fog">
            Players
          </h2>
          <div className="grid grid-cols-1 gap-1.5">
            {rotatedSeats.map((seat) => (
              <div
                key={seat.seatIndex}
                ref={(el) => {
                  seatRefs.current[seat.seatIndex] = el;
                }}
                className={[
                  "relative flex items-center gap-2.5 rounded-xl border px-2.5 py-2 transition-opacity duration-200",
                  seat.isSideShowInvolved
                    ? "border-info bg-info/10 ring-1 ring-info/60"
                    : seat.isTurn
                    ? "border-gold/50 bg-gold/5"
                    : "border-rim bg-void/40",
                  seat.meta.isFolded ? "opacity-50" : "",
                ].join(" ")}
              >
                {seat.isSideShowInvolved && !shouldReduceMotion && (
                  <motion.div
                    aria-hidden="true"
                    animate={{ opacity: [0.3, 1, 0.3] }}
                    transition={{ duration: 1, repeat: Infinity, ease: "easeInOut" }}
                    className="pointer-events-none absolute inset-0 rounded-xl ring-2 ring-info"
                  />
                )}
                <div className="relative flex h-10 w-10 shrink-0 items-center justify-center">
                  {seat.isTurn && <TurnRing turnEndsAt={table?.turnEndsAt} size={40} />}
                  {seat.isWinner && (
                    <motion.div
                      aria-hidden="true"
                      animate={
                        shouldReduceMotion
                          ? { opacity: 0.9 }
                          : { opacity: [0.55, 1, 0.55], scale: [1, 1.1, 1] }
                      }
                      transition={
                        shouldReduceMotion
                          ? { duration: 0.1 }
                          : { duration: 1.4, repeat: Infinity, ease: "easeInOut" }
                      }
                      className="pointer-events-none absolute inset-0.5 rounded-full ring-2 ring-gold shadow-[0_0_16px_rgba(245,200,66,0.7)]"
                    />
                  )}
                  <div
                    className={`flex h-7 w-7 items-center justify-center rounded-full font-display text-xs font-bold ${
                      seat.isMe || seat.isWinner ? "bg-gold text-void" : "bg-raised text-silver"
                    }`}
                  >
                    {(seat.username || seat.displayName).charAt(0).toUpperCase()}
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p
                      className={`truncate font-mono text-xs font-semibold ${
                        seat.isMe ? "text-gold" : "text-chalk"
                      }`}
                    >
                      {seat.displayName}
                      {seat.seatIndex === 0 ? " (Host)" : ""}
                    </p>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase ${seat.meta.badgeTone}`}
                    >
                      {seat.meta.badge}
                    </span>
                  </div>
                  {seat.meta.stakeText && (
                    <p className="font-mono text-[10px] text-fog">
                      Stake: {seat.meta.stakeText}
                    </p>
                  )}
                </div>
                <SeatCards
                  seat={seat}
                  cardsPerPlayer={cardsPerPlayer}
                  dealSequence={dealSequence}
                  seatCardsRefs={seatCardsRefs}
                  shouldReduceMotion={shouldReduceMotion}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Desktop / tablet (>= 640px) oval felt table
  return (
    <div className="relative h-[268px] w-full select-none">
      {/* Outer oval wooden/dark rail & emerald felt */}
      <div className="pointer-events-none absolute inset-x-10 inset-y-6 rounded-[999px] border-2 border-gold/30 bg-gradient-to-br from-[#0B2214] via-[#0D1512] to-[#08120B] shadow-[inset_0_0_48px_rgba(0,0,0,0.72),0_0_28px_rgba(0,0,0,0.5)]">
        <div className="absolute inset-2.5 rounded-[999px] border border-gold/15" />
      </div>

      {/* Center of the table: Deck, Joker, Pot */}
      <div className="absolute left-1/2 top-1/2 z-10 flex -translate-x-1/2 -translate-y-1/2 items-center gap-4">
        <div className="pt-1">
          <Deck
            deckRef={deckRef}
            shuffleKey={shuffleKey}
            isShuffling={Boolean(dealSequence)}
            size="sm"
          />
        </div>

        {table?.jokerCard && (
          <JokerCardSlot
            card={table.jokerCard}
            animateKey={jokerAnim.key}
            flipDelaySec={jokerAnim.delaySec}
          />
        )}

        <div className="flex flex-col items-center gap-1">
          <div
            ref={potRef}
            className="flex items-center gap-2 rounded-xl border border-gold/35 bg-void/80 px-3 py-1.5 shadow-[0_0_16px_rgba(245,200,66,0.16)]"
          >
            <PotChipStack
              pot={table?.pot ?? 0}
              minStake={table?.minStake ?? 10}
              shouldReduceMotion={shouldReduceMotion}
            />
            <div className="text-left">
              <span className="block font-mono text-[9px] uppercase leading-none tracking-wider text-fog">
                Pot
              </span>
              <PotCounter
                value={table?.pot ?? 0}
                bootKey={bootKey}
                bootDelaySec={0.62}
                className="font-mono text-sm font-bold leading-tight text-gold sm:text-[16px]"
              />
            </div>
          </div>
          <span className="font-mono text-[10px] text-fog">
            {dealSequence
              ? "Shuffling & dealing…"
              : betting
              ? `Round #${table?.roundNumber ?? 1}`
              : `Min ${table?.minStake ?? 10}`}
          </span>
        </div>
      </div>

      {/* Seats arranged around the oval edge; viewer is always at bottom (index 0) */}
      {rotatedSeats.map((seat, idx) => {
        const pos = anchorList[idx] ?? anchorList[0];

        return (
          <div
            key={seat.seatIndex}
            style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
            className="absolute z-20 -translate-x-1/2 -translate-y-1/2"
          >
            <div
              ref={(el) => {
                seatRefs.current[seat.seatIndex] = el;
              }}
              className={[
                "relative flex items-center gap-2 rounded-2xl border px-2.5 py-1.5 backdrop-blur-sm transition-opacity duration-200",
                seat.isSideShowInvolved
                  ? "border-info bg-elevated/95 ring-1 ring-info/70"
                  : seat.isTurn
                  ? "border-gold/60 bg-elevated/95 shadow-[0_0_14px_rgba(245,200,66,0.18)]"
                  : "border-rim bg-elevated/90",
                seat.meta.isFolded ? "opacity-50" : "",
              ].join(" ")}
            >
              {seat.isSideShowInvolved && !shouldReduceMotion && (
                <motion.div
                  aria-hidden="true"
                  animate={{ opacity: [0.3, 1, 0.3] }}
                  transition={{ duration: 1, repeat: Infinity, ease: "easeInOut" }}
                  className="pointer-events-none absolute inset-0 rounded-2xl ring-2 ring-info"
                />
              )}

              {/* Avatar + SVG circular turn countdown ring + winner halo */}
              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center">
                {seat.isTurn && <TurnRing turnEndsAt={table?.turnEndsAt} size={40} />}
                {seat.isWinner && (
                  <motion.div
                    aria-hidden="true"
                    animate={
                      shouldReduceMotion
                        ? { opacity: 0.9 }
                        : { opacity: [0.55, 1, 0.55], scale: [1, 1.12, 1] }
                    }
                    transition={
                      shouldReduceMotion
                        ? { duration: 0.1 }
                        : { duration: 1.4, repeat: Infinity, ease: "easeInOut" }
                    }
                    className="pointer-events-none absolute inset-0.5 rounded-full ring-2 ring-gold shadow-[0_0_16px_rgba(245,200,66,0.75)]"
                  />
                )}
                <div
                  className={`flex h-7 w-7 items-center justify-center rounded-full font-display text-xs font-bold ${
                    seat.isMe || seat.isWinner ? "bg-gold text-void" : "bg-raised text-silver"
                  }`}
                >
                  {(seat.username || seat.displayName).charAt(0).toUpperCase()}
                </div>
              </div>

              {/* Name, Blind/Seen/Status badge, Stake */}
              <div className="min-w-0 max-w-[115px]">
                <div className="flex items-center gap-1">
                  <p
                    className={`truncate font-mono text-xs font-semibold ${
                      seat.isMe ? "text-gold" : "text-chalk"
                    }`}
                  >
                    {seat.displayName}
                  </p>
                  {seat.seatIndex === 0 && (
                    <span className="shrink-0 font-mono text-[9px] text-fog">H</span>
                  )}
                </div>
                <div className="mt-0.5 flex items-center gap-1">
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase ${seat.meta.badgeTone}`}
                  >
                    {seat.meta.badge}
                  </span>
                  {seat.meta.stakeText && (
                    <span className="font-mono text-[10px] text-silver">
                      {seat.meta.stakeText}
                    </span>
                  )}
                </div>
              </div>

              {/* Opponent mini card backs */}
              <SeatCards
                seat={seat}
                cardsPerPlayer={cardsPerPlayer}
                dealSequence={dealSequence}
                seatCardsRefs={seatCardsRefs}
                shouldReduceMotion={shouldReduceMotion}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
