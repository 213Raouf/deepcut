"use client";
import { useCallback, useEffect, useState } from "react";
import { ERR_NEED_NAME, ERR_NO_ROOM, type RoomView, type Vocabulary } from "@/shared/types";
import { getSocket, request } from "./socket";

export type Entry = "connecting" | "need-name" | "not-found" | "kicked" | "in";

export function useRoom(code: string) {
  const [view, setView] = useState<RoomView | null>(null);
  const [vocab, setVocab] = useState<Vocabulary | null>(null);
  const [entry, setEntry] = useState<Entry>("connecting");
  const [online, setOnline] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const join = useCallback(async (name?: string) => {
    try {
      await request("room:join", { code, name });
      setError(null);
      setEntry("in");
    } catch (e) {
      const message = (e as Error).message;
      if (message === ERR_NEED_NAME) return setEntry("need-name");
      if (message === ERR_NO_ROOM) return setEntry("not-found");
      setError(message);
      setEntry((s) => (s === "connecting" ? "need-name" : s));
    }
  }, [code]);

  useEffect(() => {
    const s = getSocket();
    const onConnect = () => {
      setOnline(true);
      void join();
    };
    const onDisconnect = () => setOnline(false);
    const onState = (v: RoomView) => v.code === code && setView(v);
    const onKicked = () => {
      setView(null);
      setEntry("kicked");
    };
    s.on("connect", onConnect);
    s.on("disconnect", onDisconnect);
    s.on("room:state", onState);
    s.on("game:vocab", setVocab);
    s.on("room:kicked", onKicked);
    if (s.connected) onConnect();
    return () => {
      s.off("connect", onConnect);
      s.off("disconnect", onDisconnect);
      s.off("room:state", onState);
      s.off("game:vocab", setVocab);
      s.off("room:kicked", onKicked);
    };
  }, [code, join]);

  return { view, vocab, entry, online, error, join };
}
