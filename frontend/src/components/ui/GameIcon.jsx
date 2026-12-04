import React from "react";
import { Bomb, Spade, TrendingUp, Swords, Gem } from "lucide-react";

const GAME_ICONS = {
  mines: Bomb,
  teenpatti: Spade,
  crash: TrendingUp,
  dragontiger: Swords,
};

export default function GameIcon({ game, size = 20, className = "text-gold" }) {
  const Icon = GAME_ICONS[game] || Gem;
  return (
    <Icon
      size={size}
      strokeWidth={1.75}
      className={className}
      aria-hidden="true"
    />
  );
}
