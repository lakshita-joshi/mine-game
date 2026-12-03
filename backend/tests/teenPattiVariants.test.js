import { dealHands } from "../utils/dealCards.js";
import {
  VARIANTS,
  VARIANT_LIST,
  getPublicVariantList,
} from "../utils/teenPattiVariants.js";

const c = (rank, suit) => ({ rank, suit });

describe("teenPattiVariants", () => {
  test("defines all 10 games and public list metadata", () => {
    expect(VARIANT_LIST).toHaveLength(10);
    const publicList = getPublicVariantList();
    expect(publicList.map((v) => v.id)).toEqual([
      "classic",
      "ak47",
      "love1942",
      "muflis",
      "joker",
      "lowest_joker",
      "highest_joker",
      "nine99",
      "best_of_4",
      "best_of_5",
    ]);
  });

  test("6 players in Best of Five get 30 different cards", () => {
    const { hands, remainingDeckOrder } = dealHands({
      serverSeed: "seed-bo5",
      clientSeed: "table-bo5",
      nonce: 1,
      playerCount: 6,
      cardsPerPlayer: 5,
    });
    expect(hands).toHaveLength(6);
    hands.forEach((h) => expect(h).toHaveLength(5));
    const all = hands.flat().map((x) => `${x.rank}${x.suit}`);
    expect(new Set(all).size).toBe(30);
    expect(remainingDeckOrder).toHaveLength(22);
  });

  test("classic: ranks hands and detects exact ties", () => {
    const v = VARIANTS.classic;
    const trail = v.evaluate([c("5", "S"), c("5", "H"), c("5", "D")]);
    const pureSeq = v.evaluate([c("A", "S"), c("K", "S"), c("Q", "S")]);
    expect(v.compare(trail, pureSeq)).toBe(1);

    const tieA = v.evaluate([c("A", "S"), c("K", "H"), c("9", "D")]);
    const tieB = v.evaluate([c("A", "C"), c("K", "D"), c("9", "S")]);
    expect(v.compare(tieA, tieB)).toBe(0);
  });

  test("ak47: A, K, 4, 7 are wild; 3 wilds = Trail of Aces", () => {
    const v = VARIANTS.ak47;
    const threeWilds = v.evaluate([c("A", "S"), c("K", "H"), c("4", "D")]);
    expect(threeWilds.handName).toBe("Trail");
    expect(threeWilds.tiebreakers).toEqual([14, 14, 14]);
    expect(threeWilds.wildIndices).toEqual([0, 1, 2]);

    // 2 wilds + 9S => Trail of 9s
    const twoWilds = v.evaluate([c("4", "S"), c("7", "H"), c("9", "D")]);
    expect(twoWilds.tiebreakers).toEqual([9, 9, 9]);
    expect(v.compare(threeWilds, twoWilds)).toBe(1);

    // 1 wild + Q♠, J♠ => Pure Sequence K-Q-J (beats Q-J-10 natural pure sequence)
    const wildPure = v.evaluate([c("Q", "S"), c("J", "S"), c("7", "D")]);
    const lowerPure = v.evaluate([c("Q", "H"), c("J", "H"), c("10", "H")]);
    expect(wildPure.handName).toBe("Pure Sequence");
    expect(v.compare(wildPure, lowerPure)).toBe(1);
  });

  test("love1942: A, 9, 4, 2 are wild", () => {
    const v = VARIANTS.love1942;
    const threeWilds = v.evaluate([c("9", "S"), c("4", "H"), c("2", "D")]);
    expect(threeWilds.tiebreakers).toEqual([14, 14, 14]);

    // 1 wild (2D) + 10S, JS => Q-J-10 Pure Sequence (since K/A? wait: A is wild so 10S+JS+QS = Q-J-10)
    const wildPure = v.evaluate([c("10", "S"), c("J", "S"), c("2", "D")]);
    const color = v.evaluate([c("K", "C"), c("8", "C"), c("5", "C")]);
    expect(wildPure.handName).toBe("Pure Sequence");
    expect(v.compare(wildPure, color)).toBe(1);
  });

  test("muflis: reversed Classic ranking; Ace stays high; A-2-3 is still a sequence", () => {
    const v = VARIANTS.muflis;
    const lowHighCard = v.evaluate([c("5", "S"), c("3", "H"), c("2", "D")]);
    const aceHighCard = v.evaluate([c("A", "S"), c("K", "H"), c("2", "D")]);
    const pair = v.evaluate([c("2", "S"), c("2", "H"), c("3", "D")]);
    const trail = v.evaluate([c("2", "S"), c("2", "H"), c("2", "D")]);
    const aceLowSeq = v.evaluate([c("A", "S"), c("2", "H"), c("3", "D")]);
    const midSeq = v.evaluate([c("4", "S"), c("5", "H"), c("6", "D")]);

    expect(v.compare(lowHighCard, aceHighCard)).toBe(1);
    expect(v.compare(aceHighCard, pair)).toBe(1);
    expect(v.compare(pair, trail)).toBe(1);
    // A-2-3 is the lowest sequence, so in Muflis it beats 4-5-6 sequence, while losing to high card
    expect(v.compare(aceLowSeq, midSeq)).toBe(1);
    expect(v.compare(aceHighCard, aceLowSeq)).toBe(1);
    expect(v.compare(lowHighCard, v.evaluate([c("5", "C"), c("3", "D"), c("2", "S")]))).toBe(0);
  });

  test("joker: uses turned-up jokerCard rank as wild", () => {
    const v = VARIANTS.joker;
    expect(() => v.evaluate([c("6", "S"), c("K", "H"), c("2", "D")], {})).toThrow();

    const ctx = { jokerCard: c("6", "C") };
    const threeJokers = v.evaluate([c("6", "S"), c("6", "H"), c("6", "D")], ctx);
    expect(threeJokers.tiebreakers).toEqual([14, 14, 14]);

    const oneJoker = v.evaluate([c("6", "S"), c("10", "H"), c("J", "H")], ctx);
    expect(oneJoker.handName).toBe("Pure Sequence");
    expect(oneJoker.wildIndices).toEqual([0]);
  });

  test("lowest_joker: lowest rank cards in hand are wild; natural trail = Trail of Aces", () => {
    const v = VARIANTS.lowest_joker;
    // Two 3s are lowest -> both wild -> Trail of 8s
    const twoLowest = v.evaluate([c("3", "S"), c("3", "H"), c("8", "D")]);
    expect(twoLowest.handName).toBe("Trail");
    expect(twoLowest.tiebreakers).toEqual([8, 8, 8]);
    expect(twoLowest.wildIndices).toEqual([0, 1]);

    // Natural trail of 5s -> all 3 are lowest -> Trail of Aces
    const natTrail = v.evaluate([c("5", "S"), c("5", "H"), c("5", "D")]);
    expect(natTrail.tiebreakers).toEqual([14, 14, 14]);
    expect(v.compare(natTrail, twoLowest)).toBe(1);

    // Ace is high (14), so 2 is lowest -> 2 is wild -> A-K-Q Pure Sequence
    const aceHigh = v.evaluate([c("A", "S"), c("K", "S"), c("2", "D")]);
    expect(aceHigh.handName).toBe("Pure Sequence");
    expect(aceHigh.wildIndices).toEqual([2]);
  });

  test("highest_joker: highest rank cards in hand are wild; natural trail = Trail of Aces", () => {
    const v = VARIANTS.highest_joker;
    // Two Aces are highest -> both wild -> Trail of 4s
    const twoHighest = v.evaluate([c("A", "S"), c("A", "H"), c("4", "D")]);
    expect(twoHighest.handName).toBe("Trail");
    expect(twoHighest.tiebreakers).toEqual([4, 4, 4]);
    expect(twoHighest.wildIndices).toEqual([0, 1]);

    // Natural trail of 2s -> all 3 are highest -> Trail of Aces
    const natTrail = v.evaluate([c("2", "S"), c("2", "H"), c("2", "D")]);
    expect(natTrail.tiebreakers).toEqual([14, 14, 14]);
  });

  test("nine99: forms largest 3-digit number closest to 999 ignoring suits", () => {
    const v = VARIANTS.nine99;
    const h999 = v.evaluate([c("9", "S"), c("9", "H"), c("9", "D")]);
    const h981 = v.evaluate([c("A", "S"), c("9", "H"), c("8", "D")]);
    const h980 = v.evaluate([c("K", "S"), c("9", "H"), c("8", "D")]);
    const h000 = v.evaluate([c("10", "S"), c("J", "H"), c("Q", "D")]);
    const tie980 = v.evaluate([c("10", "C"), c("9", "D"), c("8", "S")]);

    expect(h999.score).toBe(999);
    expect(h981.score).toBe(981);
    expect(h980.score).toBe(980);
    expect(h000.score).toBe(0);

    expect(v.compare(h999, h981)).toBe(1);
    expect(v.compare(h981, h980)).toBe(1);
    expect(v.compare(h980, h000)).toBe(1);
    expect(v.compare(h980, tie980)).toBe(0);
  });

  test("best_of_4 and best_of_5 pick best 3 cards under Classic ranking", () => {
    const bo4 = VARIANTS.best_of_4;
    const res4 = bo4.evaluate([c("A", "S"), c("2", "C"), c("A", "H"), c("A", "D")]);
    expect(res4.handName).toBe("Trail");
    expect(res4.usedIndices).toEqual([0, 2, 3]);

    const bo5 = VARIANTS.best_of_5;
    const res5 = bo5.evaluate([c("2", "C"), c("K", "S"), c("Q", "S"), c("J", "S"), c("5", "D")]);
    expect(res5.handName).toBe("Pure Sequence");
    expect(res5.usedIndices).toEqual([1, 2, 3]);
  });
});
