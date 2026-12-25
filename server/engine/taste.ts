import scenesJson from "../../shared/scenes.json";
import type { Rng } from "./select";
import { shuffle } from "./select";

export interface Scene { id: string; label: string; artists: { id: string; name: string; style: string }[] }
export const SCENES = scenesJson as Scene[];
export const sceneLabel = (id: string) => SCENES.find((s) => s.id === id)?.label ?? id;

/** Un artiste proposable. Scène et style d'un artiste proche sont hérités de celui qui y mène. */
export interface Candidate {
  id: string;
  name: string;
  scene: string;
  style: string;
  /** Artistes aimés dont il est proche, selon Deezer. */
  near: string[];
}
export interface Swipe { artist: Candidate; liked: boolean }

/** Profil musical d'une session. Les scènes choisies ne sont jamais montrées aux autres joueurs. */
export interface Taste {
  scenes: string[];
  swipes: Swipe[];
  /** Artistes proches des artistes aimés, par identifiant de l'artiste aimé. */
  related: Record<string, { id: string; name: string }[]>;
}
export const emptyTaste = (scenes: string[] = []): Taste => ({ scenes, swipes: [], related: {} });
export const liked = (t: Taste) => t.swipes.filter((s) => s.liked).map((s) => s.artist);
export const MIN_LIKES = 5;

const SEEDS: Candidate[] = SCENES.flatMap((s) =>
  s.artists.map((a) => ({ id: a.id, name: a.name, scene: s.id, style: a.style, near: [] })));

const SEED_BY_ID = new Map([...SEEDS].reverse().map((c) => [c.id, c]));

type Tally = Map<string, { yes: number; no: number }>;
function tally(t: Taste, key: (c: Candidate) => string): Tally {
  const out: Tally = new Map();
  for (const { artist, liked } of t.swipes) {
    const e = out.get(key(artist)) ?? { yes: 0, no: 0 };
    if (liked) e.yes++;
    else e.no++;
    out.set(key(artist), e);
  }
  return out;
}
/** Part de « oui » attendue : 50 % sans information, puis de plus en plus sûre à chaque réponse. */
const rate = (tl: Tally, key: string) => {
  const e = tl.get(key);
  return e ? (e.yes + 1) / (e.yes + e.no + 2) : 0.5;
};
const seenCount = (tl: Tally, key: string) => {
  const e = tl.get(key);
  return e ? e.yes + e.no : 0;
};

export type Why = "near" | "scene" | "explore";

/** Premières cartes : un tour des scènes choisies, avant de commencer à cibler. */
const WARM_UP = 6;
/** Ensuite, sur cinq cartes : deux proches de ce qu'il aime, deux de ses scènes, une surprise. */
const RHYTHM: Why[] = ["near", "scene", "near", "explore", "scene"];

/** Choisit la prochaine carte. `pending` : cartes déjà envoyées mais pas encore jugées. */
export function nextCandidate(t: Taste, pending: readonly string[], rng: Rng): { artist: Candidate; why: Why } | null {
  const seen = new Set([...pending, ...t.swipes.map((s) => s.artist.id)]);
  const step = t.swipes.length + pending.length;
  const home = t.scenes.length ? new Set(t.scenes) : new Set(SCENES.map((s) => s.id));
  const byScene = tally(t, (c) => c.scene);
  const byStyle = tally(t, (c) => c.style);
  const byPair = tally(t, (c) => `${c.scene}:${c.style}`);
  /** Affinité : la paire « rap français » pèse plus que « rap » ou « France » pris séparément. */
  const appeal = (c: Candidate) =>
    0.5 * rate(byPair, `${c.scene}:${c.style}`) + 0.3 * rate(byStyle, c.style) + 0.2 * rate(byScene, c.scene);

  const best = (list: Candidate[], score: (c: Candidate) => number) =>
    list.filter((c) => !seen.has(c.id)).map((c) => ({ c, s: score(c) + rng() * 0.2 }))
      .sort((a, b) => b.s - a.s)[0]?.c;

  const pickers: Record<Why, () => Candidate | undefined> = {
    near: () => {
      const found = new Map<string, Candidate>();
      for (const parent of liked(t)) {
        for (const r of t.related[parent.id] ?? []) {
          const known = found.get(r.id);
          if (known) known.near.push(parent.id);
          else {
            // Un artiste du catalogue garde sa vraie scène ; sinon il prend celle dont il est proche.
            const { scene, style } = SEED_BY_ID.get(r.id) ?? parent;
            found.set(r.id, { ...r, scene, style, near: [parent.id] });
          }
        }
      }
      // Proche de plusieurs artistes aimés : quasi sûr de plaire.
      return best([...found.values()], (c) => appeal(c) + 0.25 * Math.min(3, c.near.length - 1));
    },
    scene: () => best(SEEDS.filter((c) => home.has(c.scene)), (c) => {
      const pendingHere = pending.filter((id) => SEEDS.find((s) => s.id === id)?.scene === c.scene).length;
      if (step < WARM_UP) return -(seenCount(byScene, c.scene) + pendingHere) - 0.5 * seenCount(byStyle, c.style);
      return appeal(c);
    }),
    // Ce qu'on connaît le moins de lui, y compris hors de ses scènes, sauf ce qu'il rejette déjà.
    explore: () => best(SEEDS, (c) =>
      1 / (1 + seenCount(byPair, `${c.scene}:${c.style}`)) + 1.5 * Math.min(0.5, rate(byStyle, c.style))
      + (home.has(c.scene) ? 0.15 : 0)),
  };
  const first: Why = step < WARM_UP ? "scene" : RHYTHM[(step - WARM_UP) % RHYTHM.length]!;
  for (const why of [first, "near", "scene", "explore"] as Why[]) {
    const artist = pickers[why]();
    if (artist) return { artist, why };
  }
  return null;
}

/* ---------- Résumé et ressemblance ---------- */

export function topStyles(t: Taste): { style: string; share: number }[] {
  const likes = liked(t);
  const n = new Map<string, number>();
  for (const a of likes) n.set(a.style, (n.get(a.style) ?? 0) + 1);
  return [...n].map(([style, c]) => ({ style, share: c / likes.length })).sort((a, b) => b.share - a.share);
}

function cosine(a: Candidate[], b: Candidate[], key: (c: Candidate) => string): number {
  const count = (l: Candidate[]) => l.reduce((m, c) => m.set(key(c), (m.get(key(c)) ?? 0) + 1), new Map<string, number>());
  const x = count(a), y = count(b);
  let dot = 0;
  for (const [k, v] of x) dot += v * (y.get(k) ?? 0);
  const norm = (m: Map<string, number>) => Math.sqrt([...m.values()].reduce((s, v) => s + v * v, 0));
  return dot ? dot / (norm(x) * norm(y)) : 0;
}

/**
 * Ressemblance de 0 à 1 : artistes communs ou voisins, puis scènes et styles aimés.
 * Sur des centaines d'artistes possibles, en partager un tiers est déjà le maximum attendu.
 */
export function affinity(a: Taste, b: Taste): number {
  const la = liked(a), lb = liked(b);
  if (!la.length || !lb.length) return 0;
  const reach = (from: Candidate[], to: Candidate[], t: Taste) => {
    const direct = new Set(to.map((c) => c.id));
    const around = new Set(to.flatMap((c) => (t.related[c.id] ?? []).map((r) => r.id)));
    return from.reduce((s, c) => s + (direct.has(c.id) ? 1 : around.has(c.id) ? 0.6 : 0), 0) / from.length;
  };
  const artists = Math.min(1, 3 * (reach(la, lb, b) + reach(lb, la, a)) / 2);
  return 0.35 * artists + 0.25 * cosine(la, lb, (c) => `${c.scene}:${c.style}`)
    + 0.2 * cosine(la, lb, (c) => c.scene) + 0.2 * cosine(la, lb, (c) => c.style);
}

export function commonArtists(a: Taste, b: Taste): string[] {
  const ids = new Set(liked(b).map((c) => c.id));
  return liked(a).filter((c) => ids.has(c.id)).map((c) => c.name);
}

/** Artistes de départ d'une partie mondiale : une scène différente à chaque fois. */
export const worldSeeds = (count: number, rng: Rng): Candidate[] =>
  shuffle(SCENES, rng).slice(0, count).map((s) => SEEDS.filter((c) => c.scene === s.id)[Math.floor(rng() * s.artists.length)]!);
