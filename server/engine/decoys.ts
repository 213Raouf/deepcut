import { compact, coreTitle } from "../../shared/text";
import { atlas as MAP, type Atlas } from "./atlas";
import type { Rng } from "./select";
import { shuffle } from "./select";
import type { Track } from "./track";

/** Une réponse possible. `home` : vient de la même personne que la bonne réponse. */
export interface Option { track: Track; home?: boolean }

const lead = (t: Track) => compact(t.artists[0] ?? "");
const spotOf = (t: Track, map: Atlas) => {
  for (const a of t.artists) {
    const i = map.named(a);
    if (i !== undefined) return i;
  }
  return undefined;
};

/** Proximité de deux morceaux aux oreilles d'un joueur, de 0 à 1 environ. */
function closeness(a: Track, b: Track, sa: number | undefined, sb: number | undefined, map: Atlas): number {
  if (lead(a) === lead(b)) return 1;
  // Deux artistes au même endroit : même public. Même pays et même style : langue et son voisins.
  let s = 0.25;
  if (sa !== undefined && sb !== undefined) {
    const x = map.artists[sa]!, y = map.artists[sb]!;
    s = 0.6 * Math.max(0, map.sim(sa, sb)) + (x.scenes.some((c) => y.scenes.includes(c)) ? 0.2 : 0) + (x.style === y.style ? 0.15 : 0);
  }
  if (a.year && b.year) s -= Math.min(0.25, Math.max(0, Math.abs(a.year - b.year) - 3) * 0.015);
  return s;
}

/**
 * Choisit trois mauvaises réponses crédibles. `level` va de 0 (première manche) à 1 (dernière).
 *
 * Rapprocher les pièges de la bonne réponse ne suffit pas : elle deviendrait repérable, comme
 * la plus « centrale » des quatre, la plus connue, ou l'un des deux titres du même artiste.
 * On tire donc au sort la place qu'elle doit occuper dans le groupe, et on cherche les pièges
 * qui l'y mettent. Un joueur qui ne connaît pas le son ne peut rien déduire des propositions.
 */
export function pickDecoys(answer: Track, options: Option[], level: number, rng: Rng, map: Atlas = MAP, count = 3): Track[] {
  const titles = new Set([compact(coreTitle(answer.title))]);
  const at = spotOf(answer, map);
  const me = { track: answer, spot: at };
  const usable = shuffle(options, rng).flatMap(({ track, home }) => {
    const key = compact(coreTitle(track.title));
    if (!key || titles.has(key)) return [];
    titles.add(key);
    const spot = spotOf(track, map);
    return [{ track, spot, near: closeness(answer, track, at, spot, map) + (home ? 0.05 : 0) }];
  });
  if (usable.length <= count) return usable.map((u) => u.track);

  const twins = usable.filter((u) => u.near >= 1);
  const others = usable.filter((u) => u.near < 1 && !u.track.artists.some((a) => compact(a) === lead(answer)))
    .sort((a, b) => b.near - a.near);
  // Au plus trois titres par artiste, sinon un seul voisin prolifique remplirait la fenêtre.
  const each = new Map<string, number>();
  const window = others.filter((u) => {
    const n = (each.get(lead(u.track)) ?? 0) + 1;
    each.set(lead(u.track), n);
    return n <= 3;
  }).slice(0, Math.round(27 - 9 * level));
  // Deux titres du même artiste : une fois sur deux la bonne réponse en fait partie, une fois sur deux non.
  const pair = 0.14 + 0.12 * level, dice = rng();
  const shape = !twins.length ? "plain" : dice < pair ? "twin" : dice < 2 * pair ? "bluff" : "plain";
  const place = Math.floor(rng() * (count + 1)), rank = Math.floor(rng() * (count + 1));

  // Chaque proximité sert des dizaines de fois : on ne la calcule qu'une.
  const memo = new Map<Track, Map<Track, number>>();
  const close = (a: { track: Track; spot?: number }, b: { track: Track; spot?: number }): number => {
    let row = memo.get(a.track);
    if (!row) memo.set(a.track, (row = new Map()));
    let v = row.get(b.track);
    if (v === undefined) row.set(b.track, (v = closeness(a.track, b.track, a.spot, b.spot, map)));
    return v;
  };

  let best: Track[] | null = null, bestCost = Infinity;
  for (let k = 0; k < 160; k++) {
    const set = shape === "twin" ? [twins[Math.floor(rng() * twins.length)]!] : [];
    const names = new Set([lead(answer)]);
    if (shape === "bluff") {
      const a = window[Math.floor(rng() * window.length)]!;
      const b = window.filter((x) => x !== a && lead(x.track) === lead(a.track));
      if (b.length) {
        set.push(a, b[Math.floor(rng() * b.length)]!);
        names.add(lead(a.track));
      }
    }
    for (let g = 0; set.length < count && g < 40; g++) {
      const c = window[Math.floor(rng() * window.length)]!;
      if (names.has(lead(c.track))) continue;
      names.add(lead(c.track));
      set.push(c);
    }
    // Trop peu d'artistes différents : on complète avec ce qu'il y a.
    for (const c of usable) if (set.length < count && !set.includes(c)) set.push(c);

    const all = [me, ...set];
    const central = all.map((x, i) => all.reduce((s, y, j) => (i === j ? s : s + close(x, y)), 0));
    const fame = all.map((x) => x.track.popularity ?? 50);
    const above = (l: number[]) => l.filter((v) => v > l[0]!).length + 0.5 * (l.filter((v) => v === l[0]).length - 1);
    const cohesion = central.reduce((s, v) => s + v, 0) / (all.length * count);
    const cost = (shape === "twin" ? 0 : 1.2 * Math.abs(above(central) - place)) + 0.8 * Math.abs(above(fame) - rank)
      - (0.6 + 0.6 * level) * cohesion;
    if (cost < bestCost) [best, bestCost] = [set.map((x) => x.track), cost];
  }
  return best!;
}
