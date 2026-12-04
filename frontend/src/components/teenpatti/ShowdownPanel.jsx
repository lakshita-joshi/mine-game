import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Trophy } from "lucide-react";
import PlayingCard from "./PlayingCard.jsx";

export default function ShowdownPanel({
  showdownResult,
  winnerId,
  iWon,
  findUsername,
}) {
  const shouldReduceMotion = useReducedMotion();

  if (!showdownResult) return null;

  const revealedPlayers = (showdownResult.hands || []).filter((h) =>
    Boolean(h.cards ?? h.hand)
  );
  const allRevealDoneDelay = Math.max(0, (revealedPlayers.length - 1) * 0.4 + 0.35);

  return (
    <motion.div
      initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="relative z-30 rounded-2xl border border-gold/30 bg-gold/5 p-3 text-center"
    >
      <div className="flex items-center justify-center gap-2">
        <Trophy size={18} className="text-gold" />
        <p className="font-display text-base font-bold text-gold">
          {iWon
            ? "You won!"
            : `${findUsername(winnerId, showdownResult.winnerUsername)} won!`}
        </p>
        {showdownResult.amount > 0 && (
          <span className="rounded-full bg-gold/15 px-2 py-0.5 font-mono text-xs font-bold text-gold">
            +{showdownResult.amount.toLocaleString()}
          </span>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
        {revealedPlayers.map((h, pIdx) => {
          const cards = h.cards ?? h.hand;
          const usedSet = Array.isArray(h.usedIndices) ? new Set(h.usedIndices) : null;
          const wildSet = Array.isArray(h.wildIndices) ? new Set(h.wildIndices) : null;
          const showUsedHighlight = Boolean(usedSet && cards.length > 3);
          const isWinnerHand = String(h.userId) === String(winnerId);
          const playerRevealDelay = shouldReduceMotion ? 0 : pIdx * 0.4;

          return (
            <motion.div
              key={h.userId ?? pIdx}
              animate={
                shouldReduceMotion
                  ? { opacity: isWinnerHand ? 1 : 0.6 }
                  : isWinnerHand
                  ? { y: -6, opacity: 1 }
                  : { y: 0, opacity: 0.55 }
              }
              transition={
                shouldReduceMotion
                  ? { duration: 0.05 }
                  : {
                      delay: allRevealDoneDelay,
                      duration: 0.3,
                      type: "spring",
                      stiffness: 320,
                      damping: 22,
                    }
              }
              className={`flex flex-col items-center gap-1.5 rounded-xl px-2.5 py-2 transition-shadow ${
                isWinnerHand
                  ? "bg-gold/10 ring-1 ring-gold/60 shadow-[0_0_20px_rgba(245,200,66,0.28)]"
                  : ""
              }`}
            >
              <span
                className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold ${
                  isWinnerHand ? "text-gold" : "text-silver"
                }`}
              >
                {findUsername(h.userId, h.username)}
                {isWinnerHand && (
                  <Trophy size={16} strokeWidth={1.75} className="text-gold" aria-hidden="true" />
                )}
              </span>

              <div className="flex flex-wrap items-center justify-center gap-1">
                {cards.map((c, j) => {
                  const isUsedCard = showUsedHighlight && usedSet.has(j);
                  const isUnusedCard = showUsedHighlight && !usedSet.has(j);

                  return (
                    <PlayingCard
                      key={j}
                      card={c}
                      hidden={false}
                      size={cards.length >= 4 ? "sm" : "md"}
                      isWild={Boolean(wildSet?.has(j))}
                      highlighted={Boolean(isUsedCard)}
                      goldGlow={Boolean(isWinnerHand && !isUsedCard)}
                      dimmed={Boolean(isUnusedCard)}
                      animateOnMount={!shouldReduceMotion}
                      revealDelay={playerRevealDelay + j * 0.05}
                    />
                  );
                })}
              </div>

              {h.handName && (
                <motion.span
                  initial={shouldReduceMotion ? false : { scale: 0.5, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={
                    shouldReduceMotion
                      ? { duration: 0.05 }
                      : {
                          delay: playerRevealDelay + 0.24,
                          type: "spring",
                          stiffness: 420,
                          damping: 20,
                        }
                  }
                  className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                    isWinnerHand
                      ? "bg-gold text-void"
                      : "bg-raised text-gold"
                  }`}
                >
                  {h.handName}
                </motion.span>
              )}
            </motion.div>
          );
        })}
      </div>
    </motion.div>
  );
}
