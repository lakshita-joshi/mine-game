# Teen Patti: complete fix + game variations

Instructions for the coding agent. Repository: `lakshita-joshi/mine-game` (React + Vite frontend, Express + Socket.IO + Mongoose backend, ES modules). Written against commit `842fac3` ("crash timer added"). If the code has moved on, check each item against the current code first.

## 0. Working rules

- Change **Teen Patti only**. Do not change the behaviour of Mines, Crash, Dragon Tiger, auth or admin.
- Shared files may be edited only as far as Teen Patti needs: `backend/app.js` (only `teenpatti:*` handlers, their helpers, socket room setup and startup recovery), `backend/services/walletService.js` (add an optional session argument, same behaviour without it), `backend/utils/cards.js` and `backend/utils/provablyFair.js` (add only).
- Do **not** change the card order in `createDeck()` or the output of `pickIndices` / `shuffleDeck`. Dragon Tiger, Mines and past round verification depend on them.
- Do not edit `frontend/dist`. Do not commit `.env`.
- The server decides everything. Never trust the client for turn, stake, seen/blind state, cards or chosen game.
- Work in two phases. Finish Phase 1 with passing tests, show me the result and wait for approval before Phase 2.
- Work on a new branch. Ask before pushing.

## Files in scope

| Area | Files |
|---|---|
| Engine | `backend/services/teenpattiEngine.js` |
| Cards | `backend/utils/teenPattiLogic.js`, `dealCards.js`, `turnTimers.js` |
| Data | `backend/models/Table.js`, `GameSession.js` (use as is) |
| API | `backend/app.js`, `controllers/tableController.js`, `routes/tableRoutes.js` |
| Frontend | `hooks/useTeenPattiSocket.js`, `pages/TeenPattiTablePage.jsx`, `pages/TeenPattiLobbyPage.jsx`, `components/teenpatti/` (all under `frontend/src`) |
| Tests | `backend/tests/` |

---

## Phase 1: fixes

### 1.1 One action at a time, money all-or-nothing

Problem: sending `teenpatti:showdown` several times at once pays the pot several times, because `creditPayout` runs before `table.save()`. A double Start can charge boots twice.

- Add a per-table async lock. Every table change goes through it: join, start, see, bet, fold, show, side-show request/response/expiry, auto-fold, leave, disconnect removal, game choice. Load the table **inside** the lock and recheck all conditions there. The app runs as one server instance; note that in a comment.
- Wrap each operation that moves coins in a MongoDB transaction (`mongoose.connection.transaction`), covering wallet updates, table save and round records. Pass the session to every query.
- Transactions need a replica set (MongoDB Atlas already is one). Document local setup in `backend/README.md` and fail with a clear message if transactions are unavailable.
- Emit socket events only after the transaction commits.

### 1.2 Starting a round (`startRound`)

Problem: if one player cannot pay the boot, players before them are charged and no round starts. Players who left can be charged.

- First remove seats with `leftTable`.
- Players with balance below `minStake` sit out: not charged, not dealt, `isPlaying = false`, shown as "Sitting out".
- Require at least 2 eligible players, otherwise change nothing.
- Only the host (`seats[0]`) can start. Reject if a round is running. Do not skip the host check when `userId` is missing.
- Deal only to eligible seats. Reset `isPlaying`, `hasSeenHand`, `currentStake`, hand and any pending side-show for every seat.
- The first turn is the first eligible seat.

### 1.3 Joining

Problem: a player who joins mid-round is `isPlaying: true` with no cards. An empty hand evaluates as a Color, so they can win the pot without paying. A seated player refreshing a full table gets "Table is full".

- Check "already seated" **before** "table full".
- Joining mid-round creates a seat with `isPlaying: false` that is dealt in from the next round.
- A player who left mid-round and rejoins before it ends gets `leftTable = false` but stays folded.
- Require balance of at least `minStake` for a new seat.
- `evaluateHand` must throw on anything other than valid cards of the expected count.

### 1.4 Hidden cards and blind/seen

Problem: every player receives their cards at round start, so they can read them in dev tools while paying the blind price.

- Do not send `teenpatti:private-hand` at round start.
- `teenpatti:see-hand` sets `hasSeenHand` on the server, then sends the cards to that user only. It cannot be undone within the round.
- `teenpatti:request-hand` returns cards only if `hasSeenHand` is already true and the round is running.
- Remove `seesHand` from the bet payload and ignore it if sent.
- The frontend takes seen/blind from the server seat data. Delete the local `hasSeenHand` state (it is lost on refresh and shows the wrong chaal amount).
- The public table view must never contain hands or `serverSeed`.
- Blind chaal = `minStake`; seen chaal = `2 × minStake`.

### 1.5 Show

Problem: any player can call Show on their turn, free, with any number of players.

- Allowed only on your turn and only when exactly 2 players are active.
- Costs the caller one chaal at their blind/seen price, added to the pot first.
- Higher hand wins the whole pot. On an exact tie the caller loses.
- A player who cannot afford chaal or Show can only fold. Disable those buttons and say why.

### 1.6 Side-show

Problem: `resolveSideShow` accepts a response nobody asked for, so any player can force a comparison with anyone, at any time.

- Allowed only on your turn, with 3 or more active players, when you and the previous active player have both seen your cards.
- Requesting costs one seen chaal.
- Store the pending request on the table: round number, requester, target, expiry (15 s).
- While pending, the requester cannot take another action and the turn timer is paused.
- Only the stored target may answer, only for the stored round, only once. Take requester and target from stored data, never from the client.
- Accept: the lower hand folds; on a tie the requester folds. Send both hands privately to those two players only.
- Decline or expiry: nobody folds.
- In every outcome the turn then moves to the next active player after the requester.
- Clear the request if either player leaves or the round ends.
- In the UI, show the name of the player who folded.

### 1.7 Turn timer, leaving and reconnecting

- Whenever the turn changes for **any** reason (bet, fold, side-show, leave), start a fresh 30 s timer. Do not restart it for actions that do not change the turn (see cards, join). Include `turnEndsAt` in the public view.
- A timer callback must check that round number and turn still match before folding anyone. Catch its errors.
- The Leave button removes the player immediately (folding them if needed).
- A disconnect gives 30 s to reconnect before removal. The turn timer keeps running. A refresh must not fold the player.
- Replace the `userSockets` single-socket map for Teen Patti messages with a `user:<id>` room, so several tabs work. Start removal only when the user has no socket left at that table.
- Remove `leftTable` seats after the round ends, reindex seats, delete empty tables.
- The engine must return the round result (winner, amount, reason) from settlement. Do not recompute the amount from remaining seats in `emitFoldResult`.
- Remove the silent `VersionError` swallow in `leaveTable`.

### 1.8 Server restart

A restart loses timers and leaves tables stuck in `betting`. On startup, for each such table: refund every seat's `currentStake` in a transaction, set `pot = 0`, status `waiting`, clear round state, and start the 30 s reconnect window for every seat.

### 1.9 Input and access safety

- Validate every `teenpatti:*` payload with zod, including a valid ObjectId. A missing or malformed payload must return `teenpatti:error`, never throw. (Today an event with no payload crashes the server.)
- Wrap every handler, including the disconnect handler and timers, in error handling. Send safe error messages.
- Every action other than join requires the user to be seated at that table.
- `GET /api/tables/:id` with a bad id returns 404 (today it crashes the server). Handle errors in all three table controllers.
- In `tableRoutes.js` use `requireAuth` from `middleware/auth.js`, which rejects banned users.

### 1.10 Round records and fairness

- On settlement, create one `GameSession` per participant: `gameType: "teenpatti"`, `stake` = their total put in, `payout`, status `cashed_out` for the winner and `busted` for others, plus `serverSeed`, `serverSeedHash`, `clientSeed`, `nonce`, and `gameData` (table id, round, hands, and the game played). Refunded rounds create none.
- Reveal `serverSeed` after **every** finished round, including fold wins, never before.

### 1.11 UI

- Show usernames (add `username` to the public view) instead of "Seat 1".
- Show turn countdown, "Waiting for next round" and "Sitting out" states.
- Show button only with 2 active players; side-show only when allowed.
- Clear old errors on the next successful update.
- Lobby lists running tables too, marked "In progress".
- Layout must work on a narrow phone screen. Keep the current visual style.

---

## Phase 2: winner picks the next game

### 2.1 Flow

1. A new table's first round is Classic.
2. When a round ends, the winner gets the list of games and **15 seconds** to pick. Others see "<name> is choosing the next game".
3. The pick is broadcast to everyone. The host can press Start only after a pick or the timeout, so players see the game before the boot is taken.
4. No pick, winner leaves, or server restart: Classic.
5. A pick applies to **one round only**.

Table fields: `variant`, `nextVariant`, `variantChoice` (`userId`, `expiresAt`, `roundNumber`), `jokerCard`. All visible state goes in the public view so a refresh restores it.

Events:
- client → server: `teenpatti:choose-variant { tableId, variantId }`
- server → room: `teenpatti:variant-offer { chooserId, variants, expiresAt }`, `teenpatti:variant-chosen { variantId, byDefault }`

Accept a choice only from the chooser, while pending, with a known id.

### 2.2 The 10 games

Classic ranking, high to low: Trail, Pure Sequence, Sequence, Color, Pair, High Card. Keep the current sequence order (A-K-Q highest, A-2-3 lowest).

| id | Name | Cards | Rule |
|---|---|---|---|
| `classic` | Classic | 3 | Classic ranking |
| `ak47` | AK47 | 3 | Every A, K, 4, 7 is wild |
| `love1942` | 1942 A Love Story | 3 | Every A, 9, 4, 2 is wild |
| `muflis` | Muflis | 3 | Classic ranking reversed: lowest hand wins. Ace stays high; A-2-3 is still a sequence |
| `joker` | Joker | 3 | After dealing, turn up the next card of the deck; every card of that rank is wild |
| `lowest_joker` | Lowest Joker | 3 | All cards of the lowest rank in your own hand are wild (Ace is high) |
| `highest_joker` | Highest Joker | 3 | All cards of the highest rank in your own hand are wild |
| `nine99` | 999 | 3 | A = 1, 2–9 face value, 10/J/Q/K = 0. Arrange your digits into the largest number; closest to 999 wins. Suits ignored |
| `best_of_4` | Best of Four | 4 | Server picks your best 3 under Classic ranking |
| `best_of_5` | Best of Five | 5 | Server picks your best 3 under Classic ranking |

Shared rules:
- A wild card may stand for any card of any suit, including one already held. Evaluate the best possible result. Three wilds = Trail of Aces (so in Lowest or Highest Joker, any natural trail counts as a Trail of Aces).
- On an exact tie, the player who asked for Show or side-show loses, in every game.
- Games never combine.
- No new in-round actions: no discards or draws.

### 2.3 Code design

- New file `backend/utils/teenPattiVariants.js`: one config per game (`id`, `name`, `description`, `cardsPerPlayer`, `evaluate(hand, context)`, `compare(a, b)` where a positive result means `a` wins).
- Show and side-show must compare only through the active game's config. No `if (variant === ...)` scattered in the engine.
- `dealHands` gets `cardsPerPlayer` (default 3) and still returns the remaining deck for the joker card. Existing tests must pass unchanged.
- The backend is the only source of the game list; the frontend renders what it receives.

### 2.4 UI

- Picker for the winner: 10 cards with name and one-line rule, plus countdown. Usable on a phone.
- Always show the current game name and rule; show the joker card in Joker.
- Fit 4 and 5 cards on narrow screens.
- At showdown show all cards, highlight the three used, mark wild cards and show the hand name (or the 999 number).

---

## Tests (required)

Replace `tests/teenPattiEngine.test.js`, which tests a copy of `advanceTurn`, with tests of the real engine. Use `mongodb-memory-server` (`MongoMemoryReplSet`) as a dev dependency, and fake timers where useful.

Phase 1 must prove:
1. Five simultaneous Show calls pay the pot once.
2. Two simultaneous Start calls charge one boot per player.
3. A broke player does not cause anyone to lose coins.
4. A mid-round joiner cannot act or win.
5. A side-show response without a pending request, from the wrong user, or repeated, is rejected.
6. No hand reaches a player who has not pressed See.
7. Show is rejected with 3 active players.
8. Missing and malformed payloads and ids do not crash the server.
9. Reconnect within 30 s keeps the player in the round.
10. Startup recovery refunds a running round.
11. Coins are conserved: balances plus pot stay constant in every scenario.

Phase 2 must prove: each game's ranking including ties and wild-card edge cases; 6 players in Best of Five get 30 different cards; only the winner can choose; timeout gives Classic; the choice lasts one round.

## Done means

`npm test` passes in `backend`, `npm run build` passes in `frontend`, and you have played one full round of each game with two browser sessions. Report what you changed, what you tested, and anything you could not verify.

## Out of scope (report, do not fix here)

Other games and account code have known problems, including negative stakes in Crash, repeatable Mines cashout and the password hash in login responses. Leave them for a separate task.
