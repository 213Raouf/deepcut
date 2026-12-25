"use client";
import { io, type Socket } from "socket.io-client";
import type { Ack, ClientEvents, ServerEvents } from "@/shared/types";

export type GameSocket = Socket<ServerEvents, ClientEvents>;

let socket: GameSocket | null = null;

export interface SessionInfo { lastfm: boolean; spotify: { enabled: boolean; connected: boolean; name: string | null } }

export async function fetchSession(): Promise<SessionInfo> {
  const res = await fetch("/api/session");
  if (!res.ok) throw new Error("session");
  return res.json();
}

export function getSocket(): GameSocket {
  if (!socket) {
    socket = io({ autoConnect: false, transports: ["websocket", "polling"] });
    // La session (cookie) doit exister avant la poignée de main.
    fetchSession().catch(() => null).finally(() => socket!.connect());
    socket.on("connect_error", (e) => {
      if (e.message === "session") fetchSession().then(() => socket!.connect(), () => null);
    });
    socket.on("connect", syncClock);
    setInterval(() => socket!.connected && syncClock(), 30_000);
  }
  return socket;
}

/** Envoie un événement et attend sa réponse ; lève une erreur lisible en cas de refus. */
export async function request<T = null>(event: keyof ClientEvents, ...args: unknown[]): Promise<T> {
  let r: Ack<T>;
  try {
    r = await (getSocket().timeout(20_000) as unknown as {
      emitWithAck(e: string, ...a: unknown[]): Promise<Ack<T>>;
    }).emitWithAck(event, ...args);
  } catch {
    throw new Error("Connexion perdue. Vérifie ton réseau et réessaie.");
  }
  if (!r.ok) throw new Error(r.error);
  return r.data;
}

/* ---------- Horloge ---------- */

let offset = 0;

/** Estime l'écart avec l'horloge du serveur ; l'échange le plus rapide est le plus fiable. */
async function syncClock() {
  let best = Infinity;
  for (let i = 0; i < 6; i++) {
    const t0 = Date.now();
    const p0 = performance.now();
    const server = await new Promise<number | null>((done) => {
      socket!.timeout(2000).emit("clock:sync", (err: Error | null, now: number) => done(err ? null : now));
    });
    const rtt = performance.now() - p0;
    if (server !== null && rtt < best) {
      best = rtt;
      offset = server + rtt / 2 - (t0 + rtt);
    }
  }
}

export const serverNow = () => Date.now() + offset;
