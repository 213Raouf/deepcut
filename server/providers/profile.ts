import type { ProfileSection } from "../../shared/types";
import { shuffle } from "../engine/select";
import { mergePools, type Track } from "../engine/track";
import { UserError } from "./http";

/**
 * Un compte est exploré par échantillon : assez varié pour une partie, assez léger pour les
 * quotas. Les limites tiennent un profil complet sous la cinquantaine d'appels.
 */
export const SAMPLE = {
  favorites: 200, top: 100,
  artists: 20, tracksPerArtist: 4,
  albums: 10, tracksPerAlbum: 4,
  playlists: 8, tracksPerPlaylist: 15,
} as const;

export interface Profile { name: string; tracks: Track[]; profile: true }

export const sample = <T>(items: readonly T[], count: number) => shuffle(items, Math.random).slice(0, count);

/** Pioche quelques morceaux dans chaque élément ; un élément illisible est simplement ignoré. */
export async function sampleEach<T>(
  items: readonly T[], count: number, perItem: number, load: (item: T) => Promise<Track[]>,
): Promise<Track[]> {
  const lists = await Promise.all(sample(items, count).map((i) => load(i).catch((): Track[] => [])));
  return lists.flatMap((l) => sample(l, perItem));
}

/** Du plus personnel au plus lointain : un doublon garde sa provenance la plus parlante. */
const ORDER: ProfileSection[] = ["favorites", "top", "playlists", "albums", "artists"];

export async function buildProfile(
  name: string, loaders: Partial<Record<ProfileSection, () => Promise<Track[]>>>, emptyMessage: string,
): Promise<Profile> {
  const sections = ORDER.filter((s) => loaders[s]);
  const results = await Promise.allSettled(sections.map((s) => loaders[s]!()));
  results.forEach((r, i) => {
    if (r.status === "rejected") console.warn(`[profil] ${sections[i]} :`, (r.reason as Error).message);
  });
  const found = results.flatMap((r, i) =>
    r.status === "fulfilled" ? r.value.map((t): Track => ({ ...t, origin: sections[i] })) : []);
  if (!found.length) throw new UserError(emptyMessage);
  return { name, tracks: mergePools([{ owner: "", tracks: found }]).map((p) => p.track), profile: true };
}
