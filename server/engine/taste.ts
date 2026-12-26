import { atlas as MAP, SCENES, sceneLabel, type Atlas } from "./atlas";
import type { Rng } from "./select";

export { SCENES, sceneLabel };

/** Un artiste proposable. */
export interface Candidate {
  id: string;
  name: string;
  scene: string;
  style: string;
  /** Artistes aimés dont il est proche. */
  near: string[];
  /** Artiste absent de la carte : les voisins qui permettent de l'y situer à nouveau. */
  around?: string[];
}
/** `liked: null` : ne connaît pas. Ce n'est pas un refus, mais l'artiste était trop pointu. */
export interface Swipe { artist: Candidate; liked: boolean | null; }

/** Profil musical d'une session. Les scènes choisies ne sont jamais montrées aux autres joueurs. */
export interface Taste {
  scenes: string[];
  swipes: Swipe[];
}
export const emptyTaste = (scenes: string[] = []): Taste => ({ scenes, swipes: [] });
export const liked = (t: Taste) => t.swipes.filter((s) => s.liked).map((s) => s.artist);
export const MIN_LIKES = 5;

/**
 * Réglages, choisis par mesure (scripts/evaluate.ts) et non à l'intuition.
 */
export const TUNING = {
  /** Distance à laquelle un avis cesse d'en dire long sur un autre artiste. */
  reach: 0.4,
  noise: 0.25,
  home: 0.08,
  dislike: -0.7,
  unknown: -0.12,
  /** Curiosité : poids donné à l'incertitude, au début puis une fois le profil installé. */
  curiosity: [0.9, 0.35] as [number, number],
  fame: 0.7,
  repeat: 0.55,
  balance: 0.9,
  /** Une carte sur `probe` part là où le doute est le plus grand, pour trouver ses autres univers. */
  probe: 4,
  probeDoubt: 1.6,
  /** Une sonde s'éloigne de tout ce qui a déjà été montré : c'est ce qui fait découvrir un second univers.
   *  Première valeur dans les pays choisis, seconde partout ailleurs. */
  probeFar: [0.7, 3] as [number, number],
  /** Un coup de cœur isolé mérite au moins ce nombre de cartes voisines avant qu'on juge l'univers. */
  follow: 4,
};
type Tuning = typeof TUNING;
const MAX_OPINIONS = 140;

/** Ce que l'on croit des goûts d'un joueur : pour chaque artiste, une estimation et un doute. */
export class Mind {
  private seen: { i: number; y: number; noise: number }[] = [];
  private inverse: Float64Array;
  private weights: Float64Array;
  private home: Set<string>;
  readonly likes: number[] = [];

  constructor(readonly taste: Taste, readonly map: Atlas = MAP, private k: Tuning = TUNING) {
    this.home = new Set(taste.scenes);
    for (const { artist, liked } of taste.swipes) {
      const i = map.index(artist.id);
      if (i === undefined) continue;
      if (liked) this.likes.push(i);
      this.seen.push({ i, y: liked ? 1 : liked === false ? k.dislike : k.unknown, noise: liked === null ? 1.2 : k.noise });
    }
    this.seen = this.seen.slice(-MAX_OPINIONS);
    const n = this.seen.length;
    const m = new Float64Array(n * n);
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      m[a * n + b] = this.kernel(this.seen[a]!.i, this.seen[b]!.i) + (a === b ? this.seen[a]!.noise : 0);
    }
    this.inverse = invert(m, n);
    this.weights = new Float64Array(n);
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      this.weights[a]! += this.inverse[a * n + b]! * (this.seen[b]!.y - this.prior(this.seen[b]!.i));
    }
  }
  private kernel = (a: number, b: number) => Math.exp((this.map.sim(a, b) - 1) / this.k.reach);

  /** Avant tout avis : un léger avantage aux pays choisis. */
  private prior(i: number): number {
    if (!this.home.size) return 0;
    const a = this.map.artists[i]!;
    return a.scenes.some((s) => this.home.has(s)) ? this.k.home * a.sure ** 0.5 : -this.k.home * a.sure;
  }
  isHome = (i: number) => !this.home.size || this.map.artists[i]!.scenes.some((s) => this.home.has(s));

  /** Estimation, de -1 (n'aime pas) à 1 (aime). */
  guess(i: number): number {
    let s = this.prior(i);
    for (let a = 0; a < this.seen.length; a++) s += this.weights[a]! * this.kernel(i, this.seen[a]!.i);
    return s;
  }
  /** Doute, de 0 (sûr) à 1 (aucune idée). */
  doubt(i: number): number {
    const n = this.seen.length;
    const k = this.seen.map((o) => this.kernel(i, o.i));
    let used = 0;
    for (let a = 0; a < n; a++) {
      if (k[a]! < 1e-3) continue;
      let s = 0;
      for (let b = 0; b < n; b++) s += this.inverse[a * n + b]! * k[b]!;
      used += k[a]! * s;
    }
    return Math.sqrt(Math.max(0, 1 - used));
  }
  /** À quel point le joueur a déjà creusé autour de cet artiste. */
  depth = (i: number) => this.likes.reduce((s, l) => s + this.kernel(i, l), 0);

  private profile?: Float64Array;
  /** Estimations sur toute la carte, sans les pays choisis : seuls les avis comptent. */
  get all(): Float64Array {
    if (!this.profile) {
      this.profile = new Float64Array(this.map.size);
      for (let i = 0; i < this.map.size; i++) this.profile[i] = this.guess(i) - this.prior(i);
    }
    return this.profile;
  }
}

/** Inverse d'une matrice symétrique définie positive (Cholesky). */
function invert(m: Float64Array, n: number): Float64Array {
  const l = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = m[i * n + j]!;
    for (let k = 0; k < j; k++) s -= l[i * n + k]! * l[j * n + k]!;
    l[i * n + j] = i === j ? Math.sqrt(Math.max(s, 1e-9)) : s / l[j * n + j]!;
  }
  const out = new Float64Array(n * n);
  const x = new Float64Array(n);
  for (let c = 0; c < n; c++) {
    x.fill(0);
    for (let i = c; i < n; i++) {
      let s = i === c ? 1 : 0;
      for (let k = c; k < i; k++) s -= l[i * n + k]! * x[k]!;
      x[i] = s / l[i * n + i]!;
    }
    for (let i = n - 1; i >= 0; i--) {
      let s = x[i]!;
      for (let k = i + 1; k < n; k++) s -= l[k * n + i]! * x[k]!;
      x[i] = s / l[i * n + i]!;
    }
    for (let i = 0; i < n; i++) out[i * n + c] = x[i]!;
  }
  return out;
}

/** Au-delà de cette proximité, deux artistes partagent clairement leur public. */
const CLOSE = 0.75;

export type Why = "near" | "scene" | "explore";

function candidate(mind: Mind, i: number): Candidate {
  const a = mind.map.artists[i]!;
  const near = mind.likes.map((l) => ({ l, s: mind.map.sim(i, l) })).filter((x) => x.s > 0.5)
    .sort((x, y) => y.s - x.s).slice(0, 2).map((x) => mind.map.artists[x.l]!.id);
  const scene = a.scenes.find((s) => mind.taste.scenes.includes(s)) ?? a.scenes[0]!;
  return { id: a.id, name: a.name, scene, style: a.style, near };
}

/**
 * Choisit la prochaine carte. Quatre forces s'équilibrent :
 *  - ce que le joueur devrait aimer ;
 *  - ce sur quoi on doute encore, pour ne pas s'enfermer ;
 *  - la part de chacun de ses univers, pour qu'aucun n'écrase les autres ;
 *  - la notoriété, forte au départ et de moins en moins là où il a déjà creusé.
 */
export function nextCandidate(
  t: Taste, pending: readonly string[], rng: Rng, map: Atlas = MAP, k: Tuning = TUNING,
): { artist: Candidate; why: Why } | null {
  const mind = new Mind(t, map, k);
  const seen = new Set([...pending, ...t.swipes.map((s) => s.artist.id)]);
  const step = seen.size;
  const settled = Math.min(1, mind.likes.length / 12);
  const known = [...seen].flatMap((id) => map.index(id) ?? []);
  // Le coup de cœur le plus récent encore isolé : une carte sur deux creuse autour de lui.
  const alone = step >= 6 && step % 2 === 1
    ? mind.likes.findLast((l) => known.filter((s) => s !== l && map.sim(s, l) > CLOSE).length < k.follow
      && map.around(l, 1, (i) => i < map.size && !seen.has(map.artists[i]!.id))[0]!.s > CLOSE) : undefined;
  const probing = alone === undefined && k.probe > 0 && step >= 6 && step % k.probe === 0;
  // Pour commencer, chaque pays choisi passe à tour de rôle, le moins montré d'abord.
  const tour = t.scenes.length && step < Math.min(12, Math.max(6, t.scenes.length))
    ? t.scenes.map((id) => ({ id, n: known.filter((i) => map.artists[i]!.scenes.includes(id)).length })).sort((a, b) => a.n - b.n)[0]!.id : null;
  // Une sonde sur deux reste dans les pays choisis : aucun ne doit disparaître après deux refus.
  const homeProbe = probing && t.scenes.length > 0 && (step / k.probe) % 2 === 0;
  const curiosity = probing ? k.probeDoubt : k.curiosity[0] + (k.curiosity[1] - k.curiosity[0]) * settled;

  // Univers des dernières cartes : on s'éloigne de ce qui vient d'être montré, surtout si c'était un non.
  const recent = [...t.swipes.slice(-6).map((s) => ({ id: s.artist.id, w: s.liked ? 0.6 : 1 })), ...pending.map((id) => ({ id, w: 1 }))]
    .flatMap(({ id, w }) => (map.index(id) === undefined ? [] : [{ i: map.index(id)!, w }]));

  // Part de chaque univers aimé (pays + style) face à sa part dans les dernières cartes.
  const universe = (i: number) => `${map.artists[i]!.scenes[0]}:${map.artists[i]!.style}`;
  const count = (l: number[]) => l.reduce((m, i) => m.set(universe(i), (m.get(universe(i)) ?? 0) + 1), new Map<string, number>());
  const lastShown = t.swipes.slice(-12).flatMap((s) => map.index(s.artist.id) ?? []).concat(pending.flatMap((id) => map.index(id) ?? []));
  const shownPart = count(lastShown), likedPart = count(mind.likes);
  const balance = (i: number) => {
    if (lastShown.length < 4 || !k.balance) return 0;
    const u = universe(i);
    const target = 0.3 / 4 + 0.7 * Math.sqrt((likedPart.get(u) ?? 0) / Math.max(1, mind.likes.length)) * 0.6;
    return Math.max(0, (shownPart.get(u) ?? 0) / lastShown.length - target);
  };

  // Une sonde part loin de tout ce qui a été montré, quel que soit le pays : le raï est loin du rap algérien.
  const familiar = (i: number) => (probing ? k.probeFar[homeProbe ? 0 : 1] * known.reduce((m, s) => Math.max(m, map.sim(i, s)), 0) : 0);

  const first: { i: number; s: number; mean: number }[] = [];
  for (let i = 0; i < map.size; i++) {
    const a = map.artists[i]!;
    if (seen.has(a.id) || (tour && !(a.sure >= 0.6 && a.scenes.includes(tour))) || (alone !== undefined && map.sim(i, alone) < CLOSE)) continue;
    const mean = mind.guess(i);
    // Tant qu'il n'a rien aimé par là, on montre des noms connus : un inconnu n'apprend rien.
    const fame = k.fame * (a.fame - 1) * 2 * Math.exp(-mind.depth(i) / 2.5);
    first.push({ i, mean, s: (probing ? 0.5 * mean - familiar(i) + (homeProbe && mind.isHome(i) ? 0.6 : 0) : mean) + fame + (a.sure < 0.25 ? -0.1 : 0) });
  }
  // Le doute coûte plus cher à calculer : on le réserve aux mieux placés et à un échantillon du reste.
  first.sort((x, y) => y.s - x.s);
  const short = first.filter((_, r) => r < 260 || (r < 1600 && rng() < 0.12));
  let top: { i: number; s: number; mean: number; doubt: number } | null = null;
  for (const c of short) {
    const doubt = mind.doubt(c.i);
    let s = c.s + curiosity * doubt - k.balance * balance(c.i) + rng() * 0.08;
    if (alone === undefined) s -= k.repeat * recent.reduce((m, r) => Math.max(m, r.w * Math.max(0, map.sim(c.i, r.i))), 0);
    if (!top || s > top.s) top = { ...c, s, doubt };
  }
  // Pays épuisé pendant le tour : on reprend sans cette contrainte.
  if (!top) return tour ? nextCandidate({ ...t, scenes: [] }, pending, rng, map, k) : null;
  const artist = candidate(mind, top.i);
  const why: Why = artist.near.length ? "near" : mind.isHome(top.i) && (t.scenes.length || step < 6) ? "scene" : "explore";
  return { artist, why };
}

/* ---------- L'arbre : une base variée, puis des branches ---------- */

/** Premiers artistes proposés : connus, et aussi différents que possible les uns des autres. */
export function treeRoots(t: Taste, hidden: ReadonlySet<string>, count: number, rng: Rng, map: Atlas = MAP): Candidate[] {
  const mind = new Mind(t, map);
  const home = t.scenes.length ? t.scenes : [];
  const picked: number[] = [];
  const perScene = new Map<string, number>();
  const pool = map.artists.slice(0, map.size).flatMap((a, i) => (!hidden.has(a.id) && a.sure >= 0.3 && a.fame > 0.55 ? [i] : []));
  while (picked.length < count) {
    let top = -1, score = -Infinity;
    for (const i of pool) {
      if (picked.includes(i)) continue;
      const a = map.artists[i]!;
      const mine = a.sure >= 0.6 ? a.scenes.find((s) => home.includes(s)) : undefined;
      // Une place sur cinq reste ouverte sur l'extérieur, même quand des pays sont choisis.
      const wantsOutside = home.length > 0 && picked.length % 5 === 4;
      const place = !home.length ? 0 : wantsOutside ? (mine ? -1 : 0.3) : mine ? 0.6 : -1;
      const crowd = perScene.get(mine ?? a.scenes[0]!) ?? 0;
      const close = picked.reduce((m, p) => Math.max(m, map.sim(i, p)), 0);
      const s = 1.3 * a.fame + place + 0.5 * mind.guess(i) - 1.1 * close - 0.22 * crowd + rng() * 0.25;
      if (s > score) [top, score] = [i, s];
    }
    if (top < 0) break;
    const a = map.artists[top]!;
    const scene = a.scenes.find((s) => home.includes(s)) ?? a.scenes[0]!;
    perScene.set(scene, (perScene.get(scene) ?? 0) + 1);
    picked.push(top);
  }
  return picked.map((i) => candidate(mind, i));
}

/**
 * Ouvre une branche sous un artiste choisi : proches de lui, mais différents entre eux.
 * Deux dans la même veine, un plus pointu, un qui fait le pont vers un univers voisin.
 */
export function treeBranch(t: Taste, parentId: string, hidden: ReadonlySet<string>, rng: Rng, map: Atlas = MAP): Candidate[] {
  const parent = map.index(parentId);
  if (parent === undefined) return [];
  const mind = new Mind(t, map);
  const p = map.artists[parent]!;
  const pool = map.around(parent, 90, (i) => !hidden.has(map.artists[i]!.id) && map.artists[i]!.fame > 0.12);
  // Une branche reste une branche : rien de nettement plus loin que les plus proches voisins.
  const floor = Math.max(0.3, 0.6 * (pool[3]?.s ?? 0));
  const picked: number[] = [];
  const roles = [
    (i: number, s: number) => s + 0.35 * map.artists[i]!.fame,
    (i: number, s: number) => 0.8 * s + 0.35 * map.artists[i]!.fame,
    // Le pont : encore proche, mais d'un autre style ou d'un autre pays.
    (i: number, s: number) => {
      const a = map.artists[i]!;
      const elsewhere = a.style !== p.style || !a.scenes.some((x) => p.scenes.includes(x));
      return (elsewhere ? 0.45 : 0) + 0.7 * s + 0.4 * a.fame;
    },
    // Le plus pointu.
    (i: number, s: number) => s + 0.4 * (1 - Math.abs(map.artists[i]!.fame - Math.max(0.3, p.fame - 0.3)) * 2),
  ];
  for (const role of roles) {
    let top = -1, score = -Infinity;
    for (const { i, s } of pool) {
      if (picked.includes(i) || s < floor) continue;
      const close = picked.reduce((m, x) => Math.max(m, map.sim(i, x)), 0);
      const v = role(i, s) - 0.75 * close + 0.25 * mind.guess(i) + rng() * 0.05;
      if (v > score) [top, score] = [i, v];
    }
    if (top >= 0) picked.push(top);
  }
  return picked.map((i) => candidate(mind, i));
}

/* ---------- Résumé et ressemblance ---------- */

export function topStyles(t: Taste): { style: string; share: number }[] {
  const likes = liked(t);
  const n = new Map<string, number>();
  for (const a of likes) n.set(a.style, (n.get(a.style) ?? 0) + 1);
  return [...n].map(([style, c]) => ({ style, share: c / likes.length })).sort((a, b) => b.share - a.share);
}

const minds = new WeakMap<Taste, { key: string; mind: Mind }>();
/** Le modèle d'un profil, recalculé seulement quand le profil change. */
export function mindOf(t: Taste): Mind {
  const last = t.swipes.at(-1);
  const key = `${t.swipes.length}:${last?.artist.id}:${last?.liked}`;
  const known = minds.get(t);
  if (known?.key === key) return known.mind;
  const mind = new Mind(t);
  minds.set(t, { key, mind });
  return mind;
}

/** Ressemblance de 0 à 1 : les deux joueurs aimeraient-ils les mêmes artistes, sur toute la carte ? */
export function affinity(a: Taste, b: Taste): number {
  if (!liked(a).length || !liked(b).length) return 0;
  return profileMatch(mindOf(a), mindOf(b));
}
export function profileMatch(a: Mind, b: Mind): number {
  const x = a.all, y = b.all;
  let dot = 0, nx = 0, ny = 0;
  for (let i = 0; i < x.length; i++) {
    // Les refus comptent peu : ne pas aimer la même chose rapproche à peine.
    const u = x[i]! > 0 ? x[i]! : x[i]! * 0.15, v = y[i]! > 0 ? y[i]! : y[i]! * 0.15;
    dot += u * v;
    nx += u * u;
    ny += v * v;
  }
  return dot > 0 ? Math.min(1, dot / Math.sqrt(nx * ny)) : 0;
}

export function commonArtists(a: Taste, b: Taste): string[] {
  const ids = new Set(liked(b).map((c) => c.id));
  return liked(a).filter((c) => ids.has(c.id)).map((c) => c.name);
}

/** Artistes du mode Mondial : célèbres chez eux, un par pays, et éloignés les uns des autres. */
export function worldSeeds(count: number, rng: Rng, map: Atlas = MAP): Candidate[] {
  const mind = new Mind(emptyTaste(), map);
  const picked: number[] = [];
  const pool = map.artists.slice(0, map.size).flatMap((a, i) => (a.sure === 1 && a.fame > 0.5 ? [i] : []));
  while (picked.length < count) {
    let top = -1, score = -Infinity;
    for (const i of pool) {
      if (picked.includes(i)) continue;
      const again = picked.filter((p) => map.artists[p]!.scenes[0] === map.artists[i]!.scenes[0]).length;
      const close = picked.reduce((m, p) => Math.max(m, map.sim(i, p)), 0);
      const s = map.artists[i]!.fame + rng() - 2 * again - 0.7 * close;
      if (s > score) [top, score] = [i, s];
    }
    if (top < 0) break;
    picked.push(top);
  }
  return picked.map((i) => candidate(mind, i));
}

/** Ordonne les artistes aimés par un joueur : d'abord ceux que ses adversaires devraient connaître aussi. */
export function commonGround(mine: Taste, others: readonly Taste[], rng: Rng): Candidate[] {
  const rivals = others.map(mindOf);
  const score = (c: Candidate) => {
    const i = MAP.index(c.id);
    if (!rivals.length || i === undefined) return rng() * 0.6;
    const shared = others.filter((o) => liked(o).some((x) => x.id === c.id)).length / others.length;
    // C'est l'adversaire le moins concerné qui compte : personne ne doit être perdu.
    return shared + 0.8 * Math.min(...rivals.map((r) => r.guess(i))) + rng() * 0.6;
  };
  return liked(mine).map((c) => ({ c, s: score(c) })).sort((a, b) => b.s - a.s).map((x) => x.c);
}
