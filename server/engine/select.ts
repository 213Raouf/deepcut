import type { BlendRule } from "../../shared/types";
import { compact } from "../../shared/text";
import { sharedArtists, type PoolTrack } from "./track";

export type Rng = () => number;

export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** Une file de morceaux par joueur, ordonnée selon la règle de fusion. */
export function buildQueues(
  pool: PoolTrack[], owners: string[], rule: BlendRule, played: ReadonlySet<string>, rng: Rng,
): Map<string, PoolTrack[]> {
  const common = rule === "common" ? sharedArtists(pool) : null;
  const weight = (p: PoolTrack): number => {
    let w = rng();
    if (common) {
      if (p.owners.length >= 2) w -= 4;
      else if (p.track.artists.some((a) => common.has(compact(a)))) w -= 2;
    }
    // Absent des catalogues : obscur. Pas encore vérifié : on ne sait pas, donc au milieu.
    // Un léger aléa évite de rejouer toujours les mêmes raretés.
    if (rule === "niche") w = (p.track.popularity ?? (p.track.checked ? 0 : 50)) + rng() * 12;
    // Les morceaux déjà joués dans ce salon passent en dernier.
    return played.has(p.track.id) ? w + 1000 : w;
  };
  const weighted = pool.map((p) => ({ p, w: weight(p) })).sort((a, b) => a.w - b.w);
  return new Map(
    owners.map((o) => [o, weighted.filter(({ p }) => p.owners.includes(o)).map(({ p }) => p)]),
  );
}

/**
 * Tire `count` morceaux jouables en servant chaque joueur à tour de rôle. Un morceau
 * injouable est remplacé par le suivant du même joueur, ce qui préserve l'équilibre.
 */
export async function pickRounds(
  pool: PoolTrack[],
  opts: {
    owners: string[]; rule: BlendRule; count: number; played: ReadonlySet<string>; rng: Rng;
    playable: (p: PoolTrack) => Promise<boolean>;
    onProgress?: (done: number) => void;
  },
): Promise<PoolTrack[]> {
  const order = shuffle(opts.owners, opts.rng);
  const queues = buildQueues(pool, order, opts.rule, opts.played, opts.rng);
  const used = new Set<string>();
  const picked: PoolTrack[] = [];

  while (picked.length < opts.count) {
    let advanced = false;
    for (const owner of order) {
      if (picked.length >= opts.count) break;
      const queue = queues.get(owner)!;
      while (queue.length) {
        const next = queue.shift()!;
        if (used.has(next.track.id)) continue;
        used.add(next.track.id);
        if (!(await opts.playable(next))) continue;
        picked.push(next);
        opts.onProgress?.(picked.length);
        advanced = true;
        break;
      }
    }
    if (!advanced) break;
  }
  return shuffle(picked, opts.rng);
}

/** Propositions du QCM : la bonne réponse et jusqu'à trois leurres plausibles. */
export function pickDecoys(answer: PoolTrack, pool: PoolTrack[], rng: Rng, count = 3): PoolTrack[] {
  const seen = new Set([compact(answer.track.title)]);
  const sameOwner = (p: PoolTrack) => p.owners.some((o) => answer.owners.includes(o));
  const candidates = shuffle(pool.filter((p) => p !== answer), rng);
  candidates.sort((a, b) => Number(sameOwner(b)) - Number(sameOwner(a)));
  const out: PoolTrack[] = [];
  for (const c of candidates) {
    const key = compact(c.track.title);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
    if (out.length === count) break;
  }
  return out;
}
