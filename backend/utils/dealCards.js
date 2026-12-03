import { createDeck } from "./cards.js";
import { shuffleDeck } from "./provablyFair.js";

/**
 * Deals `cardsPerPlayer` cards (default 3) to each of `playerCount` seats
 * from a provably-fair shuffle. Returns { hands, remainingDeckOrder }.
 */
export function dealHands({
  serverSeed,
  clientSeed,
  nonce,
  playerCount,
  cardsPerPlayer = 3,
}) {
  const deck = createDeck(); // 52 cards, fixed order
  if (playerCount * cardsPerPlayer > deck.length) {
    throw new Error("Not enough cards in deck for all players");
  }

  const shuffledOrder = shuffleDeck({ serverSeed, clientSeed, nonce, deckSize: deck.length });
  const shuffledDeck = shuffledOrder.map((i) => deck[i]);

  const hands = [];
  for (let p = 0; p < playerCount; p++) {
    hands.push(shuffledDeck.slice(p * cardsPerPlayer, (p + 1) * cardsPerPlayer));
  }

  return { hands, remainingDeckOrder: shuffledDeck.slice(playerCount * cardsPerPlayer) };
}