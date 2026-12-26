/**
 * Mesure les propositions du QCM et l'arbre d'artistes.
 * QCM : un tricheur qui ne connaît pas le son peut-il deviner la réponse rien qu'en lisant les
 * quatre propositions ? Le hasard donne 25 %. Morceaux fictifs, vrais artistes de la carte.
 * Usage : npx tsx scripts/evaluate-quiz.ts
 */
import { readFileSync } from "node:fs";
import { Atlas } from "../server/engine/atlas";
import { pickDecoys, type Option } from "../server/engine/decoys";
import { shuffle } from "../server/engine/select";
import { emptyTaste, treeBranch, treeRoots } from "../server/engine/taste";
import type { Track } from "../server/engine/track";

const map = new Atlas(JSON.parse(readFileSync("shared/artists.json", "utf8")));
const seeded = (seed: number) => () => ((seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647);
const rng = seeded(9);
const pct = (x: number) => `${(100 * x).toFixed(0)} %`;
const avg = (l: number[]) => l.reduce((s, x) => s + x, 0) / Math.max(1, l.length);
const tracks = (i: number): Track[] => Array.from({ length: 6 }, (_, k) => ({
  id: `${i}-${k}`, title: `Titre ${i} ${"abcdef"[k]}`, artists: [map.artists[i]!.name], links: {},
  popularity: Math.max(0, Math.min(100, Math.round(100 * map.artists[i]!.fame - 9 * k + 14 * (rng() - 0.5)))),
}));
const at = (t: Track) => map.named(t.artists[0]!)!;
const sim = (a: Track, b: Track) => map.sim(at(a), at(b));
const same = (a: Track, b: Track) => a.artists[0] === b.artists[0];
const land = (a: Track, b: Track) => map.artists[at(a)]!.scenes.some((s) => map.artists[at(b)]!.scenes.includes(s));

const N = 1500;
function quiz(name: string, choose: (t: Track, pool: Option[], level: number) => Track[], level: number) {
  const cheats: Record<string, number[]> = { "la plus centrale": [], "la moins centrale": [], "la plus connue": [], "la moins connue": [], "artiste en double": [] };
  const near: number[] = [], country: number[] = [];
  for (let k = 0; k < N; k++) {
    // Une partie : huit artistes au hasard parmi les connus, puis les voisins de la bonne réponse.
    const known = Array.from({ length: 8 }, () => Math.floor(rng() * map.size));
    const answer = tracks(known[0]!)[Math.floor(rng() * 4)]!;
    const around = map.around(known[0]!, 70, (i) => i < map.size).map((x, r) => ({ i: x.i, s: -r * (0.004 + 0.016 * level) + rng() * 0.5 }))
      .sort((a, b) => b.s - a.s).slice(0, 5).map((x) => x.i);
    const pool: Option[] = [...known.slice(1).flatMap((i) => tracks(i).slice(0, 3)), ...[known[0]!, ...around].flatMap(tracks)]
      .filter((t) => t.title !== answer.title).map((track) => ({ track }));
    const decoys = choose(answer, pool, level);
    const all = shuffle([answer, ...decoys], rng);
    near.push(avg(decoys.map((d) => sim(answer, d))));
    country.push(avg(decoys.map((d) => Number(land(answer, d)))));
    const centre = (t: Track) => avg(all.filter((x) => x !== t).map((x) => sim(t, x)));
    const top = (f: (t: Track) => number) => all.reduce((a, b) => (f(b) > f(a) ? b : a));
    cheats["la plus centrale"]!.push(Number(top(centre) === answer));
    cheats["la moins centrale"]!.push(Number(top((t) => -centre(t)) === answer));
    cheats["la plus connue"]!.push(Number(top((t) => t.popularity!) === answer));
    cheats["la moins connue"]!.push(Number(top((t) => -t.popularity!) === answer));
    const twins = all.filter((t) => all.some((x) => x !== t && same(x, t)));
    if (twins.length === 2) cheats["artiste en double"]!.push(Number(twins[Math.floor(rng() * 2)] === answer));
  }
  console.log(`${name} : proximité ${avg(near).toFixed(2)}, même pays ${pct(avg(country))} | triche : `
    + Object.entries(cheats).map(([k, v]) => `${k} ${pct(avg(v))}`).join(", "));
}
console.log("— QCM (le hasard donne 25 %)");
quiz("ancien         ", (t, pool) => shuffle(pool.slice(0, 21), rng).slice(0, 3).map((o) => o.track), 0);
quiz("les 3 + proches", (t, pool) => {
  const out: Track[] = [];
  for (const o of [...pool].sort((a, b) => sim(t, b.track) - sim(t, a.track))) {
    if (out.length < 3 && !same(o.track, t) && !out.some((x) => same(x, o.track))) out.push(o.track);
  }
  return out;
}, 1);
for (const level of [0, 0.5, 1]) quiz(`nouveau, niv. ${level}`, (t, pool, l) => pickDecoys(t, pool, l, rng, map), level);

console.log("— Arbre");
const names = (l: { name: string }[]) => l.map((c) => c.name).join(", ");
const home = emptyTaste(["fr", "dz", "ca"]);
const roots = treeRoots(home, new Set(), 12, rng, map);
console.log("base France, Algérie, Canada :", names(roots));
console.log("base sans pays :", names(treeRoots(emptyTaste(), new Set(), 12, rng, map)));
for (const n of ["Soolking", "Cheb Hasni", "Drake", "Damso", "Daft Punk", "Billie Eilish", "Fairuz", "Metallica"]) {
  const i = map.named(n);
  if (i !== undefined) console.log(`${n} (${map.artists[i]!.scenes}, ${map.artists[i]!.style}) →`, names(treeBranch(home, map.artists[i]!.id, new Set(), rng, map)));
}
const toParent: number[] = [], siblings: number[] = [], nearest: number[] = [];
for (let k = 0; k < 150; k++) {
  const p = Math.floor(rng() * map.size);
  const b = treeBranch(emptyTaste(), map.artists[p]!.id, new Set(), rng, map).map((c) => map.index(c.id)!);
  const pairs = (l: number[]) => l.flatMap((x, i) => l.slice(i + 1).map((y) => map.sim(x, y)));
  toParent.push(avg(b.map((x) => map.sim(p, x))));
  siblings.push(avg(pairs(b)));
  nearest.push(avg(pairs(map.around(p, 4, (i) => i < map.size).map((x) => x.i))));
}
console.log(`branches : proximité avec le parent ${avg(toParent).toFixed(2)}, entre elles ${avg(siblings).toFixed(2)} (les 4 plus proches : ${avg(nearest).toFixed(2)})`);
