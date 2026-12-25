import type { ProfileSection, Provider } from "../../shared/types";
import { compact, coreTitle, levenshtein, versionTag } from "../../shared/text";

export interface Track {
  id: string;
  title: string;
  artists: string[];
  isrc?: string;
  album?: string;
  year?: number;
  durationMs?: number;
  /** 0 (obscur) à 100 (tube). Absent tant que le morceau n'a pas été trouvé dans un catalogue. */
  popularity?: number;
  coverUrl?: string;
  previewUrl?: string;
  youtubeId?: string;
  deezerId?: string;
  links: Partial<Record<Provider, string>>;
  /** Vrai une fois la recherche dans les catalogues effectuée. */
  checked?: boolean;
  /** Section du compte dont le morceau est issu. */
  origin?: ProfileSection;
}

export interface PoolTrack {
  track: Track;
  owners: string[];
  origins: Record<string, ProfileSection>;
}

const DURATION_TOLERANCE_MS = 8000;

export function sameTrack(a: Track, b: Track): boolean {
  if (a.isrc && b.isrc && a.isrc === b.isrc) return true;
  if (versionTag(a.title) !== versionTag(b.title)) return false;
  if (a.durationMs && b.durationMs && Math.abs(a.durationMs - b.durationMs) > DURATION_TOLERANCE_MS) {
    return false;
  }
  const artistsB = new Set(b.artists.map(compact));
  if (!a.artists.some((x) => artistsB.has(compact(x)))) return false;
  const ta = compact(coreTitle(a.title));
  const tb = compact(coreTitle(b.title));
  if (ta === tb) return true;
  if (ta.replace(/\D/g, "") !== tb.replace(/\D/g, "")) return false;
  return Math.min(ta.length, tb.length) >= 8 && levenshtein(ta, tb) <= 1;
}

/** Complète un morceau avec les informations d'un doublon venu d'une autre plateforme. */
function absorb(into: Track, from: Track): Track {
  return { ...from, ...clean(into), links: { ...from.links, ...into.links } } as Track;
}
const clean = (t: Track) =>
  Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined && v !== null));

/** Fusionne les playlists de chaque joueur en un seul bac, sans doublons. */
export function mergePools(sources: { owner: string; tracks: Track[] }[]): PoolTrack[] {
  const out: PoolTrack[] = [];
  const byIsrc = new Map<string, PoolTrack>();
  const byArtist = new Map<string, PoolTrack[]>();

  for (const { owner, tracks } of sources) {
    for (const track of tracks) {
      const keys = track.artists.map(compact);
      const hit =
        (track.isrc && byIsrc.get(track.isrc)) ||
        keys.flatMap((k) => byArtist.get(k) ?? []).find((p) => sameTrack(p.track, track));
      if (hit) {
        if (!hit.owners.includes(owner)) hit.owners.push(owner);
        if (track.origin) hit.origins[owner] ??= track.origin;
        hit.track = absorb(hit.track, track);
        if (track.isrc) byIsrc.set(track.isrc, hit);
        continue;
      }
      const entry: PoolTrack = { track, owners: [owner], origins: track.origin ? { [owner]: track.origin } : {} };
      out.push(entry);
      if (track.isrc) byIsrc.set(track.isrc, entry);
      for (const k of new Set(keys)) {
        const list = byArtist.get(k);
        if (list) list.push(entry);
        else byArtist.set(k, [entry]);
      }
    }
  }
  return out;
}

/** Artistes présents chez au moins deux joueurs : clé normalisée → nom affiché. */
export function sharedArtists(pool: PoolTrack[]): Map<string, string> {
  const seen = new Map<string, { name: string; owners: Set<string> }>();
  for (const { track, owners } of pool) {
    for (const name of track.artists) {
      const key = compact(name);
      const entry = seen.get(key) ?? { name, owners: new Set<string>() };
      owners.forEach((o) => entry.owners.add(o));
      seen.set(key, entry);
    }
  }
  return new Map([...seen].filter(([, v]) => v.owners.size >= 2).map(([k, v]) => [k, v.name]));
}
