import React, { useEffect, useRef } from "react";
import { animate, motion, useMotionValue, useReducedMotion } from "framer-motion";

export default function PotCounter({
  value = 0,
  bootKey = 0,
  bootDelaySec = 0.65,
  className = "",
}) {
  const shouldReduceMotion = useReducedMotion();
  const textRef = useRef(null);
  const pulseRef = useRef(null);
  const motionVal = useMotionValue(value);
  const lastBootKeyRef = useRef(bootKey);
  const prevValueRef = useRef(value);

  useEffect(() => {
    const target = Number(value) || 0;
    const isBootSequence = bootKey && bootKey !== lastBootKeyRef.current && target > 0;
    if (bootKey) {
      lastBootKeyRef.current = bootKey;
    }

    if (shouldReduceMotion) {
      motionVal.set(target);
      prevValueRef.current = target;
      if (textRef.current) {
        textRef.current.textContent = target.toLocaleString();
      }
      return undefined;
    }

    let timeoutId = null;
    let controls = null;

    if (isBootSequence) {
      motionVal.set(0);
      if (textRef.current) textRef.current.textContent = "0";

      timeoutId = setTimeout(() => {
        controls = animate(motionVal, target, {
          duration: 0.45,
          ease: [0.22, 1, 0.36, 1],
          onUpdate: (latest) => {
            if (textRef.current) {
              textRef.current.textContent = Math.round(latest).toLocaleString();
            }
          },
          onComplete: () => {
            if (pulseRef.current) {
              animate(
                pulseRef.current,
                { scale: [1, 1.14, 1] },
                { duration: 0.24, ease: "easeOut" }
              );
            }
          },
        });
      }, Math.max(0, bootDelaySec * 1000));
    } else if (prevValueRef.current !== target) {
      const start = prevValueRef.current;
      motionVal.set(start);
      controls = animate(motionVal, target, {
        duration: 0.35,
        ease: "easeOut",
        onUpdate: (latest) => {
          if (textRef.current) {
            textRef.current.textContent = Math.round(latest).toLocaleString();
          }
        },
      });
    } else if (textRef.current) {
      textRef.current.textContent = target.toLocaleString();
    }

    prevValueRef.current = target;

    return () => {
      if (timeoutId) clearTimeout(timeoutId);
      if (controls) controls.stop();
    };
  }, [value, bootKey, bootDelaySec, motionVal, shouldReduceMotion]);

  return (
    <motion.span
      ref={(node) => {
        textRef.current = node;
        pulseRef.current = node;
      }}
      className={`inline-block ${className}`}
    >
      {(Number(value) || 0).toLocaleString()}
    </motion.span>
  );
}
