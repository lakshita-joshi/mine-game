import { useState, useEffect, useRef, useCallback } from "react";
import { io } from "socket.io-client";

const SOCKET_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

export function useTeenPattiSocket(tableId, setCoins) {
  const socketRef = useRef(null);
  const setCoinsRef = useRef(setCoins);
  const lastRoundNumberRef = useRef(null);
  const pendingDealRoundRef = useRef(null);
  const [connected, setConnected] = useState(false);
  const [table, setTable] = useState(null);
  const [myHand, setMyHand] = useState(null);
  const [showdownResult, setShowdownResult] = useState(null);
  const [roundResult, setRoundResult] = useState(null);
  const [error, setError] = useState("");
  const [sideShowIncoming, setSideShowIncoming] = useState(null);
  const [sideShowOutcome, setSideShowOutcome] = useState(null);
  const [sideShowHands, setSideShowHands] = useState(null);
  const [variantOffer, setVariantOffer] = useState(null);
  const [variantNotice, setVariantNotice] = useState(null);
  const [dealEvent, setDealEvent] = useState(null);

  useEffect(() => {
    setCoinsRef.current = setCoins;
  }, [setCoins]);

  useEffect(() => {
    lastRoundNumberRef.current = null;
    pendingDealRoundRef.current = null;
    setDealEvent(null);
    const socket = io(SOCKET_URL, { withCredentials: true });
    socketRef.current = socket;

    socket.on("connect", () => {
      setConnected(true);
      socket.emit("teenpatti:join", { tableId });
      socket.emit("teenpatti:request-hand", { tableId });
    });
    socket.on("disconnect", () => setConnected(false));
    socket.on("connect_error", (err) => setError(`Connection failed: ${err.message}`));

    socket.on("teenpatti:seats", (nextTable) => {
      setError("");
      if (
        nextTable?.roundNumber != null &&
        lastRoundNumberRef.current !== null &&
        nextTable.roundNumber !== lastRoundNumberRef.current
      ) {
        setMyHand(null);
      }
      if (nextTable?.roundNumber != null) {
        lastRoundNumberRef.current = nextTable.roundNumber;
      }
      setTable(nextTable);
    });
    socket.on("teenpatti:update", (nextTable) => {
      setError("");
      if (
        nextTable?.roundNumber != null &&
        lastRoundNumberRef.current !== null &&
        nextTable.roundNumber !== lastRoundNumberRef.current
      ) {
        setMyHand(null);
      }
      if (nextTable?.roundNumber != null) {
        lastRoundNumberRef.current = nextTable.roundNumber;
      }
      setTable(nextTable);
      if (
        pendingDealRoundRef.current != null &&
        nextTable?.roundNumber === pendingDealRoundRef.current &&
        nextTable?.status === "betting"
      ) {
        pendingDealRoundRef.current = null;
        setDealEvent({ roundNumber: nextTable.roundNumber, key: Date.now() });
      } else if (nextTable?.status !== "betting") {
        setDealEvent(null);
      }
      if (!nextTable?.sideShow) {
        setSideShowIncoming(null);
      }
      if (!nextTable?.variantChoice) {
        setVariantOffer(null);
      }
    });
    socket.on("teenpatti:round-started", (data) => {
      setError("");
      if (data?.roundNumber != null) {
        lastRoundNumberRef.current = data.roundNumber;
        pendingDealRoundRef.current = data.roundNumber;
      }
      setDealEvent(null);
      setTable((prev) => ({ ...prev, ...data }));
      setMyHand(null);
      setShowdownResult(null);
      setRoundResult(null);
      setSideShowIncoming(null);
      setSideShowOutcome(null);
      setSideShowHands(null);
      setVariantOffer(null);
      setVariantNotice(null);
    });
    socket.on("teenpatti:private-hand", ({ hand }) => {
      setError("");
      setMyHand(hand);
    });
    socket.on("teenpatti:showdown-result", (res) => {
      setError("");
      setDealEvent(null);
      setShowdownResult(res);
    });
    socket.on("teenpatti:round-result", (res) => {
      setError("");
      setDealEvent(null);
      setRoundResult(res);
    });
    socket.on("teenpatti:error", ({ error: msg }) => {
      setError(msg || "Action failed");
    });
    socket.on("teenpatti:sideshow-incoming", (payload) => {
      setSideShowIncoming(payload);
    });
    socket.on("teenpatti:sideshow-hands", (handsPayload) => {
      setSideShowHands(handsPayload);
    });
    socket.on("teenpatti:sideshow-result", (res) => {
      setError("");
      setSideShowIncoming(null);
      setSideShowOutcome(res);
    });
    socket.on("teenpatti:variant-offer", (offer) => {
      setVariantOffer(offer);
      setVariantNotice(null);
    });
    socket.on("teenpatti:variant-chosen", (chosen) => {
      setError("");
      setVariantOffer(null);
      setVariantNotice(chosen);
    });

    socket.on("teenpatti:balance", ({ balance }) => {
      if (typeof balance === "number") setCoinsRef.current?.(balance);
    });

    return () => {
      // Disconnect only (do not emit teenpatti:leave) so page refresh uses the 30s reconnect window
      socket.disconnect();
    };
  }, [tableId]);

  const startRound = useCallback(() => {
    setError("");
    socketRef.current?.emit("teenpatti:start", { tableId });
  }, [tableId]);

  const bet = useCallback(
    (action) => {
      setError("");
      socketRef.current?.emit("teenpatti:bet", { tableId, action });
    },
    [tableId]
  );

  const seeHand = useCallback(() => {
    setError("");
    socketRef.current?.emit("teenpatti:see-hand", { tableId });
  }, [tableId]);

  const requestShowdown = useCallback(() => {
    setError("");
    socketRef.current?.emit("teenpatti:showdown", { tableId });
  }, [tableId]);

  const requestSideShow = useCallback(() => {
    setError("");
    setSideShowOutcome(null);
    setSideShowHands(null);
    socketRef.current?.emit("teenpatti:sideshow-request", { tableId });
  }, [tableId]);

  const respondToSideShow = useCallback(
    (accepted) => {
      setError("");
      socketRef.current?.emit("teenpatti:sideshow-respond", { tableId, accepted });
      setSideShowIncoming(null);
    },
    [tableId]
  );

  const chooseVariant = useCallback(
    (variantId) => {
      setError("");
      socketRef.current?.emit("teenpatti:choose-variant", { tableId, variantId });
    },
    [tableId]
  );

  const leaveTable = useCallback(() => {
    socketRef.current?.emit("teenpatti:leave", { tableId });
  }, [tableId]);

  const clearMyHand = useCallback(() => {
    setMyHand(null);
  }, []);

  return {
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
    dealEvent,
    startRound,
    bet,
    seeHand,
    requestShowdown,
    requestSideShow,
    respondToSideShow,
    chooseVariant,
    leaveTable,
    clearMyHand,
  };
}