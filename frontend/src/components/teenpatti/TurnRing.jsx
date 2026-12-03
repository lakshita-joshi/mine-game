import React, { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";

const DEFAULT_TURN_MS = 30000;

export default function TurnRing({
  turnEndsAt,
  totalMs = DEFAULT_TURN_MS,
  size = 40,
  strokeWidth = 3,
}) {
  const shouldReduceMotion = useReducedMotion();
  const circleRef = useRef(null);
  const [isUrgent, setIsUrgent] = useState(false);

  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  useEffect(() => {
    if (!turnEndsAt) {
      setIsUrgent(false);
      return undefined;
    }

    const endMs = new Date(turnEndsAt).getTime();
    if (Number.isNaN(endMs)) return undefined;

    let rafId = null;
    let lastUrgent = null;

    function tick() {
      const remaining = Math.max(0, endMs - Date.now());
      const ratio = Math.min(1, remaining / totalMs);
      const offset = circumference * (1 - ratio);
      const urgent = remaining <= 5000 && remaining > 0;

      if (circleRef.current) {
        circleRef.current.style.strokeDashoffset = String(offset);
        circleRef.current.style.stroke = urgent ? "#EF4444" : "#F5C842";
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

    let intervalId = null;
    if (shouldReduceMotion) {
      intervalId = setInterval(tick, 500);
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (intervalId) clearInterval(intervalId);
    };
  }, [turnEndsAt, totalMs, circumference, shouldReduceMotion]);

  if (!turnEndsAt) return null;

  return (
    <div
      className="pointer-events-none absolute inset-0 flex items-center justify-center"
      aria-hidden="true"
    >
      <motion.div
        animate={
          isUrgent && !shouldReduceMotion
            ? { opacity: [0.65, 1, 0.65], scale: [1, 1.07, 1] }
            : { opacity: 1, scale: 1 }
        }
        transition={
          isUrgent && !shouldReduceMotion
            ? { duration: 0.7, repeat: Infinity, ease: "easeInOut" }
            : { duration: 0.15 }
        }
        className="flex items-center justify-center"
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="rgba(245, 200, 66, 0.18)"
            strokeWidth={strokeWidth}
          />
          <circle
            ref={circleRef}
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#F5C842"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={0}
          />
        </svg>
      </motion.div>
    </div>
  );
}
