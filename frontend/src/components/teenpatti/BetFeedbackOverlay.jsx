import React from "react";
import { motion } from "framer-motion";

export default function BetFeedbackOverlay({ effects }) {
  if (!effects || effects.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
      aria-hidden="true"
    >
      {effects.map((fx) => {
        if (fx.type === "bet-chip") {
          const midX = (fx.fromX + fx.toX) / 2;
          const midY = Math.min(fx.fromY, fx.toY) - 28;

          return (
            <motion.div
              key={fx.id}
              initial={{ x: fx.fromX - 10, y: fx.fromY - 10, scale: 0.9, opacity: 0 }}
              animate={{
                x: [fx.fromX - 10, midX - 10, fx.toX - 10],
                y: [fx.fromY - 10, midY - 10, fx.toY - 10],
                scale: [0.9, 1.2, 0.75],
                opacity: [0, 1, 1, 0],
              }}
              transition={{
                duration: 0.42,
                times: [0, 0.45, 0.9, 1],
                ease: [0.22, 1, 0.36, 1],
              }}
              style={{ willChange: "transform, opacity" }}
              className="absolute left-0 top-0 flex h-5 w-5 items-center justify-center rounded-full border-2 border-dashed border-gold bg-gold-deep shadow-[0_0_12px_rgba(245,200,66,0.55)]"
            >
              <div className="h-1.5 w-1.5 rounded-full bg-void/80" />
            </motion.div>
          );
        }

        if (fx.type === "fold-cards") {
          return (
            <React.Fragment key={fx.id}>
              {[0, 1, 2].map((idx) => (
                <motion.div
                  key={`${fx.id}-${idx}`}
                  initial={{
                    x: fx.fromX - 14 + (idx - 1) * 8,
                    y: fx.fromY - 20,
                    rotate: (idx - 1) * 6,
                    rotateX: 0,
                    scale: 1,
                    opacity: 0.95,
                  }}
                  animate={{
                    x: fx.toX - 14,
                    y: fx.toY - 20,
                    rotate: (idx - 1) * 18,
                    rotateX: 60,
                    scale: 0.7,
                    opacity: 0,
                  }}
                  transition={{
                    duration: 0.4,
                    delay: idx * 0.04,
                    ease: [0.4, 0, 0.2, 1],
                  }}
                  style={{ willChange: "transform, opacity" }}
                  className="absolute left-0 top-0 flex h-10 w-7 items-center justify-center rounded border border-gold/60 bg-gradient-to-br from-[#2A2108] via-[#15110A] to-[#2A2108] shadow-md"
                >
                  <span className="text-[10px] leading-none text-gold/75">♦</span>
                </motion.div>
              ))}
            </React.Fragment>
          );
        }

        if (fx.type === "sideshow-flick") {
          return (
            <React.Fragment key={fx.id}>
              {[0, 1, 2].map((idx) => (
                <motion.div
                  key={`${fx.id}-${idx}`}
                  initial={{
                    x: fx.fromX - 14 + (idx - 1) * 6,
                    y: fx.fromY - 20,
                    rotate: 0,
                    scale: 1,
                    opacity: 1,
                  }}
                  animate={{
                    x: fx.fromX + (idx - 1) * 42 + 45,
                    y: fx.fromY - 54 - idx * 8,
                    rotate: 38 + idx * 22,
                    scale: 0.55,
                    opacity: 0,
                  }}
                  transition={{
                    duration: 0.45,
                    delay: idx * 0.05,
                    ease: "easeOut",
                  }}
                  style={{ willChange: "transform, opacity" }}
                  className="absolute left-0 top-0 flex h-10 w-7 items-center justify-center rounded border border-loss/60 bg-gradient-to-br from-[#2A2108] via-[#15110A] to-[#2A2108] shadow-md"
                >
                  <span className="text-[10px] leading-none text-gold/75">♦</span>
                </motion.div>
              ))}
            </React.Fragment>
          );
        }

        return null;
      })}
    </div>
  );
}
