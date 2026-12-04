import React, { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Sparkles,
  Flame,
  Heart,
  ArrowDownUp,
  ArrowDown,
  ArrowUp,
  Hash,
  Layers,
  Crown,
  Spade,
} from "lucide-react";

const VARIANT_ICONS = {
  classic: Spade,
  ak47: Flame,
  love1942: Heart,
  muflis: ArrowDownUp,
  joker: Sparkles,
  lowest_joker: ArrowDown,
  highest_joker: ArrowUp,
  nine99: Hash,
  best_of_4: Layers,
  best_of_5: Crown,
};

const VARIANT_TIMEOUT_MS = 15000;

function VariantProgressBar({ expiresAt, shouldReduceMotion }) {
  const barRef = useRef(null);
  const [isUrgent, setIsUrgent] = useState(false);

  useEffect(() => {
    if (!expiresAt) {
      setIsUrgent(false);
      return undefined;
    }

    const endMs = new Date(expiresAt).getTime();
    if (Number.isNaN(endMs)) return undefined;

    let rafId = null;
    let intervalId = null;
    let lastUrgent = null;

    function tick() {
      const remaining = Math.max(0, endMs - Date.now());
      const ratio = Math.min(1, remaining / VARIANT_TIMEOUT_MS);
      const urgent = remaining <= 3000 && remaining > 0;

      if (barRef.current) {
        barRef.current.style.transform = `scaleX(${ratio})`;
      }
      if (urgent !== lastUrgent) {
        lastUrgent = urgent;
        setIsUrgent(urgent);
      }
      if (remaining > 0 && !shouldReduceMotion) {
        rafId = requestAnimationFrame(tick);
      }
    }

    tick();
    if (shouldReduceMotion) {
      intervalId = setInterval(tick, 300);
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (intervalId) clearInterval(intervalId);
    };
  }, [expiresAt, shouldReduceMotion]);

  if (!expiresAt) return null;

  return (
    <div
      className="absolute inset-x-0 top-0 h-1 overflow-hidden rounded-t-2xl bg-void/70"
      aria-hidden="true"
    >
      <div
        ref={barRef}
        style={{ transformOrigin: "left center", willChange: "transform" }}
        className={`h-full w-full transition-colors duration-200 ${
          isUrgent ? "bg-loss" : "bg-gradient-to-r from-gold-deep via-gold to-gold"
        }`}
      />
    </div>
  );
}

function ShufflingCardsIcon({ shouldReduceMotion }) {
  return (
    <div className="relative flex h-5 w-6 shrink-0 items-center justify-center" aria-hidden="true">
      <motion.div
        animate={
          shouldReduceMotion
            ? undefined
            : { x: [-2, 2, -2], rotate: [-8, -2, -8] }
        }
        transition={
          shouldReduceMotion
            ? undefined
            : { duration: 0.9, repeat: Infinity, ease: "easeInOut" }
        }
        className="absolute h-4 w-3 rounded-[2px] border border-gold/70 bg-[#2A2108]"
      />
      <motion.div
        animate={
          shouldReduceMotion
            ? undefined
            : { x: [2, -2, 2], rotate: [8, 2, 8] }
        }
        transition={
          shouldReduceMotion
            ? undefined
            : { duration: 0.9, repeat: Infinity, ease: "easeInOut" }
        }
        className="relative h-4 w-3 rounded-[2px] border border-gold bg-[#15110A]"
      />
    </div>
  );
}

export default function VariantPicker({
  activeVariantChoice,
  isVariantChooser,
  chooserName,
  variantsList,
  onChooseVariant,
  bannerTitleRef,
}) {
  const shouldReduceMotion = useReducedMotion();
  const [selectedId, setSelectedId] = useState(null);
  const [flyPill, setFlyPill] = useState(null);
  const flyTimerRef = useRef(null);

  useEffect(() => {
    setSelectedId(null);
    return () => {
      if (flyTimerRef.current) {
        clearTimeout(flyTimerRef.current);
        flyTimerRef.current = null;
      }
    };
  }, [activeVariantChoice?.roundNumber]);

  if (!activeVariantChoice) return null;

  function handleSelect(variant, event) {
    if (selectedId) return;
    setSelectedId(variant.id);

    if (!shouldReduceMotion && bannerTitleRef?.current && event?.currentTarget) {
      const fromRect = event.currentTarget.getBoundingClientRect();
      const toRect = bannerTitleRef.current.getBoundingClientRect();
      setFlyPill({
        name: variant.name,
        fromX: fromRect.left + 16,
        fromY: fromRect.top + 10,
        toX: toRect.left,
        toY: toRect.top,
      });
      flyTimerRef.current = setTimeout(() => {
        setFlyPill(null);
      }, 450);
    }

    onChooseVariant(variant.id);
  }

  return (
    <>
      {flyPill && (
        <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden" aria-hidden="true">
          <motion.div
            initial={{ x: flyPill.fromX, y: flyPill.fromY, scale: 1.05, opacity: 1 }}
            animate={{ x: flyPill.toX, y: flyPill.toY, scale: 1, opacity: [1, 1, 0] }}
            transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
            style={{ willChange: "transform, opacity" }}
            className="inline-block rounded-lg border border-gold bg-elevated px-2.5 py-0.5 font-display text-sm font-bold text-gold shadow-[0_0_16px_rgba(245,200,66,0.45)]"
          >
            {flyPill.name}
          </motion.div>
        </div>
      )}

      <motion.div
        initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="relative z-30 overflow-hidden rounded-2xl border border-gold/30 bg-elevated p-3 pt-3.5"
      >
        {/* Thin 15s draining progress bar across the top of the panel */}
        <VariantProgressBar
          expiresAt={activeVariantChoice.expiresAt}
          shouldReduceMotion={shouldReduceMotion}
        />

        <div className="mb-2 flex items-center gap-2">
          {isVariantChooser ? (
            <Sparkles size={15} className="shrink-0 text-gold" />
          ) : (
            <ShufflingCardsIcon shouldReduceMotion={shouldReduceMotion} />
          )}
          <p className="font-display text-sm font-semibold text-chalk">
            {isVariantChooser
              ? "You won! Pick the next game"
              : `${chooserName} is choosing…`}
          </p>
        </div>

        {isVariantChooser && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {variantsList.map((v, idx) => {
              const Icon = VARIANT_ICONS[v.id] || Sparkles;
              const isChosen = selectedId === v.id;
              const isDimmed = Boolean(selectedId && !isChosen);

              return (
                <motion.button
                  key={v.id}
                  type="button"
                  onClick={(e) => handleSelect(v, e)}
                  initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
                  animate={{
                    opacity: isDimmed ? 0.25 : 1,
                    y: 0,
                    scale: isChosen ? 1.04 : isDimmed ? 0.97 : 1,
                  }}
                  whileHover={!selectedId && !shouldReduceMotion ? { y: -3 } : undefined}
                  whileFocus={!selectedId && !shouldReduceMotion ? { y: -3 } : undefined}
                  transition={{
                    duration: 0.2,
                    delay: selectedId || shouldReduceMotion ? 0 : idx * 0.04,
                  }}
                  style={{ willChange: "transform, opacity" }}
                  className={[
                    "flex flex-col items-start rounded-xl border p-2 text-left transition-colors focus:outline-none",
                    isChosen
                      ? "border-gold bg-gold/15 ring-1 ring-gold shadow-[0_0_16px_rgba(245,200,66,0.3)]"
                      : "border-rim bg-raised hover:border-gold/60 hover:bg-gold/5 focus:border-gold/60 focus:ring-1 focus:ring-gold/50",
                  ].join(" ")}
                >
                  <div className="flex w-full items-center justify-between gap-1.5">
                    <span className="flex min-w-0 items-center gap-1.5 font-display text-xs font-semibold text-gold">
                      <Icon size={13} className="shrink-0" />
                      <span className="truncate">{v.name}</span>
                    </span>
                    <span className="shrink-0 rounded bg-void/60 px-1.5 py-0.5 font-mono text-[9px] text-fog">
                      {v.cardsPerPlayer}c
                    </span>
                  </div>
                  <span className="mt-1 line-clamp-2 font-mono text-[10px] leading-snug text-silver">
                    {v.description}
                  </span>
                </motion.button>
              );
            })}
          </div>
        )}
      </motion.div>
    </>
  );
}
