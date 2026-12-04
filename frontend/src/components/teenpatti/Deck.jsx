import React, { useEffect, useRef } from "react";
import { motion, useAnimate, useReducedMotion } from "framer-motion";

const LAYER_COUNT = 9;
const LEFT_COUNT = 4;

// Interleave order: alternating left (0..3) and right (4..8)
const INTERLEAVE_ORDER = [0, 4, 1, 5, 2, 6, 3, 7, 8];

function getRestTransform(index) {
  return {
    x: -index * 0.7,
    y: -index * 1.1,
    rotateX: 0,
    rotateY: 0,
    rotateZ: 0,
    scale: 1,
  };
}

export default function Deck({
  shuffleKey = 0,
  isShuffling = false,
  deckRef = null,
  size = "md",
}) {
  const [scope, animate] = useAnimate();
  const shouldReduceMotion = useReducedMotion();
  const lastShuffleKeyRef = useRef(shuffleKey);
  const cardRefs = useRef([]);

  const dims =
    size === "sm"
      ? "h-16 w-11 sm:h-20 sm:w-14"
      : "h-20 w-14 sm:h-24 sm:w-16";

  useEffect(() => {
    if (!shuffleKey || shuffleKey === lastShuffleKeyRef.current) return;
    lastShuffleKeyRef.current = shuffleKey;

    let cancelled = false;

    async function runRiffleShuffle() {
      const container = scope.current;
      if (!container) return;

      if (shouldReduceMotion) {
        try {
          await animate(
            container,
            { opacity: [0.65, 1] },
            { duration: 0.25, ease: "easeOut" }
          );
        } catch {
          // ignore unmount cancellation
        }
        return;
      }

      try {
        // 1. Split the stack into two halves & spread with 3D tilt (~240ms)
        const splitAnims = [];
        for (let i = 0; i < LAYER_COUNT; i++) {
          const el = cardRefs.current[i];
          if (!el) continue;
          const isLeft = i < LEFT_COUNT;
          const posInHalf = isLeft ? i : i - LEFT_COUNT;
          splitAnims.push(
            animate(
              el,
              {
                x: isLeft ? -32 - posInHalf * 1.5 : 32 + posInHalf * 1.5,
                y: -5 - posInHalf * 1.2,
                rotateZ: isLeft ? -9 : 9,
                rotateY: isLeft ? 18 : -18,
                rotateX: 5,
                scale: 1.01,
              },
              {
                type: "spring",
                stiffness: 340,
                damping: 24,
                duration: 0.24,
              }
            )
          );
        }
        await Promise.all(splitAnims);
        if (cancelled) return;

        // 2. Riffle bridge & interleave (~440ms)
        const bridgeAnims = INTERLEAVE_ORDER.map((cardIdx, orderIdx) => {
          const el = cardRefs.current[cardIdx];
          if (!el) return Promise.resolve();
          return animate(
            el,
            {
              x: orderIdx % 2 === 0 ? -3 : 3,
              y: -16 - orderIdx * 1.6,
              rotateZ: orderIdx % 2 === 0 ? -1.5 : 1.5,
              rotateY: 0,
              rotateX: 14,
              scale: 1.03,
            },
            {
              type: "spring",
              stiffness: 380,
              damping: 22,
              delay: orderIdx * 0.028,
            }
          );
        });
        await Promise.all(bridgeAnims);
        if (cancelled) return;

        // 3. Square up back to stacked resting offsets (~340ms)
        const squareAnims = [];
        for (let i = 0; i < LAYER_COUNT; i++) {
          const el = cardRefs.current[i];
          if (!el) continue;
          squareAnims.push(
            animate(el, getRestTransform(i), {
              type: "spring",
              stiffness: 400,
              damping: 26,
              delay: (LAYER_COUNT - 1 - i) * 0.012,
            })
          );
        }
        await Promise.all(squareAnims);
      } catch {
        // Animation safely aborted on unmount or re-trigger
      }
    }

    runRiffleShuffle();

    return () => {
      cancelled = true;
    };
  }, [shuffleKey, animate, scope, shouldReduceMotion]);

  return (
    <div
      ref={(node) => {
        scope.current = node;
        if (typeof deckRef === "function") deckRef(node);
        else if (deckRef && typeof deckRef === "object") deckRef.current = node;
      }}
      className={`relative shrink-0 select-none ${dims}`}
      style={{ perspective: "800px", transformStyle: "preserve-3d" }}
      aria-hidden="true"
    >
      {/* Static soft table shadow under the stack */}
      <div className="pointer-events-none absolute -bottom-1.5 left-1 right-1 h-3 rounded-full bg-black/55 blur-sm" />

      {Array.from({ length: LAYER_COUNT }, (_, i) => {
        const isTop = i === LAYER_COUNT - 1;
        const rest = getRestTransform(i);

        return (
          <div
            key={i}
            ref={(el) => {
              cardRefs.current[i] = el;
            }}
            data-deck-card={i}
            style={{
              zIndex: i + 1,
              transform: `translate3d(${rest.x}px, ${rest.y}px, 0)`,
              willChange: isShuffling ? "transform" : "auto",
            }}
            className="absolute inset-0 flex items-center justify-center rounded-lg border border-gold/60 bg-gradient-to-br from-[#2A2108] via-[#15110A] to-[#2A2108] shadow-[0_2px_6px_rgba(0,0,0,0.65)]"
          >
            <div className="pointer-events-none absolute inset-1 rounded-md border border-gold/30" />
            <span className="text-lg leading-none text-gold/75">♦</span>

            {/* Idle subtle gold glow pulse on the top card (opacity-only for 60fps) */}
            {isTop && !isShuffling && !shouldReduceMotion && (
              <motion.div
                className="pointer-events-none absolute -inset-0.5 rounded-lg border border-gold/70 shadow-[0_0_16px_rgba(245,200,66,0.35)]"
                animate={{ opacity: [0.2, 0.75, 0.2] }}
                transition={{
                  duration: 2.6,
                  repeat: Infinity,
                  ease: "easeInOut",
                }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
