import React, { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";

export default function ActionButton({
  children,
  onClick,
  disabled = false,
  className = "",
  type = "button",
  ...rest
}) {
  const shouldReduceMotion = useReducedMotion();
  const [ripples, setRipples] = useState([]);
  const timeoutIdsRef = useRef([]);

  useEffect(() => {
    return () => {
      timeoutIdsRef.current.forEach((id) => clearTimeout(id));
      timeoutIdsRef.current = [];
    };
  }, []);

  function handlePointerDown(e) {
    if (disabled || shouldReduceMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX ? e.clientX - rect.left : rect.width / 2;
    const y = e.clientY ? e.clientY - rect.top : rect.height / 2;
    const size = Math.max(rect.width, rect.height) * 1.4;
    const id = `${Date.now()}-${Math.random()}`;
    setRipples((prev) => [...prev.slice(-2), { id, x, y, size }]);
    const tid = setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id));
    }, 450);
    timeoutIdsRef.current.push(tid);
  }

  return (
    <motion.button
      type={type}
      disabled={disabled}
      onPointerDown={handlePointerDown}
      onClick={onClick}
      whileTap={!disabled && !shouldReduceMotion ? { scale: 0.97 } : undefined}
      transition={{ duration: 0.08 }}
      className={`relative overflow-hidden select-none disabled:cursor-not-allowed disabled:opacity-40 ${className}`}
      {...rest}
    >
      <span className="relative z-10 flex items-center justify-center gap-1">
        {children}
      </span>

      {ripples.map((r) => (
        <motion.span
          key={r.id}
          aria-hidden="true"
          initial={{ scale: 0, opacity: 0.45 }}
          animate={{ scale: 1, opacity: 0 }}
          transition={{ duration: 0.42, ease: "easeOut" }}
          style={{
            width: r.size,
            height: r.size,
            left: r.x - r.size / 2,
            top: r.y - r.size / 2,
            willChange: "transform, opacity",
          }}
          className="pointer-events-none absolute rounded-full bg-gold/40"
        />
      ))}
    </motion.button>
  );
}
