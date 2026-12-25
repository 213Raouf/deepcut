import { cache } from "../cache";
import { config } from "../config";
import type { Track } from "../engine/track";
import { compact, coreTitle, similarity, splitArtists, versionTag } from "../../shared/text";
import { getJson, UserError } from "./http";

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

export async function deezerPlaylist(id: string): Promise<{ name: string; tracks: Track[] }> {
  const head = await call<{ title: string }>(`/playlist/${id}`, true);
  if (head.error) throw new UserError("Playlist Deezer introuvable ou privée.");
  const tracks: Track[] = [];
  for (let index = 0; index < 500; index += 100) {
    const page = await call<{ data: DeezerTrack[]; next?: string }>(
      `/playlist/${id}/tracks?limit=100&index=${index}`, true);
    tracks.push(...(page.data ?? []).map(toTrack).map((t) => ({
      ...t, checked: true, deezerId: t.previewUrl ? t.deezerId : undefined,
    })));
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
const DAY = 86_400;

/** Retrouve le morceau chez Deezer : extrait, pochette, ISRC et popularité. */
export async function findOnDeezer(t: Track, priority: boolean): Promise<Match | null> {
  const key = `dz:${t.isrc ?? `${compact(t.artists[0] ?? "")}|${compact(t.title)}`}`;
  const hit = await cache.get<{ match: Match | null }>(key);
  if (hit) return hit.match;

  let best: Track | null = null;
  if (t.isrc) {
    const d = await call<DeezerTrack>(`/track/isrc:${encodeURIComponent(t.isrc)}`, priority);
    if (!d.error) best = toTrack(d);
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
  const match: Match | null = best && {
    title: best.title, artists: best.artists, deezerId: best.deezerId, isrc: best.isrc, album: best.album, popularity: best.popularity,
    coverUrl: best.coverUrl, links: best.links, preview: !!best.previewUrl,
  };
  await cache.set(key, { match }, match ? 30 * DAY : 2 * DAY);
  return match;
}
