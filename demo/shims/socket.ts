import type { ClientEvents } from "../../shared/types";
import { me } from "../server";

export interface SessionInfo { lastfm: boolean; spotify: { enabled: boolean; connected: boolean; name: string | null } }
export const fetchSession = async (): Promise<SessionInfo> => ({ lastfm: false, spotify: { enabled: false, connected: false, name: null } });
export const getSocket = () => me;
export async function request<T = null>(event: keyof ClientEvents, ...args: unknown[]): Promise<T> {
  const r = await me.ask<T>(event, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.data;
}
export const serverNow = () => Date.now();
