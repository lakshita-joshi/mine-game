import { createDeck, rankValue, SUITS, RANKS } from "./cards.js";
import { evaluateHand, compareHands, HAND_RANKS } from "./teenPattiLogic.js";

const HAND_NAMES = {
  [HAND_RANKS.TRAIL]: "Trail",
  [HAND_RANKS.PURE_SEQUENCE]: "Pure Sequence",
  [HAND_RANKS.SEQUENCE]: "Sequence",
  [HAND_RANKS.COLOR]: "Color",
  [HAND_RANKS.PAIR]: "Pair",
  [HAND_RANKS.HIGH_CARD]: "High Card",
};

const FULL_DECK = createDeck();

function assertValidCards(hand, expectedCount) {
  if (!Array.isArray(hand) || hand.length !== expectedCount) {
    throw new Error(`Expected ${expectedCount} cards`);
  }
  for (const card of hand) {
    if (!card || typeof card !== "object" || !RANKS.includes(card.rank) || !SUITS.includes(card.suit)) {
      throw new Error("Invalid card in hand");
    }
  }
}

function evaluateClassic(hand) {
  const res = evaluateHand(hand, 3);
  return {
    ...res,
    handName: HAND_NAMES[res.category],
    usedIndices: [0, 1, 2],
    wildIndices: [],
  };
}

function evaluateWithWildIndices(hand, wildIndices) {
  assertValidCards(hand, 3);
  const wildSet = new Set(wildIndices);
  const naturals = hand.filter((_, idx) => !wildSet.has(idx));

  // 3 wilds => Trail of Aces
  if (naturals.length === 0) {
    return {
      category: HAND_RANKS.TRAIL,
      tiebreakers: [14, 14, 14],
      handName: HAND_NAMES[HAND_RANKS.TRAIL],
      usedIndices: [0, 1, 2],
      wildIndices: [0, 1, 2],
    };
  }

  // 2 wilds + 1 natural => Trail of the natural's rank is always optimal
  if (naturals.length === 1) {
    const val = rankValue(naturals[0].rank);
    return {
      category: HAND_RANKS.TRAIL,
      tiebreakers: [val, val, val],
      handName: HAND_NAMES[HAND_RANKS.TRAIL],
      usedIndices: [0, 1, 2],
      wildIndices,
    };
  }

  // 1 wild + 2 naturals => check all 52 candidate substitutions
  if (naturals.length === 2) {
    let best = null;
    for (const candidate of FULL_DECK) {
      const evaluated = evaluateHand([naturals[0], naturals[1], candidate], 3);
      if (!best || compareHands(evaluated, best) > 0) {
        best = evaluated;
      }
    }
    return {
      ...best,
      handName: HAND_NAMES[best.category],
      usedIndices: [0, 1, 2],
      wildIndices,
    };
  }

  // 0 wilds
  const res = evaluateHand(hand, 3);
  return {
    ...res,
    handName: HAND_NAMES[res.category],
    usedIndices: [0, 1, 2],
    wildIndices: [],
  };
}

function evaluateRankWild(hand, wildRanks) {
  assertValidCards(hand, 3);
  const wildIndices = [];
  hand.forEach((c, i) => {
    if (wildRanks.has(c.rank)) wildIndices.push(i);
  });
  return evaluateWithWildIndices(hand, wildIndices);
}

function evaluateBestSubset(hand, expectedCount) {
  assertValidCards(hand, expectedCount);
  let bestEval = null;
  let bestIndices = [0, 1, 2];

  for (let i = 0; i < expectedCount - 2; i++) {
    for (let j = i + 1; j < expectedCount - 1; j++) {
      for (let k = j + 1; k < expectedCount; k++) {
        const subset = [hand[i], hand[j], hand[k]];
        const evaluated = evaluateHand(subset, 3);
        if (!bestEval || compareHands(evaluated, bestEval) > 0) {
          bestEval = evaluated;
          bestIndices = [i, j, k];
        }
      }
    }
  }

  return {
    ...bestEval,
    handName: HAND_NAMES[bestEval.category],
    usedIndices: bestIndices,
    wildIndices: [],
  };
}

function nine99Digit(rank) {
  if (rank === "A") return 1;
  if (rank === "10" || rank === "J" || rank === "Q" || rank === "K") return 0;
  return Number(rank);
}

const AK47_RANKS = new Set(["A", "K", "4", "7"]);
const LOVE1942_RANKS = new Set(["A", "9", "4", "2"]);

export const VARIANT_LIST = [
  {
    id: "classic",
    name: "Classic",
    description: "Classic 3-card Teen Patti ranking",
    cardsPerPlayer: 3,
    usesJokerCard: false,
    evaluate: (hand) => evaluateClassic(hand),
    compare: (a, b) => compareHands(a, b),
  },
  {
    id: "ak47",
    name: "AK47",
    description: "Every A, K, 4, and 7 is wild",
    cardsPerPlayer: 3,
    usesJokerCard: false,
    evaluate: (hand) => evaluateRankWild(hand, AK47_RANKS),
    compare: (a, b) => compareHands(a, b),
  },
  {
    id: "love1942",
    name: "1942 A Love Story",
    description: "Every A, 9, 4, and 2 is wild",
    cardsPerPlayer: 3,
    usesJokerCard: false,
    evaluate: (hand) => evaluateRankWild(hand, LOVE1942_RANKS),
    compare: (a, b) => compareHands(a, b),
  },
  {
    id: "muflis",
    name: "Muflis",
    description: "Classic ranking reversed — lowest hand wins",
    cardsPerPlayer: 3,
    usesJokerCard: false,
    evaluate: (hand) => evaluateClassic(hand),
    compare: (a, b) => {
      const cmp = compareHands(a, b);
      return cmp === 0 ? 0 : -cmp;
    },
  },
  {
    id: "joker",
    name: "Joker",
    description: "Turned-up card rank is wild for everyone",
    cardsPerPlayer: 3,
    usesJokerCard: true,
    evaluate: (hand, context) => {
      const jokerRank = context?.jokerCard?.rank;
      if (!jokerRank || !RANKS.includes(jokerRank)) {
        throw new Error("Joker card is required for Joker game");
      }
      return evaluateRankWild(hand, new Set([jokerRank]));
    },
    compare: (a, b) => compareHands(a, b),
  },
  {
    id: "lowest_joker",
    name: "Lowest Joker",
    description: "All cards of the lowest rank in your hand are wild",
    cardsPerPlayer: 3,
    usesJokerCard: false,
    evaluate: (hand) => {
      assertValidCards(hand, 3);
      const minVal = Math.min(...hand.map((c) => rankValue(c.rank)));
      const wildIndices = [];
      hand.forEach((c, i) => {
        if (rankValue(c.rank) === minVal) wildIndices.push(i);
      });
      return evaluateWithWildIndices(hand, wildIndices);
    },
    compare: (a, b) => compareHands(a, b),
  },
  {
    id: "highest_joker",
    name: "Highest Joker",
    description: "All cards of the highest rank in your hand are wild",
    cardsPerPlayer: 3,
    usesJokerCard: false,
    evaluate: (hand) => {
      assertValidCards(hand, 3);
      const maxVal = Math.max(...hand.map((c) => rankValue(c.rank)));
      const wildIndices = [];
      hand.forEach((c, i) => {
        if (rankValue(c.rank) === maxVal) wildIndices.push(i);
      });
      return evaluateWithWildIndices(hand, wildIndices);
    },
    compare: (a, b) => compareHands(a, b),
  },
  {
    id: "nine99",
    name: "999",
    description: "Digits (A=1, 10/J/Q/K=0) form highest number; closest to 999 wins",
    cardsPerPlayer: 3,
    usesJokerCard: false,
    evaluate: (hand) => {
      assertValidCards(hand, 3);
      const digits = hand.map((c) => nine99Digit(c.rank)).sort((a, b) => b - a);
      const score = digits[0] * 100 + digits[1] * 10 + digits[2];
      return {
        score,
        digits,
        handName: String(score).padStart(3, "0"),
        usedIndices: [0, 1, 2],
        wildIndices: [],
      };
    },
    compare: (a, b) => {
      if (a.score === b.score) return 0;
      return a.score > b.score ? 1 : -1;
    },
  },
  {
    id: "best_of_4",
    name: "Best of Four",
    description: "4 cards dealt; server picks your best 3 under Classic ranking",
    cardsPerPlayer: 4,
    usesJokerCard: false,
    evaluate: (hand) => evaluateBestSubset(hand, 4),
    compare: (a, b) => compareHands(a, b),
  },
  {
    id: "best_of_5",
    name: "Best of Five",
    description: "5 cards dealt; server picks your best 3 under Classic ranking",
    cardsPerPlayer: 5,
    usesJokerCard: false,
    evaluate: (hand) => evaluateBestSubset(hand, 5),
    compare: (a, b) => compareHands(a, b),
  },
];

export const VARIANTS = Object.fromEntries(VARIANT_LIST.map((v) => [v.id, v]));

export function isKnownVariant(variantId) {
  return Object.prototype.hasOwnProperty.call(VARIANTS, variantId);
}

export function getVariantConfig(variantId = "classic") {
  return VARIANTS[variantId] || VARIANTS.classic;
}

export function getPublicVariantList() {
  return VARIANT_LIST.map(({ id, name, description, cardsPerPlayer }) => ({
    id,
    name,
    description,
    cardsPerPlayer,
  }));
}
