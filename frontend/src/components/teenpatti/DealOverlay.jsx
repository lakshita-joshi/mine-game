import React from "react";
import { motion } from "framer-motion";

export default function DealOverlay({ sequence }) {
  if (!sequence) return null;

  const { chips = [], cards = [] } = sequence;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-20 overflow-hidden"
      aria-hidden="true"
    >
      {/* Boot collection chips flying from each active seat to the pot */}
      {chips.map((chip) => {
        const midX = (chip.fromX + chip.toX) / 2;
        const midY = Math.min(chip.fromY, chip.toY) - 24;

        return (
          <motion.div
            key={chip.id}
            initial={{
              x: chip.fromX - 10,
              y: chip.fromY - 10,
              scale: 0.8,
              opacity: 0,
            }}
            animate={{
              x: [chip.fromX - 10, midX - 10, chip.toX - 10],
              y: [chip.fromY - 10, midY - 10, chip.toY - 10],
              scale: [0.8, 1.15, 0.75],
              opacity: [0, 1, 1, 0],
            }}
            transition={{
              duration: chip.durationSec,
              delay: chip.delaySec,
              times: [0, 0.45, 1],
              ease: [0.22, 1, 0.36, 1],
            }}
            className="absolute left-0 top-0 flex h-5 w-5 items-center justify-center rounded-full border-2 border-dashed border-gold bg-gold-deep shadow-[0_0_10px_rgba(245,200,66,0.45)]"
            style={{ willChange: "transform, opacity" }}
          >
            <div className="h-2 w-2 rounded-full bg-void/80" />
          </motion.div>
        );
      })}

      {/* Dealt card backs flying from deck to each seat */}
      {cards.map((c) => {
        const w = c.isViewer ? 40 : 28;
        const h = c.isViewer ? 56 : 40;
        const halfW = w / 2;
        const halfH = h / 2;

        return (
          <motion.div
            key={c.id}
            initial={{
              x: c.fromX - halfW,
              y: c.fromY - halfH,
              rotate: 0,
              scale: 0.82,
              opacity: 0,
            }}
            animate={{
              x: [c.fromX - halfW, c.toX - halfW],
              y: [c.fromY - halfH, c.toY - halfH],
              rotate: [0, c.rotateDeg, c.rotateDeg * 0.25],
              scale: [0.82, 1.06, 0.96, 1],
              opacity: [0, 1, 1, 0],
            }}
            transition={{
              duration: c.durationSec,
              delay: c.delaySec,
              times: [0, 0.2, 0.85, 1],
              ease: [0.22, 1, 0.36, 1],
            }}
            style={{
              width: w,
              height: h,
              willChange: "transform, opacity",
            }}
            className="absolute left-0 top-0 flex items-center justify-center rounded-md border border-gold/70 bg-gradient-to-br from-[#2A2108] via-[#15110A] to-[#2A2108] shadow-[0_4px_12px_rgba(0,0,0,0.65)]"
          >
            <div className="pointer-events-none absolute inset-0.5 rounded border border-gold/30" />
            <span className="text-xs leading-none text-gold/75">♦</span>
          </motion.div>
        );
      })}
    </div>
  );
}
