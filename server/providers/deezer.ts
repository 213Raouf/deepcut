import { cache } from "../cache";
import { config } from "../config";
import type { Track } from "../engine/track";
import { compact, coreTitle, similarity, splitArtists, versionTag } from "../../shared/text";
import { getJson, UserError } from "./http";
import { buildProfile, SAMPLE, sampleEach, type Profile } from "./profile";

interface DeezerTrack {
  id: number;
  title: string;
  isrc?: string;
  duration: number;
  rank: number;
  preview: string;
  link?: string;
  release_date?: string;
  artist: { name: string };
  contributors?: { name: string }[];
  album?: { title: string; cover_xl?: string; cover_big?: string };
}
const DAY = 86_400;
type DeezerError = { error?: { code: number; message: string } };

/* Deezer limite à 50 requêtes par tranche de 5 s et par IP. On reste en dessous, et les
   demandes d'une partie qui démarre passent devant les vérifications de fond. */
const WINDOW_MS = 5000;
const MAX_PER_WINDOW = 45;
const sent: number[] = [];
const urgent: (() => void)[] = [];
const background: (() => void)[] = [];
let timer: NodeJS.Timeout | null = null;

function pump() {
  timer = null;
  const now = Date.now();
  while (sent.length && sent[0]! <= now - WINDOW_MS) sent.shift();
  while (sent.length < MAX_PER_WINDOW) {
    const job = urgent.shift() ?? background.shift();
    if (!job) return;
    sent.push(now);
    job();
  }
  if (urgent.length || background.length) timer = setTimeout(pump, sent[0]! + WINDOW_MS - now + 5);
}

async function call<T>(path: string, priority: boolean): Promise<T & DeezerError> {
  await new Promise<void>((go) => {
    (priority ? urgent : background).push(go);
    if (!timer) pump();
  });
  return getJson<T & DeezerError>(config.hosts.deezer + path);
}

function toTrack(d: DeezerTrack): Track {
  const names = d.contributors?.map((c) => c.name) ?? [d.artist.name];
  return {
    id: `dz:${d.id}`,
    deezerId: String(d.id),
    title: d.title,
    artists: names.length ? names : [d.artist.name],
    isrc: d.isrc,
    album: d.album?.title,
    year: d.release_date ? Number(d.release_date.slice(0, 4)) || undefined : undefined,
    durationMs: d.duration * 1000,
    popularity: Math.round(Math.min(d.rank, 1_000_000) / 10_000),
    coverUrl: d.album?.cover_xl || d.album?.cover_big,
    previewUrl: d.preview || undefined,
    links: { deezer: d.link ?? `https://www.deezer.com/track/${d.id}` },
  };
}

/**
 * Morceau pris dans une bibliothèque Deezer. Sans extrait (retiré du catalogue, réédité), il
 * reste à vérifier : une autre édition est souvent disponible.
 */
function fromLibrary(d: DeezerTrack): Track {
  const t = toTrack(d);
  return t.previewUrl ? { ...t, checked: true } : { ...t, deezerId: undefined };
}

/** Lit une liste ; Deezer signale ses refus dans le corps, avec un statut 200. */
async function library<T>(path: string, limit: number): Promise<T[]> {
  const res = await call<{ data?: T[] }>(`${path}?limit=${limit}`, true);
  if (res.error) throw new Error(`Deezer : ${res.error.message}`);
  return res.data ?? [];
}

/** Explore un profil public. Aucune connexion : Deezer expose ces listes en lecture. */
export async function deezerProfile(id: string): Promise<Profile> {
  const user = await call<{ name: string }>(`/user/${id}`, true);
  if (user.error) throw new UserError("Ce profil Deezer n'existe pas.");
  const songs = async (path: string, limit: number) => (await library<DeezerTrack>(path, limit)).map(fromLibrary);
  return buildProfile(`Compte de ${user.name}`, {
    favorites: () => songs(`/user/${id}/tracks`, SAMPLE.favorites),
    top: () => songs(`/user/${id}/charts/tracks`, SAMPLE.top),
    playlists: async () => {
      const all = await library<{ id: number; is_loved_track?: boolean }>(`/user/${id}/playlists`, 100);
      // La playlist « coups de cœur » est déjà couverte par la section favoris.
      return sampleEach(all.filter((p) => !p.is_loved_track), SAMPLE.playlists, SAMPLE.tracksPerPlaylist,
        (p) => songs(`/playlist/${p.id}/tracks`, 50));
    },
    albums: async () => sampleEach(
      // Les albums retirés du catalogue restent listés dans le profil, mais sans contenu.
      (await library<{ id: number; title: string; cover_xl?: string; available?: boolean }>(`/user/${id}/albums`, 100))
        .filter((a) => a.available !== false),
      SAMPLE.albums, SAMPLE.tracksPerAlbum,
      // La liste des titres d'un album ne rappelle ni son nom ni sa pochette.
      async (a) => (await library<DeezerTrack>(`/album/${a.id}/tracks`, 50)).map((t) => fromLibrary({ ...t, album: a }))),
    artists: async () => sampleEach(
      await library<{ id: number }>(`/user/${id}/artists`, 100), SAMPLE.artists, SAMPLE.tracksPerArtist,
      (a) => songs(`/artist/${a.id}/top`, 15)),
  }, "Ce profil Deezer est vide ou privé. Rends-le public dans tes réglages Deezer, ou colle une playlist.");
}

/** Titres phares d'un artiste, sans leurs extraits, qui expirent. */
export async function artistTracks(id: string): Promise<Track[]> {
  const key = `dz:top:${id}`;
  const hit = await cache.get<Track[]>(key);
  if (hit) return hit;
  const tracks = (await library<DeezerTrack>(`/artist/${id}/top`, 15)).map(fromLibrary)
    .filter((t) => t.checked).map(({ previewUrl: _, ...t }) => t);
  await cache.set(key, tracks, DAY);
  return tracks;
}

/** Photo et extrait du titre le plus connu, pour une carte à swiper. */
export async function artistClip(id: string): Promise<{ title: string; preview: string | null; picture: string | null } | null> {
  const key = `dz:clip:${id}`;
  const hit = await cache.get<{ title: string; preview: string | null; picture: string | null }>(key);
  if (hit) return hit;
  type Top = DeezerTrack & { contributors?: { id: number; picture_xl?: string }[] };
  const list = await library<Top>(`/artist/${id}/top`, 5);
  const track = list.find((t) => t.preview) ?? list[0];
  if (!track) return null;
  const clip = {
    title: track.title, preview: track.preview || null,
    picture: list.flatMap((t) => t.contributors ?? []).find((c) => String(c.id) === id)?.picture_xl ?? track.album?.cover_xl ?? null,
  };
  // Les adresses d'extraits sont valables un quart d'heure.
  await cache.set(key, clip, 480);
  return clip;
}

/** Photo d'un artiste, pour l'arbre. */
export async function artistPicture(id: string): Promise<string | null> {
  const key = `dz:pic:${id}`;
  const hit = await cache.get<{ url: string | null }>(key);
  if (hit) return hit.url;
  const a = await call<{ picture_big?: string }>(`/artist/${id}`, true);
  if (a.error) return null;
  await cache.set(key, { url: a.picture_big ?? null }, 30 * DAY);
  return a.picture_big ?? null;
}

export async function searchArtists(q: string): Promise<{ id: string; name: string; fans: number }[]> {
  const key = `dz:find:${compact(q)}`;
  const hit = await cache.get<{ id: string; name: string; fans: number }[]>(key);
  if (hit) return hit;
  const res = await call<{ data?: { id: number; name: string; nb_fan?: number }[] }>(`/search/artist?limit=8&q=${encodeURIComponent(q)}`, true);
  if (res.error) return [];
  const list = (res.data ?? []).map((a) => ({ id: String(a.id), name: a.name, fans: a.nb_fan ?? 0 }));
  await cache.set(key, list, 7 * DAY);
  return list;
}

export async function relatedArtists(id: string): Promise<{ id: string; name: string }[]> {
  const key = `dz:related:${id}`;
  const hit = await cache.get<{ id: string; name: string }[]>(key);
  if (hit) return hit;
  const list = (await library<{ id: number; name: string }>(`/artist/${id}/related`, 15))
    .map((a) => ({ id: String(a.id), name: a.name }));
  await cache.set(key, list, 30 * DAY);
  return list;
}

/** Titres phares d'un artiste connu seulement par son nom (Spotify, Last.fm). */
export async function tracksByArtistName(name: string): Promise<Track[]> {
  const key = `dz:artist:${compact(name)}`;
  const hit = await cache.get<Track[]>(key);
  if (hit) return hit;
  const q = encodeURIComponent(`artist:"${name.replace(/"/g, " ")}"`);
  const res = await call<{ data?: DeezerTrack[] }>(`/search?limit=25&q=${q}`, true);
  if (res.error) throw new Error(`Deezer : ${res.error.message}`);
  const tracks = (res.data ?? [])
    .filter((d) => compact(d.artist.name) === compact(name))
    .map(fromLibrary).map(({ previewUrl: _, ...t }) => t);
  await cache.set(key, tracks, 7 * DAY);
  return tracks;
}

export async function deezerPlaylist(id: string): Promise<{ name: string; tracks: Track[] }> {
  const head = await call<{ title: string }>(`/playlist/${id}`, true);
  if (head.error) throw new UserError("Playlist Deezer introuvable ou privée.");
  const tracks: Track[] = [];
  for (let index = 0; index < 500; index += 100) {
    const page = await call<{ data: DeezerTrack[]; next?: string }>(
      `/playlist/${id}/tracks?limit=100&index=${index}`, true);
    tracks.push(...(page.data ?? []).map(fromLibrary));
    if (!page.next) break;
  }
  return { name: head.title, tracks };
}

export async function deezerTrack(id: string): Promise<Track | null> {
  const d = await call<DeezerTrack>(`/track/${id}`, true);
  return d.error ? null : toTrack(d);
}

/** Note la ressemblance entre un morceau importé et un résultat Deezer. 0 = à rejeter. */
export function matchScore(wanted: Track, found: Track): number {
  if (versionTag(wanted.title) !== versionTag(found.title)) return 0;
  const title = similarity(coreTitle(wanted.title), coreTitle(found.title));
  const artist = Math.max(
    ...wanted.artists.flatMap((a) =>
      found.artists.flatMap(splitArtists).concat(found.artists).map((b) => similarity(a, b))),
  );
  if (title < 0.8 || artist < 0.8) return 0;
  // Une vidéo YouTube a souvent une intro : on y tolère un écart de durée plus grand.
  const slack = wanted.youtubeId ? 45_000 : 8_000;
  const gap = wanted.durationMs && found.durationMs ? Math.abs(wanted.durationMs - found.durationMs) : 0;
  if (gap > slack) return 0;
  return title + artist - gap / 100_000 + (found.previewUrl ? 0.2 : 0);
}

type Match = Pick<Track, "title" | "artists" | "deezerId" | "isrc" | "album" | "popularity" | "coverUrl" | "links"> & { preview: boolean };

/** Retrouve le morceau chez Deezer : extrait, pochette, ISRC et popularité. */
export async function findOnDeezer(t: Track, priority: boolean): Promise<Match | null> {
  const key = `dz:${t.isrc ?? `${compact(t.artists[0] ?? "")}|${compact(t.title)}`}`;
  const hit = await cache.get<{ match: Match | null }>(key);
  if (hit) return hit.match;

  let best: Track | null = null;
  let silent: Track | null = null;
  if (t.isrc) {
    const d = await call<DeezerTrack>(`/track/isrc:${encodeURIComponent(t.isrc)}`, priority);
    if (!d.error) d.preview ? (best = toTrack(d)) : (silent = toTrack(d));
  }
  if (!best) {
    const quote = (s: string) => s.replace(/"/g, " ");
    const plan = [t, t].map((wanted, i) => {
      const artist = quote(wanted.artists[0] ?? ""), title = quote(coreTitle(wanted.title));
      return { wanted, q: i === 0 ? `artist:"${artist}" track:"${title}"` : `${artist} ${title}` };
    });
    // Certaines vidéos s'intitulent « Titre - Artiste » : dernière tentative dans l'autre sens.
    if (t.youtubeId) {
      const wanted = { ...t, title: t.artists.join(", "), artists: splitArtists(coreTitle(t.title)) };
      plan.push({ wanted, q: `${quote(wanted.artists[0] ?? "")} ${quote(wanted.title)}` });
    }
    for (const { wanted, q } of plan) {
      const res = await call<{ data?: DeezerTrack[] }>(`/search?limit=10&q=${encodeURIComponent(q)}`, priority);
      if (res.error) throw new Error(`Deezer : ${res.error.message}`);
      best = (res.data ?? [])
        .map(toTrack)
        .map((c) => ({ c, s: matchScore(wanted, c) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s)[0]?.c ?? null;
      if (best) break;
    }
  }
  // Même enregistrement mais sans extrait : ses informations restent utiles.
  best ??= silent;
  const match: Match | null = best && {
    title: best.title, artists: best.artists, deezerId: best.deezerId, isrc: best.isrc, album: best.album, popularity: best.popularity,
    coverUrl: best.coverUrl, links: best.links, preview: !!best.previewUrl,
  };
  await cache.set(key, { match }, match ? 30 * DAY : 2 * DAY);
  return match;
}
