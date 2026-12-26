import { atlas } from "./engine/atlas";
import type { Rng } from "./engine/select";
import type { Track } from "./engine/track";
import { artistTracks, relatedArtists, searchArtists } from "./providers/deezer";
import { compact } from "../shared/text";

/** Situe sur la carte un artiste qui n'y figure pas, d'après ses voisins chez Deezer. */
export async function locate(id: string, name: string, fans: number): Promise<{ index: number; around?: string[] } | null> {
  const known = atlas.index(id);
  if (known !== undefined && known < atlas.size) return { index: known };
  const around = (await relatedArtists(id)).map((a) => a.id);
  const index = atlas.place(id, name, fans, around);
  return index === undefined ? null : { index, around };
}

async function locateByName(names: readonly string[]): Promise<number | undefined> {
  for (const n of names) {
    const i = atlas.named(n);
    if (i !== undefined) return i;
  }
  const name = names[0];
  if (!name) return undefined;
  const found = (await searchArtists(name)).filter((a) => compact(a.name) === compact(name)).sort((a, b) => b.fans - a.fans)[0];
  return found && (await locate(found.id, found.name, found.fans))?.index;
}

const within = <T>(ms: number, p: Promise<T>, otherwise: T) =>
  Promise.race([p.catch(() => otherwise), new Promise<T>((r) => setTimeout(r, ms, otherwise))]);

/**
 * Morceaux voisins, à mélanger aux propositions du QCM : d'autres titres du même artiste, et
 * ceux de quatre artistes proches. Plus la partie avance, plus ils sont proches.
 */
export async function neighbourTracks(t: Track, level: number, rng: Rng): Promise<Track[]> {
  const i = await within(2000, locateByName(t.artists), undefined);
  if (i === undefined) return [];
  const me = atlas.artists[i]!;
  const near = atlas.around(i, 70, (j) => j < atlas.size)
    .map(({ i: j }, rank) => {
      const a = atlas.artists[j]!;
      const kin = (a.scenes.some((s) => me.scenes.includes(s)) ? 0.8 : 0) + (a.style === me.style ? 0.4 : 0);
      return { a, s: kin - 1.5 * Math.abs(a.fame - me.fame) - rank * (0.004 + 0.016 * level) + rng() * 0.5 };
    })
    .sort((x, y) => y.s - x.s).slice(0, 5).map((x) => x.a.id);
  return (await Promise.all([me.id, ...near].map(async (id) => {
    const list = await within(2500, artistTracks(id), []);
    // Ses propres titres d'abord : ceux où il est invité affichent un nom que personne n'attend.
    const own = list.filter((x) => compact(x.artists[0] ?? "") === compact(atlas.artists[atlas.index(id)!]!.name));
    return (own.length >= 3 ? own : list).slice(0, 8);
  }))).flat();
}
