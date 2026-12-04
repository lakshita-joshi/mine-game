import React, { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";

const SUIT_SYMBOLS = { S: "♠", H: "♥", D: "♦", C: "♣" };
const RED_SUITS = ["H", "D"];

const SIZES = {
  sm: { box: "h-16 w-11 sm:h-20 sm:w-14", rank: "text-sm sm:text-[16px]", suit: "text-[16px] sm:text-lg" },
  md: { box: "h-20 w-14", rank: "text-lg", suit: "text-xl" },
  hand5: {
    box: "h-20 w-14 sm:h-32 sm:w-22 md:h-36 md:w-24",
    rank: "text-lg sm:text-2xl",
    suit: "text-xl sm:text-3xl",
  },
  lg: {
    box: "h-32 w-22 sm:h-40 sm:w-28",
    rank: "text-2xl sm:text-3xl",
    suit: "text-3xl sm:text-4xl",
  },
  xl: {
    box: "h-44 w-32 sm:h-60 sm:w-40",
    rank: "text-4xl sm:text-5xl",
    suit: "text-5xl sm:text-6xl",
  },
};

export default function PlayingCard({
  card,
  hidden,
  size = "md",
  isWild = false,
  highlighted = false,
  goldGlow = false,
  dimmed = false,
  revealDelay = 0,
  interactive = false,
  animateOnMount = false,
}) {
  const s = SIZES[size] ?? SIZES.md;
  const shouldReduceMotion = useReducedMotion();
  const isFaceDown = Boolean(hidden || !card);
  const wasFaceDownRef = useRef(animateOnMount ? true : isFaceDown);
  const [shimmerKey, setShimmerKey] = useState(0);

  useEffect(() => {
    if (wasFaceDownRef.current && !isFaceDown && !shouldReduceMotion) {
      setShimmerKey((k) => k + 1);
    }
    wasFaceDownRef.current = isFaceDown;
  }, [isFaceDown, shouldReduceMotion]);

  const isRed = card ? RED_SUITS.includes(card.suit) : false;
  const color = isRed ? "text-loss" : "text-void";

  const cardShell = (
    <div
      className={`relative ${s.box} shrink-0 select-none transition-opacity ${
        dimmed ? "opacity-45" : ""
      }`}
      style={{ perspective: "750px" }}
    >
      <motion.div
        initial={animateOnMount && !isFaceDown && !shouldReduceMotion ? { rotateY: 180 } : false}
        animate={{ rotateY: isFaceDown ? 180 : 0 }}
        transition={
          shouldReduceMotion
            ? { duration: 0.01 }
            : {
                duration: 0.42,
                delay: isFaceDown ? 0 : revealDelay,
                ease: [0.22, 1, 0.36, 1],
              }
        }
        style={{
          transformStyle: "preserve-3d",
          willChange: "transform",
        }}
        className="relative h-full w-full"
      >
        {/* Front face (warm cream with gold frame) */}
        <div
          style={{
            backfaceVisibility: "hidden",
            WebkitBackfaceVisibility: "hidden",
          }}
          className={[
            "absolute inset-0 flex flex-col items-center justify-center overflow-hidden rounded-lg border bg-gradient-to-br from-[#FFFBEA] to-[#F6E7B0]",
            highlighted
              ? "border-win ring-2 ring-win shadow-[0_0_14px_rgba(34,197,94,0.45)]"
              : isWild
              ? "border-info ring-1 ring-info shadow-[0_0_14px_rgba(56,189,248,0.35)]"
              : goldGlow
              ? "border-gold ring-2 ring-gold shadow-[0_0_20px_rgba(245,200,66,0.55)]"
              : "border-gold shadow-[0_0_14px_rgba(245,200,66,0.3)]",
          ].join(" ")}
        >
          <div className="pointer-events-none absolute inset-1 rounded-md border border-gold/40" />

          {/* Pulsing blue glow for wild cards */}
          {isWild && !shouldReduceMotion && !isFaceDown && (
            <motion.div
              aria-hidden="true"
              animate={{ opacity: [0.25, 0.9, 0.25] }}
              transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
              className="pointer-events-none absolute -inset-0.5 rounded-lg ring-2 ring-sky-400/80 shadow-[0_0_18px_rgba(56,189,248,0.65)]"
            />
          )}

          {isWild && (
            <span className="relative z-10 mb-0.5 rounded bg-info px-1 py-0.5 font-mono text-[8px] font-bold uppercase leading-none text-void">
              Wild
            </span>
          )}

          {card && (
            <>
              <span className={`relative z-10 font-mono font-bold leading-none ${s.rank} ${color}`}>
                {card.rank}
              </span>
              <span className={`relative z-10 leading-none ${s.suit} ${color}`}>
                {SUIT_SYMBOLS[card.suit]}
              </span>
            </>
          )}

          {/* Gold shimmer sweep across face on reveal */}
          {shimmerKey > 0 && !isFaceDown && !shouldReduceMotion && (
            <motion.div
              key={shimmerKey}
              initial={{ x: "-140%", opacity: 0 }}
              animate={{ x: ["-140%", "140%"], opacity: [0, 0.85, 0] }}
              transition={{
                duration: 0.55,
                delay: revealDelay + 0.16,
                ease: "easeInOut",
              }}
              className="pointer-events-none absolute inset-y-0 z-20 w-10 -skew-x-12 bg-gradient-to-r from-transparent via-gold/65 to-transparent"
            />
          )}
        </div>

        {/* Back face (dark with gold frame & diamond) */}
        <div
          style={{
            backfaceVisibility: "hidden",
            WebkitBackfaceVisibility: "hidden",
            transform: "rotateY(180deg)",
          }}
          className="absolute inset-0 flex items-center justify-center rounded-lg border border-gold/60 bg-gradient-to-br from-[#2A2108] via-[#15110A] to-[#2A2108] shadow-[0_0_10px_rgba(245,200,66,0.15)]"
        >
          <div className="pointer-events-none absolute inset-1 rounded-md border border-gold/30" />
          <span className={`${s.suit} leading-none text-gold/70`}>♦</span>
        </div>
      </motion.div>
    </div>
  );

  if (!interactive || isFaceDown || shouldReduceMotion) {
    return cardShell;
  }

  return (
    <motion.div
      whileHover={{ y: -8, scale: 1.04 }}
      whileTap={{ y: -8, scale: 1.04 }}
      transition={{ type: "spring", stiffness: 420, damping: 24 }}
      style={{ willChange: "transform" }}
      className="cursor-pointer"
    >
      {cardShell}
    </motion.div>
  );
}