import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import PlayingCard from "./PlayingCard.jsx";

export default function JokerCardSlot({
  card,
  animateKey = 0,
  flipDelaySec = 0,
}) {
  const shouldReduceMotion = useReducedMotion();

  if (!card) return null;

  const shouldAnimate = Boolean(animateKey) && !shouldReduceMotion;

  return (
    <div className="flex flex-col items-center gap-1">
      <div
        className="relative"
        style={{ perspective: "700px" }}
      >
        <motion.div
          key={animateKey || "settled"}
          initial={shouldAnimate ? { rotateY: 180, scale: 0.92 } : false}
          animate={{ rotateY: 0, scale: 1 }}
          transition={
            shouldAnimate
              ? {
                  duration: 0.42,
                  delay: flipDelaySec,
                  ease: [0.22, 1, 0.36, 1],
                }
              : { duration: 0 }
          }
          style={{ transformStyle: "preserve-3d", willChange: shouldAnimate ? "transform" : "auto" }}
          className="relative"
        >
          {/* Front (face-up joker card) */}
          <div style={{ backfaceVisibility: "hidden" }} className="relative overflow-hidden rounded-lg">
            <PlayingCard card={card} hidden={false} size="sm" isWild />
            {shouldAnimate && (
              <motion.div
                initial={{ x: "-130%", opacity: 0 }}
                animate={{ x: ["-130%", "140%"], opacity: [0, 0.85, 0] }}
                transition={{
                  duration: 0.55,
                  delay: flipDelaySec + 0.18,
                  ease: "easeInOut",
                }}
                className="pointer-events-none absolute inset-y-0 w-8 -skew-x-12 bg-gradient-to-r from-transparent via-gold/60 to-transparent"
              />
            )}
          </div>

          {/* Back (visible prior to flip) */}
          <div
            style={{
              backfaceVisibility: "hidden",
              transform: "rotateY(180deg)",
            }}
            className="absolute inset-0"
          >
            <PlayingCard card={null} hidden size="sm" />
          </div>
        </motion.div>
      </div>
      <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-info">
        Joker
      </span>
    </div>
  );
}
