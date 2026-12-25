import { config } from "../config";
import type { Track } from "../engine/track";
import { compact } from "../../shared/text";
import { tracksByArtistName } from "./deezer";
import { http, UserError } from "./http";
import { buildProfile, SAMPLE, sampleEach, type Profile } from "./profile";

interface Item { name: string; url?: string; duration?: string; artist?: { name: string } }

export const lastfmEnabled = () => !!config.lastfmKey;

async function call<T>(method: string, user: string, extra: Record<string, string> = {}): Promise<T> {
  const q = new URLSearchParams({ method, user, api_key: config.lastfmKey!, format: "json", ...extra });
  const res = await http(`${config.hosts.lastfm}/2.0/?${q}`);
  const body = (await res.json()) as T & { error?: number; message?: string };
  if (body.error === 6) throw new UserError("Ce profil Last.fm n'existe pas.");
  if (body.error || !res.ok) throw new Error(`Last.fm : ${body.message ?? res.status}`);
  return body;
}

/** Last.fm renvoie un objet seul au lieu d'une liste quand il n'y a qu'un résultat. */
const list = (v: Item | Item[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []);

const toTrack = (t: Item): Track => ({
  id: `fm:${compact(t.artist?.name ?? "")}|${compact(t.name)}`,
  title: t.name,
  artists: [t.artist?.name ?? ""],
  durationMs: Number(t.duration) * 1000 || undefined,
  links: t.url ? { lastfm: t.url } : {},
});

export async function lastfmProfile(user: string): Promise<Profile> {
  if (!lastfmEnabled()) throw new UserError("Last.fm n'est pas encore activé sur ce serveur.");
  const info = await call<{ user: { name: string } }>("user.getInfo", user);
  return buildProfile(`Last.fm de ${info.user.name}`, {
    favorites: async () => list((await call<{ lovedtracks: { track?: Item[] } }>(
      "user.getLovedTracks", user, { limit: String(SAMPLE.favorites) })).lovedtracks.track).map(toTrack),
    top: async () => list((await call<{ toptracks: { track?: Item[] } }>(
      "user.getTopTracks", user, { limit: String(SAMPLE.top), period: "12month" })).toptracks.track).map(toTrack),
    artists: async () => {
      const top = list((await call<{ topartists: { artist?: Item[] } }>(
        "user.getTopArtists", user, { limit: "60" })).topartists.artist);
      return sampleEach(top, SAMPLE.artists, SAMPLE.tracksPerArtist, (a) => tracksByArtistName(a.name));
    },
  }, "Ce profil Last.fm n'a encore aucune écoute.");
}
