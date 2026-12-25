import type { Provider } from "../../shared/types";
import { cache } from "../cache";
import type { Track } from "../engine/track";
import { deezerPlaylist, deezerProfile, deezerTrack, findOnDeezer } from "./deezer";
import { http, UserError } from "./http";
import { lastfmProfile } from "./lastfm";
import { spotifyCover, spotifyEmbed } from "./spotify";
import { youtubePlaylist } from "./youtube";

export interface Imported { provider: Provider; name: string; tracks: Track[]; profile?: boolean }
export interface ParsedLink { provider: Provider; kind: string; id: string }

const SHORT_HOSTS = new Set(["spotify.link", "link.deezer.com", "deezer.page.link"]);

export function parseLink(input: string): ParsedLink | "short" | null {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, "");
  if (SHORT_HOSTS.has(host)) return "short";
  if (host === "open.spotify.com") {
    const user = url.pathname.match(/\/user\/([^/]+)\/?$/);
    if (user) return { provider: "spotify", kind: "profile", id: user[1]! };
    const m = url.pathname.match(/\/(playlist|album)\/([A-Za-z0-9]{10,40})/);
    return m ? { provider: "spotify", kind: m[1]!, id: m[2]! } : null;
  }
  if (host === "deezer.com") {
    const m = url.pathname.match(/\/(playlist|profile|user)\/(\d{1,20})/);
    return m ? { provider: "deezer", kind: m[1] === "playlist" ? "playlist" : "profile", id: m[2]! } : null;
  }
  if (host === "last.fm" || host === "lastfm.com") {
    const m = url.pathname.match(/\/user\/([\w-]{2,15})/);
    return m ? { provider: "lastfm", kind: "profile", id: m[1]! } : null;
  }
  if (["youtube.com", "music.youtube.com", "m.youtube.com", "youtu.be"].includes(host)) {
    const id = url.searchParams.get("list");
    // Les « mix » (RD…) sont générés à la volée pour chaque compte : rien à importer.
    return id && /^[\w-]{10,60}$/.test(id) && !id.startsWith("RD")
      ? { provider: "youtube", kind: "playlist", id } : null;
  }
  return null;
}

/** Suit un lien court, uniquement tant que la destination reste sur un domaine connu. */
async function expand(input: string): Promise<ParsedLink | null> {
  let url = /^https?:/i.test(input.trim()) ? input.trim() : `https://${input.trim()}`;
  for (let hop = 0; hop < 4; hop++) {
    const parsed = parseLink(url);
    if (parsed !== "short") return parsed;
    const res = await http(url.replace(/^http:/i, "https:"), { redirect: "manual" });
    const next = res.headers.get("location");
    if (!next) return null;
    url = new URL(next, url).href;
  }
  return null;
}

export async function importLink(input: string): Promise<Imported> {
  const link = await expand(input);
  if (!link) {
    throw new UserError("Lien non reconnu. Colle un lien de playlist Spotify, YouTube ou Deezer, ou un profil Deezer.");
  }
  if (link.provider === "spotify" && link.kind === "profile") {
    throw new UserError("Spotify ne partage plus le contenu d'un profil par lien. Connecte ton compte, ou colle une de tes playlists.");
  }
  const key = `import:${link.provider}:${link.kind}:${link.id}`;
  const cached = await cache.get<Imported>(key);
  if (cached) return cached;
  const data: { name: string; tracks: Track[]; profile?: boolean } =
    link.provider === "spotify" ? await spotifyEmbed(link.kind, link.id)
    : link.provider === "lastfm" ? await lastfmProfile(link.id)
    : link.kind === "profile" ? await deezerProfile(link.id)
    : link.provider === "deezer" ? await deezerPlaylist(link.id)
    : await youtubePlaylist(link.id);
  if (!data.tracks.length) throw new UserError("Cette playlist est vide ou privée.");
  // Les extraits Deezer sont des URL signées de courte durée : on les redemande au moment de jouer.
  const tracks = link.provider === "deezer" ? data.tracks.map(({ previewUrl: _, ...t }) => t) : data.tracks;
  const result: Imported = { provider: link.provider, name: data.name, tracks, profile: data.profile };
  await cache.set(key, result, 1800);
  return result;
}

/** Complète un morceau (popularité, pochette, ISRC). Sans effet s'il est déjà vérifié. */
export async function check(track: Track, priority: boolean): Promise<void> {
  if (track.checked) return;
  const m = await findOnDeezer(track, priority);
  if (m) {
    // Le titre d'une vidéo est écrit à la main : celui du catalogue fait foi pour juger les réponses.
    if (track.youtubeId) Object.assign(track, { title: m.title, artists: m.artists });
    track.deezerId = m.preview ? m.deezerId : undefined;
    track.isrc ??= m.isrc;
    track.album ??= m.album;
    track.popularity = m.popularity;
    track.coverUrl = m.coverUrl ?? track.coverUrl;
    track.links = { ...m.links, ...track.links };
  }
  track.checked = true;
}

export const isPlayable = (t: Track, youtube: boolean) =>
  !!(t.deezerId || t.previewUrl || (youtube && t.youtubeId));

export type LoadedAudio = { kind: "preview"; data: Buffer } | { kind: "youtube"; videoId: string };

/** Retire les étiquettes ID3 : elles contiennent le titre et l'artiste en clair. */
export function stripTags(b: Buffer): Buffer {
  let start = 0, end = b.length;
  if (b.length > 10 && b.toString("latin1", 0, 3) === "ID3") {
    const size = (b[6]! << 21) | (b[7]! << 14) | (b[8]! << 7) | b[9]!;
    start = Math.min(10 + size, b.length);
  }
  if (end - start > 128 && b.toString("latin1", end - 128, end - 125) === "TAG") end -= 128;
  return b.subarray(start, end);
}

async function download(url: string): Promise<Buffer> {
  const res = await http(url);
  if (!res.ok) throw new Error(`Extrait HTTP ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  if (data.length < 1000 || data.length > 8_000_000) throw new Error("Extrait invalide");
  return stripTags(data);
}

export async function loadAudio(track: Track, youtube: boolean): Promise<LoadedAudio | null> {
  if (track.deezerId) {
    try {
      const fresh = await deezerTrack(track.deezerId);
      track.year ??= fresh?.year;
      track.coverUrl ??= fresh?.coverUrl;
      // La fiche détaillée liste aussi les invités, absents des résultats de recherche.
      if (track.youtubeId && fresh) track.artists = fresh.artists;
      if (fresh?.previewUrl) return { kind: "preview", data: await download(fresh.previewUrl) };
    } catch (e) {
      console.warn("[audio] Deezer :", (e as Error).message);
    }
  }
  if (!track.coverUrl && track.links.spotify) track.coverUrl = await spotifyCover(track.links.spotify);
  if (track.previewUrl) {
    try {
      return { kind: "preview", data: await download(track.previewUrl) };
    } catch (e) {
      console.warn("[audio] Spotify :", (e as Error).message);
    }
  }
  return youtube && track.youtubeId ? { kind: "youtube", videoId: track.youtubeId } : null;
}
