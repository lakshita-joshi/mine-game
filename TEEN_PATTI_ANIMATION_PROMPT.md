# Antigravity prompt: Teen Patti security fix + casino-grade shuffle and animations

Paste everything below the line into Antigravity in **Planning mode**.
The repo already contains `TEEN_PATTI_SPEC.md` at the root. Keep following it.

---

## ROLE
You are a senior game-UI engineer. Work in the existing repo (React 18 + Vite + Tailwind + framer-motion on the frontend; Express + Socket.IO + Mongoose on the backend). Scope is **Teen Patti only**. Do not touch Mines, Crash, Dragon Tiger, auth or wallet pages.

## HARD RULES (breaking any of these counts as failure)
1. **Work in phases. After each phase, STOP, show me the plan/diff summary and test results, and wait for my reply "go". Do not start the next phase on your own.** (Last time Phase 2 was started without approval. Do not repeat that.)
2. Do not change game rules, payouts, timers, socket event names or payload shapes. Animations are presentation only.
3. Animations must never reveal hidden information. Never put another player's cards in the DOM, in props, in state or in a socket payload before showdown. Card backs only.
4. Gameplay must never wait on an animation. Action buttons must be usable the moment the server says it is the player's turn. Server timers keep running, so no animation may block input for more than 600 ms.
5. Respect `prefers-reduced-motion`: replace movement with simple fades or instant state changes.
6. No new heavy dependencies. Use framer-motion (already installed) and CSS. Sound is optional and must use the WebAudio API or tiny bundled files under 30 KB each, with a mute toggle that persists in `localStorage` (wrapped in try/catch).
7. Keep the existing dark and gold design language (Tailwind tokens `void`, `gold`, `rim`, `chalk`, `fog`, `win`, `loss`, `info`).
8. Target 60 fps on a mid-range phone. Animate only `transform` and `opacity`. No layout-thrashing animations. No per-frame React state updates (use framer-motion values or CSS).
9. After the final phase, run the full backend test suite (75 tests currently pass), `vite build`, and report. Rebuild `frontend/dist` only if it is committed, and say so.

---

## PHASE 0: Security fix and small cleanup (do this first, then STOP)

### 0.1 Hidden cards leak (confirmed bug)
`GET /api/tables/:id` in `backend/controllers/tableController.js` returns `seats` including every player's `hand`. Any logged-in user can read all cards during a live round.

Fix: replace the `.select(...)` so `seats` becomes an explicit include list:

```js
.select("tableName minStake maxSeats status pot currentTurnSeatIndex roundNumber turnEndsAt sideShow variant nextVariant variantChoice jokerCard seats.user seats.username seats.seatIndex seats.isPlaying seats.hasSeenHand seats.leftTable seats.sittingOut seats.waitingNextRound seats.currentStake")
```

Do NOT use `-seats.hand`. Mixing include and exclude in one projection throws and the table fails to load.

Also check `GET /api/tables` (the list endpoint) and anything else in `backend/routes` or `controllers` that returns a Table document. None may return `hand`, `serverSeed`, `deckOrder`, `remainingDeckOrder` or `clientSeed`-derived secrets while a round is live.

Add a regression test (`backend/tests/`): create a table, join 3 users, start a round, call `GET /api/tables/:id` as a seated player and as a non-seated logged-in user. Assert the JSON string contains no `"hand"`, no `"serverSeed"` and no `"remainingDeckOrder"`. The test must fail on the old code and pass on the new.

### 0.2 Stale hand after the round ends
In `TeenPattiTablePage.jsx`, "Your hand" keeps showing the previous round's cards under "Cards appear when the round starts". Clear `myHand` and `hasSeenHand` locally when a new round has not started yet, and when `roundNumber` changes. Do not clear it before the showdown or result panel has rendered.

**STOP after Phase 0. Show me the diff and the test output.**

---

## PHASE 1: Real shuffle and deal sequence (then STOP)

The server already shuffles with a provably fair seed. The UI should make that feel real.

### 1.1 `Deck` component (`frontend/src/components/teenpatti/Deck.jsx`)
- A stack of 8 to 10 card-back layers in the centre of the table with a slight offset and a soft shadow.
- **Riffle shuffle animation**: split the stack in two halves, spread, interleave the cards in a bridge motion, then square up. About 1.2 s total, using spring easing. Use 3D transforms with perspective for depth.
- Idle state: a subtle gold glow pulse on the top card.

### 1.2 Round start choreography (trigger on the existing round-start event/state change, not on any new server event)
1. Table dims slightly, the deck appears and shuffles (about 1.2 s).
2. **Boot collection**: a small chip from each player's seat flies to the pot (this is the entry stake already taken by the server). Pot number counts up with a tick animation.
3. **Deal**: cards fly one at a time from the deck to each seat in clockwise order, `cardsPerPlayer` rounds (3, 4 or 5 depending on variant). 90 ms stagger, 350 ms flight, slight rotation and a soft landing bounce. The viewer's own cards land face-down in the hand area. Other players' cards land as small card backs next to their seat.
4. Total sequence must be under 2.5 s for 6 players with 3 cards. Skip it if the tab is hidden (`document.hidden`) and when reduced motion is on.
5. For the **Joker** variant: after dealing, the turned-up joker card flips face-up beside the deck with a flip and a gold shine, and stays visible as the wild card marker.

The sequence is only a visual layer. The game state (turn, buttons, timers) is already live underneath. Show buttons enabled as soon as the server says so, even if the dealing animation is still finishing (just keep the buttons clickable and above the animation layer).

### 1.3 Rejoin / refresh
If a player reconnects mid-round, do not replay the shuffle. Render the settled state directly.

**STOP after Phase 1. Show me a short screen recording or GIF of the shuffle and deal (use the browser tool to capture), plus the diff summary.**

---

## PHASE 2: Table layout and card interactions (then STOP)

### 2.1 Oval table
Replace the plain "Players" side list with an oval felt table (`TeenPattiTable.jsx`) where players sit around the edge, the viewer is always at the bottom, and the pot and deck are in the middle. Keep the compact list as the layout below 640 px width if the oval does not fit (do not make the oval unreadable on phones). Each seat shows avatar, name, Blind/Seen badge, stake, and status (Folded, Waiting, Sitting out).
- **Turn indicator**: an animated circular countdown ring around the active player's avatar (SVG stroke-dashoffset driven by `turnEndsAt`), changing from gold to red in the last 5 seconds with a gentle pulse. Remove the plain number-only timer.
- Folded players' cards slide away and the seat fades to 50%.

### 2.2 Card reveal
- **See cards**: a card-peel or flip animation, one card at a time with a 120 ms stagger, with a brief gold shimmer sweep across each face. Use a CSS 3D flip (`rotateY`) with `backface-visibility: hidden`.
- Wild cards (AK47, 1942, Joker, etc.): a pulsing blue glow and the existing "Wild" tag.
- Hover or tap-and-hold a card: it lifts slightly (`translateY(-8px)`, scale 1.04).

### 2.3 Betting feedback
- **Chaal / Show / Side show**: chips fly from the player's seat to the pot, with a short arc, a stack that grows in the pot, and the pot number counting up.
- **Fold**: the player's cards flip down and slide toward the deck, seat dims.
- **Side show request**: a short banner slides in with a pulsing border on both involved seats. Accepted: the loser's cards flick away.
- Button press feedback: scale 0.97 plus a ripple. Disabled buttons stay visibly disabled.

**STOP after Phase 2. Show me desktop and 390 px mobile screenshots.**

---

## PHASE 3: Showdown, winner, variant picker, polish (then STOP)

### 3.1 Showdown
- Cards of the remaining players flip face-up one player at a time (about 400 ms per player), the hand name appears as a badge with a pop animation.
- The winning hand's cards glow gold and lift, losing hands dim. For variants with `usedIndices` (Best of Four / Best of Five), highlight the three used cards and dim the rest, as the UI does now.
- Wild cards stay marked in blue.

### 3.2 Winning
- Pot chips fly from the centre to the winner's seat in a stream (not one blob), the winner's avatar gets a gold halo, and the balance in the nav bar counts up to the new value.
- Light confetti or gold sparkle burst around the winner's seat for about 1.5 s. Use a canvas-free approach (a few framer-motion particles or CSS). Cap the particle count at 40. Bigger confetti only for the viewer's own win, softer for others'.
- Fold-win (everyone else folded): no card reveal, just the chip stream and a "You won" banner.

### 3.3 Variant picker (the winner chooses the next game)
- Grid of 10 variant cards appears with a staggered entrance (40 ms per card). Each card shows an icon, name, cards-per-player badge and the one-line rule.
- Hover or focus: lift and gold border. Selecting: the chosen card scales up, the others fade, and then the chosen game's name flies to the "Current game" banner at the top.
- Countdown: a thin progress bar draining across the top of the panel (15 s) instead of just a number. Red in the last 3 s.
- Non-choosers see "X is choosing…" with an animated shuffling-cards icon.
- The "Next game" banner transitions between variants with a smooth text swap.

### 3.4 Sound (optional, off-able)
Short synthesized sounds via WebAudio: shuffle riffle, card deal tick, chip clink, flip whoosh, win chime, a soft tick in the last 5 s of the turn. A speaker icon in the table header toggles mute, default **on at low volume** but never autoplay before the first user gesture. Persist the choice.

### 3.5 Accessibility and performance
- All animations are skipped or simplified for `prefers-reduced-motion`.
- Add `aria-live="polite"` to the turn and result announcements so screen readers get "Your turn", "X folded", "X won".
- Check with Chrome DevTools performance: no long tasks above 50 ms during the deal sequence. Report the numbers.
- Make sure no memory or timer leaks on unmount: clear timeouts, and cancel animations when leaving the table or when the round changes mid-animation.

**STOP after Phase 3.**

---

## Final checklist (report each line as pass or fail with evidence)
- [ ] `GET /api/tables/:id` leaks no hands or seeds (new regression test)
- [ ] All existing backend tests still pass (expect 75 plus the new ones)
- [ ] `vite build` succeeds, with no new console errors in a 3-player live run
- [ ] Shuffle, deal, see-cards, bet, fold, side show, show, winner, variant picker all animate
- [ ] Play a full round on 390 px mobile width: nothing overlaps, buttons stay reachable
- [ ] Reduced-motion mode works
- [ ] Reconnect mid-round does not replay the shuffle
- [ ] No other game's files changed (list the files touched)
