import React from "react";
import { motion } from "framer-motion";

const STREAM_COUNT = 10;

export default function WinCelebrationOverlay({ celebration }) {
  if (!celebration) return null;

  const {
    key,
    potCenter,
    winnerCenter,
    baseDelaySec = 0.1,
    iWon = false,
    particles = [],
  } = celebration;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
      aria-hidden="true"
    >
      {/* Stream of individual pot chips flying from center pot to winner's seat */}
      {potCenter &&
        winnerCenter &&
        Array.from({ length: STREAM_COUNT }, (_, idx) => {
          const arcOffset = ((idx % 3) - 1) * 14;
          const midX = (potCenter.x + winnerCenter.x) / 2 + arcOffset;
          const midY = Math.min(potCenter.y, winnerCenter.y) - 34 - (idx % 2) * 10;

          return (
            <motion.div
              key={`win-chip-${key}-${idx}`}
              initial={{
                x: potCenter.x - 9,
                y: potCenter.y - 9,
                scale: 0.75,
                opacity: 0,
              }}
              animate={{
                x: [potCenter.x - 9, midX - 9, winnerCenter.x - 9],
                y: [potCenter.y - 9, midY - 9, winnerCenter.y - 9],
                scale: [0.75, 1.12, 0.7],
                opacity: [0, 1, 1, 0],
              }}
              transition={{
                duration: 0.5,
                delay: baseDelaySec + idx * 0.045,
                times: [0, 0.45, 0.9, 1],
                ease: [0.22, 1, 0.36, 1],
              }}
              style={{ willChange: "transform, opacity" }}
              className="absolute left-0 top-0 flex h-[18px] w-[18px] items-center justify-center rounded-full border-2 border-dashed border-gold bg-gold-deep shadow-[0_0_10px_rgba(245,200,66,0.55)]"
            >
              <div className="h-1.5 w-1.5 rounded-full bg-void/80" />
            </motion.div>
          );
        })}

      {/* Canvas-free confetti / gold sparkle burst around winner's seat (capped <= 40) */}
      {winnerCenter &&
        particles.slice(0, 40).map((p, idx) => (
          <motion.div
            key={`win-part-${key}-${idx}`}
            initial={{
              x: winnerCenter.x,
              y: winnerCenter.y,
              scale: 0.2,
              rotate: 0,
              opacity: 0,
            }}
            animate={{
              x: winnerCenter.x + p.dx,
              y: winnerCenter.y + p.dy,
              scale: [0.2, p.scale, 0.35],
              rotate: p.rotate,
              opacity: iWon ? [0, 1, 1, 0] : [0, 0.75, 0.65, 0],
            }}
            transition={{
              duration: p.duration,
              delay: baseDelaySec + 0.22 + p.delay,
              times: [0, 0.18, 0.78, 1],
              ease: "easeOut",
            }}
            style={{
              width: p.w,
              height: p.h,
              willChange: "transform, opacity",
            }}
            className={`absolute left-0 top-0 rounded-sm ${p.colorClass}`}
          />
        ))}
    </div>
  );
}
