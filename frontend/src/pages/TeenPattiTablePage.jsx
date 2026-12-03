import React, { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Eye, Flag, Trophy, LogOut, Clock, Sparkles } from "lucide-react";
import NavBar from "../components/layout/NavBar.jsx";
import BottomNav from "../components/layout/BottomNav.jsx";
import PlayingCard from "../components/teenpatti/PlayingCard.jsx";
import { useTeenPattiSocket } from "../hooks/useTeenPattiSocket.js";
import { useAuth } from "../context/AuthContext.jsx";

export default function TeenPattiTablePage() {
  const { tableId } = useParams();
  const { user, setCoins } = useAuth();
  const navigate = useNavigate();
  const [now, setNow] = useState(() => Date.now());

  const {
    connected,
    table,
    myHand,
    showdownResult,
    roundResult,
    error,
    sideShowIncoming,
    sideShowOutcome,
    sideShowHands,
    variantOffer,
    variantNotice,
    startRound,
    bet,
    requestShowdown,
    seeHand,
    requestSideShow,
    respondToSideShow,
    chooseVariant,
    leaveTable,
  } = useTeenPattiSocket(tableId, setCoins);

  const activeVariantChoice = table?.variantChoice ?? variantOffer ?? null;

  useEffect(() => {
    if (
      !table?.turnEndsAt &&
      !table?.sideShow?.expiresAt &&
      !activeVariantChoice?.expiresAt
    ) {
      return undefined;
    }
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [table?.turnEndsAt, table?.sideShow?.expiresAt, activeVariantChoice?.expiresAt]);

  const seats = table?.seats ?? [];
  const activeSeatedCount = seats.filter((s) => !s.leftTable).length;
  const mySeatIndex = seats.findIndex((s) => String(s.user) === String(user?._id));
  const mySeat = mySeatIndex !== -1 ? seats[mySeatIndex] : null;
  const betting = table?.status === "betting";
  const hasSeenHand = Boolean(mySeat?.hasSeenHand);
  const isMyTurn =
    mySeatIndex !== -1 &&
    betting &&
    Boolean(mySeat?.isPlaying) &&
    table?.currentTurnSeatIndex === mySeatIndex;

  const activeCount = seats.filter((s) => s.isPlaying).length;
  const isHost = seats.length > 0 && String(seats[0]?.user) === String(user?._id);

  const pendingSideShow = table?.sideShow ?? null;
  const isSideShowTarget =
    (pendingSideShow && String(pendingSideShow.target) === String(user?._id)) ||
    Boolean(sideShowIncoming);

  const variantsList = variantOffer?.variants ?? table?.variants ?? [];
  const currentVariantId = table?.variant || "classic";
  const nextVariantId = table?.nextVariant || "classic";
  const currentVariant = variantsList.find((v) => v.id === currentVariantId) ?? null;
  const nextVariant = variantsList.find((v) => v.id === nextVariantId) ?? null;

  const isVariantChooser =
    activeVariantChoice &&
    String(activeVariantChoice.userId ?? activeVariantChoice.chooserId) === String(user?._id);

  const canStart =
    isHost &&
    (table?.status === "waiting" || table?.status === "finished") &&
    activeSeatedCount >= 2 &&
    !activeVariantChoice;

  const chaalAmount = (table?.minStake ?? 0) * (hasSeenHand ? 2 : 1);
  const sideShowCost = (table?.minStake ?? 0) * 2;
  const myCoins = user?.coins ?? 0;
  const canAffordChaal = myCoins >= chaalAmount;
  const canAffordSideShow = myCoins >= sideShowCost;

  const canSeeCards = betting && Boolean(mySeat?.isPlaying) && !hasSeenHand;
  const canShow = isMyTurn && betting && !pendingSideShow && activeCount === 2;

  const prevActiveSeat = (() => {
    if (mySeatIndex === -1 || seats.length < 2) return null;
    let i = (mySeatIndex - 1 + seats.length) % seats.length;
    for (let n = 0; n < seats.length; n++) {
      if (i !== mySeatIndex && seats[i].isPlaying) return seats[i];
      i = (i - 1 + seats.length) % seats.length;
    }
    return null;
  })();

  const canSideShow =
    isMyTurn &&
    betting &&
    !pendingSideShow &&
    activeCount >= 3 &&
    hasSeenHand &&
    Boolean(prevActiveSeat?.hasSeenHand);

  const turnSecondsLeft = table?.turnEndsAt
    ? Math.max(0, Math.ceil((new Date(table.turnEndsAt).getTime() - now) / 1000))
    : null;
  const sideShowSecondsLeft = pendingSideShow?.expiresAt
    ? Math.max(0, Math.ceil((new Date(pendingSideShow.expiresAt).getTime() - now) / 1000))
    : null;
  const variantSecondsLeft = activeVariantChoice?.expiresAt
    ? Math.max(0, Math.ceil((new Date(activeVariantChoice.expiresAt).getTime() - now) / 1000))
    : null;

  const findUsername = (userId, fallback) => {
    if (!userId) return fallback || "Player";
    if (String(userId) === String(user?._id)) return "You";
    const seat = seats.find((s) => String(s.user) === String(userId));
    return seat?.username || fallback || "Player";
  };

  const showdownWinnerId = showdownResult?.winnerId ?? showdownResult?.winner;
  const iWonFoldRound = String(roundResult?.winnerId) === String(user?._id);
  const iWonShowdown = String(showdownWinnerId) === String(user?._id);

  function handleLeave() {
    leaveTable();
    navigate("/games/teenpatti");
  }

  const sideShowRequesterName = findUsername(
    pendingSideShow?.requester ?? sideShowIncoming?.requesterId,
    sideShowIncoming?.requesterUsername
  );
  const sideShowTargetName = findUsername(pendingSideShow?.target);
  const chooserName = findUsername(
    activeVariantChoice?.userId ?? activeVariantChoice?.chooserId,
    activeVariantChoice?.username
  );

  const handCardsCount =
    hasSeenHand && myHand?.length
      ? myHand.length
      : currentVariant?.cardsPerPlayer ?? 3;
  const handCardSize = handCardsCount >= 4 ? "hand5" : "lg";

  const displayVariant =
    table?.status === "finished" && !activeVariantChoice && nextVariant
      ? nextVariant
      : currentVariant;

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-void pb-20 sm:pb-0">
      <NavBar />

      <main className="mx-auto max-w-6xl px-3 py-3 sm:px-6">
        {/* Header: title, pot, leave */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-display text-base font-bold text-chalk">
              🃏 {table?.tableName || "Table"}{" "}
              <span className="font-mono text-gold">#{tableId?.slice(-6)}</span>
            </h1>
            <p className="font-mono text-[11px] text-fog">
              {connected ? `${activeSeatedCount} players seated` : "Connecting…"}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="rounded-xl border border-gold/20 bg-gold/5 px-3 py-1 text-right">
              <span className="block font-mono text-[10px] uppercase leading-none tracking-wider text-fog">
                Pot
              </span>
              <span className="font-mono text-base font-bold leading-tight text-gold sm:text-lg">
                {(table?.pot ?? 0).toLocaleString()}
              </span>
            </div>
            <button
              onClick={handleLeave}
              className="flex items-center gap-1.5 rounded-xl border border-rim bg-elevated px-2.5 py-2 font-mono text-xs text-silver transition-colors hover:border-loss/30 hover:text-loss"
            >
              <LogOut size={13} />
              Leave
            </button>
          </div>
        </div>

        {/* Active / Next Game Banner + Joker card */}
        {displayVariant && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gold/20 bg-elevated px-3.5 py-2.5">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-gold">
                  {table?.status === "finished" && !activeVariantChoice
                    ? "Next Game"
                    : "Current Game"}
                </span>
                <span className="font-display text-sm font-bold text-chalk">
                  {displayVariant.name}
                </span>
                {variantNotice && table?.status === "finished" && (
                  <span className="font-mono text-[10px] text-fog">
                    ({variantNotice.byDefault ? "default" : "picked by winner"})
                  </span>
                )}
              </div>
              <p className="mt-0.5 font-mono text-xs text-fog">{displayVariant.description}</p>
            </div>
            {table?.jokerCard && (
              <div className="flex shrink-0 items-center gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-info">
                  Joker
                </span>
                <PlayingCard card={table.jokerCard} hidden={false} size="sm" isWild />
              </div>
            )}
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="mb-3 rounded-xl border border-loss/30 bg-loss/5 px-3 py-2">
            <p className="font-mono text-xs text-loss">{error}</p>
          </div>
        )}

        <div className="grid gap-3 lg:grid-cols-[1fr_280px]">
          {/* CENTER: picker, actions, results, side-show, hand */}
          <section className="flex min-w-0 flex-col gap-3">
            {/* Winner Game Picker (Phase 2) */}
            {activeVariantChoice && (
              <div className="rounded-2xl border border-gold/30 bg-elevated p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles size={15} className="text-gold" />
                    <p className="font-display text-sm font-semibold text-chalk">
                      {isVariantChooser
                        ? "You won! Pick the next game"
                        : `${chooserName} is choosing the next game…`}
                    </p>
                  </div>
                  {variantSecondsLeft !== null && (
                    <span className="flex items-center gap-1 font-mono text-xs font-bold text-gold">
                      <Clock size={12} /> {variantSecondsLeft}s
                    </span>
                  )}
                </div>

                {isVariantChooser && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {variantsList.map((v) => (
                      <button
                        key={v.id}
                        onClick={() => chooseVariant(v.id)}
                        className="flex flex-col items-start rounded-xl border border-rim bg-raised p-2.5 text-left transition-all hover:border-gold/50 hover:bg-gold/5 active:scale-[0.98]"
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="font-display text-sm font-semibold text-gold">
                            {v.name}
                          </span>
                          <span className="font-mono text-[10px] text-fog">
                            {v.cardsPerPlayer} cards
                          </span>
                        </div>
                        <span className="mt-0.5 font-mono text-[11px] text-silver">
                          {v.description}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Actions */}
            <div className="rounded-2xl border border-rim bg-elevated p-3">
              {canStart && (
                <button
                  onClick={startRound}
                  className="w-full rounded-xl bg-gradient-to-r from-gold to-gold-deep py-2.5 font-display text-sm font-semibold uppercase tracking-wide text-void shadow-[0_0_16px_rgba(245,200,66,0.25)] transition-all hover:shadow-[0_0_26px_rgba(245,200,66,0.42)] active:scale-[0.97]"
                >
                  Start Round ({nextVariant?.name || "Classic"})
                </button>
              )}

              {betting && mySeat?.waitingNextRound && (
                <p className="font-mono text-sm text-fog">
                  Waiting for next round — you will be dealt in when this round finishes.
                </p>
              )}

              {betting && mySeat?.sittingOut && (
                <p className="font-mono text-sm text-fog">
                  Sitting out — you need at least {table?.minStake} coins to play.
                </p>
              )}

              {betting && pendingSideShow && !isSideShowTarget && (
                <div className="flex items-center justify-between gap-2 font-mono text-xs text-info">
                  <span>Side show pending: waiting for {sideShowTargetName}…</span>
                  {sideShowSecondsLeft !== null && (
                    <span className="flex items-center gap-1 font-bold">
                      <Clock size={12} /> {sideShowSecondsLeft}s
                    </span>
                  )}
                </div>
              )}

              {isMyTurn && betting && !pendingSideShow && (
                <>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold uppercase tracking-wider text-gold">
                      Your turn ({hasSeenHand ? "Seen" : "Blind"})
                    </span>
                    {turnSecondsLeft !== null && (
                      <span
                        className={`flex items-center gap-1 font-mono text-xs font-bold ${
                          turnSecondsLeft <= 5 ? "text-loss" : "text-gold"
                        }`}
                      >
                        <Clock size={12} /> {turnSecondsLeft}s
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => bet("bet")}
                      disabled={!canAffordChaal}
                      className="rounded-xl border border-rim bg-raised px-4 py-2 font-display text-sm font-semibold text-chalk transition-all hover:border-rim-bright active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Chaal
                      <span className="ml-1 font-mono text-xs text-fog">({chaalAmount})</span>
                    </button>
                    <button
                      onClick={() => bet("fold")}
                      className="rounded-xl border border-loss/30 bg-loss/10 px-4 py-2 font-display text-sm font-semibold text-loss transition-all hover:bg-loss/15 active:scale-[0.97]"
                    >
                      <Flag size={13} className="mr-1 inline" />
                      Fold
                    </button>
                    {canShow && (
                      <button
                        onClick={requestShowdown}
                        disabled={!canAffordChaal}
                        className="rounded-xl border border-gold/30 bg-gold/10 px-4 py-2 font-display text-sm font-semibold text-gold transition-all hover:bg-gold/15 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Trophy size={13} className="mr-1 inline" />
                        Show
                        <span className="ml-1 font-mono text-xs text-gold/80">({chaalAmount})</span>
                      </button>
                    )}
                    {canSideShow && (
                      <button
                        onClick={requestSideShow}
                        disabled={!canAffordSideShow}
                        className="rounded-xl border border-info/30 bg-info/10 px-4 py-2 font-display text-sm font-semibold text-info transition-all hover:bg-info/15 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Sideshow
                        <span className="ml-1 font-mono text-xs text-info/80">({sideShowCost})</span>
                      </button>
                    )}
                  </div>
                  {!canAffordChaal && (
                    <p className="mt-2 font-mono text-[11px] text-loss">
                      Insufficient balance ({chaalAmount} coins needed) — you can only Fold.
                    </p>
                  )}
                  {canSideShow && !canAffordSideShow && canAffordChaal && (
                    <p className="mt-2 font-mono text-[11px] text-fog">
                      Insufficient balance ({sideShowCost} coins needed) for Sideshow.
                    </p>
                  )}
                  {activeCount >= 3 && hasSeenHand && prevActiveSeat && !prevActiveSeat.hasSeenHand && (
                    <p className="mt-2 font-mono text-[11px] text-fog">
                      Sideshow needs {prevActiveSeat.username || "the previous player"} to have seen their cards.
                    </p>
                  )}
                </>
              )}

              {!isMyTurn &&
                betting &&
                !mySeat?.waitingNextRound &&
                !mySeat?.sittingOut &&
                !pendingSideShow && (
                  <div className="flex items-center justify-between gap-2 font-mono text-sm text-fog">
                    <span>
                      Waiting for{" "}
                      {findUsername(seats[table?.currentTurnSeatIndex]?.user, "another player")}'s
                      turn…
                    </span>
                    {turnSecondsLeft !== null && (
                      <span className="flex items-center gap-1 text-xs text-silver">
                        <Clock size={12} /> {turnSecondsLeft}s
                      </span>
                    )}
                  </div>
                )}

              {(table?.status === "waiting" || table?.status === "finished") && !canStart && (
                <p className="font-mono text-sm text-fog">
                  {activeVariantChoice
                    ? isVariantChooser
                      ? "Pick the next game above before starting."
                      : `Waiting for ${chooserName} to pick the next game…`
                    : activeSeatedCount < 2
                    ? "Waiting for more players to join…"
                    : table?.status === "finished"
                    ? "Round over. Waiting for the host to start the next round…"
                    : "Waiting for host to start…"}
                </p>
              )}

              {!table && <p className="font-mono text-sm text-fog">Loading table…</p>}
            </div>

            {/* Fold-win result */}
            {roundResult && !showdownResult && (
              <div className="flex items-center justify-center gap-3 rounded-2xl border border-gold/30 bg-gold/5 px-4 py-3">
                <Trophy size={20} className="shrink-0 text-gold" />
                <div className="text-left">
                  <p className="font-display text-base font-bold text-gold">
                    {iWonFoldRound
                      ? "You won!"
                      : `${findUsername(roundResult.winnerId, roundResult.winnerUsername)} won!`}
                  </p>
                  <p className="font-mono text-[11px] text-fog">
                    {iWonFoldRound
                      ? `Everyone else folded. You win ${roundResult.amount} coins.`
                      : `Everyone else folded (${roundResult.amount} coins).`}
                  </p>
                </div>
              </div>
            )}

            {/* Showdown result */}
            {showdownResult && (
              <div className="rounded-2xl border border-gold/30 bg-gold/5 p-3 text-center">
                <div className="flex items-center justify-center gap-2">
                  <Trophy size={18} className="text-gold" />
                  <p className="font-display text-base font-bold text-gold">
                    {iWonShowdown
                      ? "You won!"
                      : `${findUsername(showdownWinnerId, showdownResult.winnerUsername)} won!`}
                  </p>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
                  {showdownResult.hands?.map((h, i) => {
                    const cards = h.cards ?? h.hand;
                    if (!cards) return null;
                    const usedSet = Array.isArray(h.usedIndices) ? new Set(h.usedIndices) : null;
                    const wildSet = Array.isArray(h.wildIndices) ? new Set(h.wildIndices) : null;
                    const showUsedHighlight = usedSet && cards.length > 3;

                    return (
                      <div key={i} className="flex flex-col items-center gap-1.5">
                        <span className="font-mono text-[11px] text-silver">
                          {findUsername(h.userId, h.username)}
                        </span>
                        <div className="flex flex-wrap items-center justify-center gap-1">
                          {cards.map((c, j) => (
                            <PlayingCard
                              key={j}
                              card={c}
                              hidden={false}
                              size={cards.length >= 4 ? "sm" : "md"}
                              isWild={Boolean(wildSet?.has(j))}
                              highlighted={Boolean(showUsedHighlight && usedSet.has(j))}
                              dimmed={Boolean(showUsedHighlight && !usedSet.has(j))}
                            />
                          ))}
                        </div>
                        {h.handName && (
                          <span className="rounded bg-raised px-2 py-0.5 font-mono text-[11px] font-semibold text-gold">
                            {h.handName}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Side-show outcome */}
            {sideShowOutcome && (
              <div className="rounded-2xl border border-info/30 bg-info/5 px-4 py-2.5">
                <p className="font-mono text-xs text-chalk">
                  {sideShowOutcome.expired
                    ? "Side show expired — nobody folded."
                    : !sideShowOutcome.accepted
                    ? "Side show declined — nobody folded."
                    : String(sideShowOutcome.loserId) === String(user?._id)
                    ? "Side show accepted: you had the lower hand and folded."
                    : `Side show accepted: ${findUsername(
                        sideShowOutcome.loserId,
                        sideShowOutcome.loserUsername
                      )} folded.`}
                </p>
                {sideShowHands && (
                  <div className="mt-2 flex flex-wrap items-center gap-4 border-t border-info/20 pt-2">
                    <div className="flex flex-col items-center gap-1">
                      <span className="font-mono text-[10px] text-fog">
                        {findUsername(sideShowHands.requesterId, sideShowHands.requesterUsername)}
                      </span>
                      <div className="flex gap-1">
                        {sideShowHands.requesterHand?.map((c, idx) => (
                          <PlayingCard
                            key={idx}
                            card={c}
                            hidden={false}
                            size={sideShowHands.requesterHand.length >= 4 ? "sm" : "md"}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="flex flex-col items-center gap-1">
                      <span className="font-mono text-[10px] text-fog">
                        {findUsername(sideShowHands.targetId, sideShowHands.targetUsername)}
                      </span>
                      <div className="flex gap-1">
                        {sideShowHands.targetHand?.map((c, idx) => (
                          <PlayingCard
                            key={idx}
                            card={c}
                            hidden={false}
                            size={sideShowHands.targetHand.length >= 4 ? "sm" : "md"}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Side-show incoming (target) */}
            {isSideShowTarget && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-info/30 bg-info/5 px-4 py-3">
                <div>
                  <p className="font-display text-sm font-semibold text-chalk">
                    Side show requested by {sideShowRequesterName}!
                  </p>
                  <p className="font-mono text-[11px] text-fog">
                    Compare hands privately — lower hand folds.
                    {sideShowSecondsLeft !== null ? ` (${sideShowSecondsLeft}s)` : ""}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => respondToSideShow(true)}
                    className="rounded-xl bg-win px-4 py-2 font-display text-sm font-semibold text-void"
                  >
                    Accept
                  </button>
                  <button
                    onClick={() => respondToSideShow(false)}
                    className="rounded-xl border border-rim bg-elevated px-4 py-2 font-display text-sm font-semibold text-chalk"
                  >
                    Decline
                  </button>
                </div>
              </div>
            )}

            {/* Hand */}
            <div className="relative overflow-hidden rounded-2xl border border-rim bg-elevated px-2.5 py-3 sm:px-3">
              <div className="absolute inset-0 bg-gradient-to-br from-[#0A1A10]/60 via-[#0D1117] to-[#0A100A]/60" />
              <div className="relative flex flex-col items-center">
                <div className="mb-2 flex w-full items-center justify-between gap-2">
                  <p className="font-mono text-[11px] uppercase tracking-widest text-fog">
                    Your hand
                  </p>
                  {canSeeCards ? (
                    <button
                      onClick={seeHand}
                      className="flex items-center gap-1.5 rounded-lg border border-rim bg-raised px-3 py-1.5 font-mono text-xs text-silver transition-colors hover:border-gold/30 hover:text-gold"
                    >
                      <Eye size={13} />
                      See cards
                    </button>
                  ) : !betting ? (
                    <span className="font-mono text-[11px] text-fog">
                      Cards appear when the round starts
                    </span>
                  ) : mySeat?.waitingNextRound ? (
                    <span className="font-mono text-[11px] text-fog">Waiting for next round</span>
                  ) : mySeat?.sittingOut ? (
                    <span className="font-mono text-[11px] text-fog">Sitting out</span>
                  ) : null}
                </div>

                <div className="flex flex-wrap justify-center gap-1.5 sm:gap-3">
                  {(hasSeenHand && myHand?.length
                    ? myHand
                    : Array.from({ length: handCardsCount }, () => null)
                  ).map((card, i) => (
                    <PlayingCard
                      key={i}
                      card={card}
                      hidden={!card || !hasSeenHand}
                      size={handCardSize}
                    />
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* SIDE: players */}
          <aside className="min-w-0">
            <div className="rounded-2xl border border-rim bg-elevated p-3">
              <h2 className="mb-2 font-mono text-[11px] uppercase tracking-wider text-fog">
                Players
              </h2>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
                {seats.map((seat) => {
                  const isMe = String(seat.user) === String(user?._id);
                  const isTurn =
                    table?.currentTurnSeatIndex === seat.seatIndex && betting && !pendingSideShow;
                  const displayName = isMe ? "You" : seat.username || "Player";
                  const statusText = seat.waitingNextRound
                    ? "Waiting for next round"
                    : seat.sittingOut
                    ? "Sitting out"
                    : seat.leftTable
                    ? "Left"
                    : !seat.isPlaying
                    ? betting
                      ? "Folded"
                      : "Ready"
                    : `${seat.currentStake} in · ${seat.hasSeenHand ? "Seen" : "Blind"}`;

                  return (
                    <div
                      key={seat.seatIndex}
                      className={[
                        "flex items-center gap-2 rounded-xl border px-2.5 py-2 transition-all",
                        isTurn ? "border-gold/40 bg-gold/5" : "border-rim",
                        !seat.isPlaying && betting ? "opacity-50" : "",
                      ].join(" ")}
                    >
                      <div
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-display text-xs font-bold ${
                          isMe ? "bg-gold text-void" : "bg-raised text-silver"
                        }`}
                      >
                        {(seat.username || displayName).charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className={`truncate font-mono text-xs ${isMe ? "text-gold" : "text-chalk"}`}>
                          {displayName}
                          {seat.seatIndex === 0 ? " (Host)" : ""}
                        </p>
                        <p className="truncate font-mono text-[10px] text-fog">{statusText}</p>
                      </div>
                      {isTurn && (
                        <span className="shrink-0 font-mono text-[10px] uppercase text-gold">
                          {turnSecondsLeft !== null ? `${turnSecondsLeft}s` : "turn"}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </aside>
        </div>
      </main>

      <BottomNav />
    </div>
  );
}