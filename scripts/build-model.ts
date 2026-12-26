/**
 * Construit shared/artists.json, la carte des artistes, à partir de scripts/.cache/raw.json (voir crawl.ts).
 *  1. Un graphe : artistes proches selon Deezer + artistes réunis dans les mêmes playlists.
 *  2. Un vecteur par artiste (marches aléatoires puis décomposition en valeurs singulières) :
 *     deux vecteurs voisins = deux artistes écoutés par les mêmes gens.
 *  3. Pays : celui de Wikidata (countries.ts) quand il existe, sinon déduit de proche en proche.
 *     Style : propagé depuis les artistes classés à la main.
 * Une playlist sur cinq est mise de côté pour l'évaluation (scripts/evaluate.ts).
 * Usage : npx tsx scripts/build-model.ts [--complet]   (--complet : n'écarte aucune playlist)
 */
import { readFileSync, writeFileSync } from "node:fs";

/** Essais : --dims=48 --poids=0.5 --pas=0.4,0.3,0.2,0.1 --vers=fichier.json */
const option = (name: string, fallback: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const DIMS = Number(option("dims", "64"));
/** Poids des grandes directions face aux petites : bas, la carte distingue mieux les artistes d'un même genre. */
const POWER = Number(option("poids", "0.5"));
const STEPS = option("pas", "0.6,0.4").split(",").map(Number);
const MAX_ARTISTS = 3600;
/** Lot de playlists mis de côté : 0 pour régler, 1 pour la mesure finale. */
const PART = Number(option("lot", "0"));
const full = process.argv.includes("--complet");
interface Raw {
  artists: Record<string, { name: string; fans: number }>;
  related: Record<string, string[]>;
  playlists: Record<string, { query: string; artists: string[] }>;
}
const raw = JSON.parse(readFileSync("scripts/.cache/raw.json", "utf8")) as Raw;
const scenes = JSON.parse(readFileSync("shared/scenes.json", "utf8")) as { id: string; artists: { id: string; name: string; style: string }[] }[];

const heldOut = (id: string) => [...id].reduce((h, c) => (h * 33 + c.charCodeAt(0)) % 1009, 5) % 5 === PART;
const lists = Object.entries(raw.playlists).filter(([id]) => full || !heldOut(id)).map(([, p]) => p.artists);

/* ---------- Choix des artistes ---------- */

const seeds = new Map<string, { name: string; scenes: Set<string>; style: string }>();
for (const s of scenes) for (const a of s.artists) {
  const e = seeds.get(a.id) ?? { name: a.name, scenes: new Set(), style: a.style };
  e.scenes.add(s.id);
  seeds.set(a.id, e);
}
const cited = new Map<string, number>();
for (const l of Object.values(raw.related)) for (const id of l) cited.set(id, (cited.get(id) ?? 0) + 1);
const ids = [...new Set([...seeds.keys(), ...Object.keys(raw.artists)])]
  .filter((id) => seeds.has(id) || (raw.related[id]?.length && (raw.artists[id]?.fans ?? 0) >= 2000 && (cited.get(id) ?? 0) >= 2))
  .sort((a, b) => Number(seeds.has(b)) - Number(seeds.has(a)) || (cited.get(b) ?? 0) - (cited.get(a) ?? 0))
  .slice(0, MAX_ARTISTS);
const index = new Map(ids.map((id, i) => [id, i]));
const n = ids.length;

/* ---------- Graphe ---------- */

const edges: Map<number, number>[] = ids.map(() => new Map());
const link = (a: number, b: number, w: number) => {
  if (a === b) return;
  edges[a]!.set(b, (edges[a]!.get(b) ?? 0) + w);
  edges[b]!.set(a, (edges[b]!.get(a) ?? 0) + w);
};
ids.forEach((id, a) => raw.related[id]?.forEach((r, rank) => {
  const b = index.get(r);
  if (b !== undefined) link(a, b, 1 / (1 + rank * 0.05));
}));
// Une playlist courte dit davantage que deux artistes vont ensemble qu'une liste de cent noms.
const together = new Map<number, number>();
const alone = new Float64Array(n);
for (const l of lists) {
  const m = l.flatMap((id) => index.get(id) ?? []);
  if (m.length < 3) continue;
  const w = 1 / Math.log2(1 + m.length);
  for (const a of m) alone[a]! += w;
  for (let i = 0; i < m.length; i++) for (let j = i + 1; j < m.length; j++) {
    const key = Math.min(m[i]!, m[j]!) * n + Math.max(m[i]!, m[j]!);
    together.set(key, (together.get(key) ?? 0) + w);
  }
}
let pairs = 0;
for (const [key, w] of together) {
  const a = Math.floor(key / n), b = key % n;
  const lift = w / Math.sqrt(alone[a]! * alone[b]!);
  if (w < 0.3 || lift < 0.15) continue;
  link(a, b, 0.6 * lift);
  pairs++;
}
const rows = edges.map((e) => [...e]);
const degree = rows.map((r) => r.reduce((s, [, w]) => s + w, 0) || 1);
console.log(`${n} artistes, ${rows.reduce((s, r) => s + r.length, 0) / 2} liens dont ${pairs} venus de ${lists.length} playlists`);

/* ---------- Vecteurs ---------- */

/** Multiplie la matrice de transition du graphe par une matrice dense (n × k). */
function walk(x: Float64Array, k: number): Float64Array<ArrayBuffer> {
  const y = new Float64Array(n * k);
  for (let a = 0; a < n; a++) for (const [b, w] of rows[a]!) {
    const p = w / degree[a]!;
    for (let d = 0; d < k; d++) y[a * k + d]! += p * x[b * k + d]!;
  }
  return y;
}
// Probabilité de passer d'un artiste à l'autre en une à quatre étapes, rapportée au hasard.
const eye = new Float64Array(n * n);
for (let i = 0; i < n; i++) eye[i * n + i] = 1;
const total = degree.reduce((s, d) => s + d, 0);
const near = new Float32Array(n * n);
let step = eye;
for (const w of STEPS) {
  step = walk(step, n);
  for (let i = 0; i < near.length; i++) near[i]! += w * step[i]!;
}
for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
  near[a * n + b] = Math.max(0, Math.log((near[a * n + b]! * total) / degree[b]! + 1e-9) - Math.log(1.5));
}
const K = DIMS + 12;
let seed = 7;
const rnd = () => ((seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647);
function orth(q: Float64Array) {
  for (let c = 0; c < K; c++) {
    for (let p = 0; p < c; p++) {
      let dot = 0;
      for (let i = 0; i < n; i++) dot += q[i * K + c]! * q[i * K + p]!;
      for (let i = 0; i < n; i++) q[i * K + c]! -= dot * q[i * K + p]!;
    }
    let norm = 0;
    for (let i = 0; i < n; i++) norm += q[i * K + c]! ** 2;
    norm = Math.sqrt(norm) || 1;
    for (let i = 0; i < n; i++) q[i * K + c]! /= norm;
  }
  return q;
}
// La matrice est presque symétrique : on la symétrise et on itère vers ses directions principales.
for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) near[a * n + b] = near[b * n + a] = (near[a * n + b]! + near[b * n + a]!) / 2;
const times = (q: Float64Array) => {
  const y = new Float64Array(n * K);
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    const v = near[a * n + b]!;
    if (v) for (let d = 0; d < K; d++) y[a * K + d]! += v * q[b * K + d]!;
  }
  return y;
};
let q = orth(Float64Array.from({ length: n * K }, () => rnd() - 0.5));
for (let it = 0; it < 9; it++) q = orth(times(q));
const image = times(q);
const strength = Array.from({ length: K }, (_, d) => {
  let s = 0;
  for (let i = 0; i < n; i++) s += q[i * K + d]! * image[i * K + d]!;
  return { d, s };
}).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, DIMS);
const vectors = Array.from({ length: n }, (_, i) => {
  const v = strength.map(({ d, s }) => q[i * K + d]! * s ** POWER);
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
});
// La direction commune à tous n'apprend rien : on la retire pour étaler la carte.
const mean = vectors[0]!.map((_, d) => vectors.reduce((s, v) => s + v[d]!, 0) / n);
for (const v of vectors) {
  v.forEach((_, d) => (v[d]! -= mean[d]!));
  const norm = Math.hypot(...v) || 1;
  v.forEach((_, d) => (v[d]! /= norm));
}

/* ---------- Pays et style ---------- */

function spread(labels: string[], sources: string[], own: (id: string) => Iterable<string>, hidden: ReadonlySet<string>): Float64Array {
  const k = labels.length;
  const size = new Map(labels.map((l) => [l, 0]));
  for (const id of sources) if (!hidden.has(id)) for (const l of own(id)) size.set(l, size.get(l)! + 1);
  const y = new Float64Array(n * k);
  for (const id of sources) if (!hidden.has(id)) for (const l of own(id)) {
    y[index.get(id)! * k + labels.indexOf(l)] = 1 / Math.sqrt(size.get(l)!);
  }
  let f = y;
  for (let it = 0; it < 25; it++) {
    f = walk(f, k);
    for (let i = 0; i < f.length; i++) f[i] = 0.82 * f[i]! + 0.18 * y[i]!;
  }
  return f;
}
const best = (f: Float64Array, labels: string[], i: number) => {
  const row = labels.map((l, d) => ({ l, v: f[i * labels.length + d]! })).sort((a, b) => b.v - a.v);
  const sum = row.reduce((s, r) => s + r.v, 0) || 1;
  return { label: row[0]!.l, sure: row[0]!.v / sum, second: row[1]!.l };
};
const sceneIds = scenes.map((s) => s.id);
const styles = [...new Set([...seeds.values()].map((s) => s.style))];
/** Scène de chaque pays. Un pays absent d'ici n'a pas de scène dans le jeu. */
const SCENE: Record<string, string> = {
  gb: "uk", cg: "cd", dd: "de", lb: "eg", pt: "cv", pk: "in",
  ...Object.fromEntries(["pr", "co", "ar", "mx", "cu", "do", "ve", "cl", "pe", "ec", "uy", "pa"].map((c) => [c, "la"])),
};
const countries = JSON.parse(readFileSync("scripts/countries.json", "utf8")) as Record<string, string[]>;
/** Scènes certaines : classement à la main, complété par les nationalités. Vide : pays connu, mais sans scène. */
const certain = new Map<string, string[]>();
for (const id of ids) {
  const public_ = countries[id]?.map((c) => SCENE[c] ?? c).filter((c) => sceneIds.includes(c));
  const hand = seeds.get(id)?.scenes;
  // Le Québec n'est pas un pays pour Wikidata : le classement à la main l'emporte sur « Canada ».
  if (hand) certain.set(id, [...new Set([...hand, ...(public_ ?? []).filter((c) => !(c === "ca" && hand.has("qc")))])]);
  else if (public_) certain.set(id, [...new Set(public_)]);
}
const placed = [...certain].filter(([, s]) => s.length).map(([id]) => id);
const sceneOf = (id: string) => certain.get(id)!;
const styleOf = (id: string) => [seeds.get(id)!.style];

// Contrôle : on cache un artiste classé sur cinq et on vérifie qu'il est bien retrouvé.
const bySure = new Map<number, [number, number]>();
let okScene = 0, okStyle = 0, tested = 0, testedScene = 0;
for (let fold = 0; fold < 5; fold++) {
  const hidden = new Set([...seeds.keys()].filter((_, i) => i % 5 === fold));
  const hiddenScene = new Set(placed.filter((_, i) => i % 5 === fold));
  const fs = spread(sceneIds, placed, sceneOf, hiddenScene), ft = spread(styles, [...seeds.keys()], styleOf, hidden);
  for (const id of hiddenScene) {
    testedScene++;
    const s = best(fs, sceneIds, index.get(id)!), ok = sceneOf(id).includes(s.label);
    if (ok) okScene++;
    const b = bySure.get(Math.floor(s.sure * 5)) ?? [0, 0];
    bySure.set(Math.floor(s.sure * 5), [b[0] + Number(ok), b[1] + 1]);
  }
  for (const id of hidden) {
    tested++;
    if (seeds.get(id)!.style === best(ft, styles, index.get(id)!).label) okStyle++;
  }
}
console.log(`Artistes cachés puis retrouvés : pays ${Math.round(100 * okScene / testedScene)} %, style ${Math.round(100 * okStyle / tested)} % (${testedScene} et ${tested} artistes)`);

console.log("Pays juste selon la certitude :", [...bySure].sort((a, b) => a[0] - b[0]).map(([k, [ok, all]]) => `${k * 20}-${k * 20 + 20} % : ${ok}/${all}`).join(", "));
const fScene = spread(sceneIds, placed, sceneOf, new Set()), fStyle = spread(styles, [...seeds.keys()], styleOf, new Set());
/** Scènes à enregistrer, la plus représentative d'abord, et certitude. */
function home(id: string, i: number): [string, number] {
  const guess = best(fScene, sceneIds, i), known = certain.get(id);
  if (!known) return [guess.label, guess.sure];
  if (!known.length) return [guess.label, 0];
  if (seeds.has(id)) return [known.join("+"), 1];
  const score = (s: string) => fScene[i * sceneIds.length + sceneIds.indexOf(s)]!;
  const own = known.map((s) => (s === "ca" && score("qc") > score("ca") ? "qc" : s));
  return [own.sort((a, b) => score(b) - score(a)).join("+"), 1];
}
const bytes = new Int8Array(n * DIMS);
vectors.forEach((v, i) => v.forEach((x, d) => (bytes[i * DIMS + d] = Math.max(-127, Math.min(127, Math.round(x * 180))))));
const list = ids.map((id, i) => {
  const s = seeds.get(id), [scene, sure] = home(id, i), b = best(fStyle, styles, i);
  // [identifiant, nom, fans, pays, style, certitude du pays]
  return [id, s?.name ?? raw.artists[id]!.name, Math.round(raw.artists[id]?.fans ?? 5000), scene, s?.style ?? b.label, Math.round(sure * 100)];
});
const out = option("vers", full ? "shared/artists.json" : "scripts/.cache/model.json");
writeFileSync(out, `{"dims":${DIMS},"vectors":"${Buffer.from(bytes.buffer).toString("base64")}","artists":[\n${list.map((l) => JSON.stringify(l)).join(",\n")}\n]}\n`);
console.log(`${out} écrit`);
