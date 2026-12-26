/**
 * Mesure la qualité des propositions sur des playlists que la carte n'a jamais vues (une sur cinq).
 *  A. Deviner : on donne 8 artistes d'une playlist, retrouve-t-on les autres ?
 *  B. Swiper : un auditeur fictif réunit deux ou trois playlists très différentes. En 40 cartes,
 *     combien lui plaisent, et combien de ses univers sont trouvés ?
 * L'auditeur aime un artiste s'il est dans ses playlists, ou réuni à au moins deux de ses artistes
 * dans d'autres playlists mises de côté. La carte n'intervient jamais dans ce jugement.
 * Usage : npx tsx scripts/build-model.ts && npx tsx scripts/evaluate.ts [--reglages]
 */
import { existsSync, readFileSync } from "node:fs";
import { Atlas } from "../server/engine/atlas";
import { Mind, nextCandidate, treeBranch, treeRoots, TUNING, type Candidate, type Taste } from "../server/engine/taste";

const PART = Number(process.argv.find((a) => a.startsWith("--lot="))?.slice(6) ?? 0);
const map = new Atlas(JSON.parse(readFileSync(process.argv.find((a) => a.startsWith("--carte="))?.slice(8) ?? "scripts/.cache/model.json", "utf8")));
const raw = JSON.parse(readFileSync("scripts/.cache/raw.json", "utf8")) as {
  artists: Record<string, { name: string }>; related: Record<string, string[]>; playlists: Record<string, { artists: string[] }>;
};
const heldOut = (id: string) => [...id].reduce((h, c) => (h * 33 + c.charCodeAt(0)) % 1009, 5) % 5 === PART;
const unseen = Object.entries(raw.playlists).filter(([id]) => heldOut(id)).map(([, p]) => p.artists)
  .map((whole) => ({ whole, known: whole.filter((a) => map.index(a) !== undefined) })).filter((l) => l.known.length >= 12);
const lists = unseen.map((l) => l.known);
/** Listes entières : un artiste hors de la carte, proposé par l'ancien moteur, doit pouvoir plaire. */
const whole = unseen.map((l) => l.whole);
const seeded = (seed: number) => () => ((seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647);
const avg = (l: number[]) => l.reduce((s, x) => s + x, 0) / Math.max(1, l.length);
const pct = (x: number) => `${(100 * x).toFixed(0)} %`;
const cand = (id: string): Candidate => {
  const a = map.artists[map.index(id)!]!;
  return { id, name: a.name, scene: a.scenes[0]!, style: a.style, near: [] };
};
if (process.argv.includes("--deviner")) {
  const near = avg(Array.from({ length: 300 }, (_, k) => map.around((k * 37) % map.size, 10, (i) => i < map.size)[9]!.s));
  console.log(process.argv.at(-1), "| 10e voisin", near.toFixed(2), "|", guessing((l) => {
    const m = new Mind({ scenes: [], swipes: l.map((id) => ({ artist: cand(id), liked: true })) }, map);
    return (i) => m.guess(i);
  }));
  process.exit();
}
console.log(`${map.size} artistes, ${lists.length} playlists jamais vues`);

/* ---------- A. Deviner la suite ---------- */

function guessing(rank: (likes: string[]) => (i: number) => number) {
  const rng = seeded(11);
  const hits: number[] = [], aucs: number[] = [];
  for (const l of lists) {
    const s = [...l].sort(() => rng() - 0.5);
    const given = s.slice(0, 8), rest = new Set(s.slice(8).map((id) => map.index(id)!));
    const score = rank(given), skip = new Set(given.map((id) => map.index(id)!));
    const order = map.artists.map((_, i) => ({ i, s: score(i) })).filter((x) => !skip.has(x.i)).sort((a, b) => b.s - a.s);
    hits.push(order.slice(0, 50).filter((x) => rest.has(x.i)).length / Math.min(50, rest.size));
    let below = 0;
    order.forEach((x, r) => { if (rest.has(x.i)) below += r; });
    aucs.push(1 - (below - (rest.size * (rest.size - 1)) / 2) / (rest.size * (order.length - rest.size)));
  }
  return `retrouvés dans les 50 premiers ${pct(avg(hits))}, bien classés ${pct(avg(aucs))}`;
}

/* ---------- B. Swiper ---------- */

const together = new Map<string, Set<number>>();
whole.forEach((l, n) => l.forEach((id) => together.set(id, (together.get(id) ?? new Set()).add(n))));

interface Listener { worlds: Set<string>[]; scenes: string[]; likes: (id: string) => boolean }
function listeners(count: number): Listener[] {
  const rng = seeded(5);
  const out: Listener[] = [];
  const center = (l: string[]) => l.map((id) => map.index(id)!);
  while (out.length < count) {
    const k = 2 + Math.floor(rng() * 2);
    const own: number[] = [];
    for (let tries = 0; own.length < k && tries < 200; tries++) {
      const n = Math.floor(rng() * lists.length);
      // Des playlists vraiment différentes : aucun artiste en commun.
      if (own.every((o) => o !== n && !lists[o]!.some((id) => lists[n]!.includes(id)))) own.push(n);
    }
    if (own.length < k) continue;
    const mine = new Set(own.flatMap((n) => whole[n]!));
    const cache = new Map<string, boolean>();
    const count = new Map<string, number>();
    for (const n of own) {
      const tally = new Map<string, number>();
      for (const i of center(lists[n]!)) for (const s of map.artists[i]!.scenes) tally.set(s, (tally.get(s) ?? 0) + 1);
      for (const [s, c] of tally) count.set(s, (count.get(s) ?? 0) + c / lists[n]!.length);
    }
    out.push({
      worlds: own.map((n) => new Set(whole[n]!)),
      scenes: [...count].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([s]) => s),
      likes: (id) => {
        let v = cache.get(id);
        if (v === undefined) {
          const others = [...(together.get(id) ?? [])].filter((n) => !own.includes(n));
          const linked = new Set(others.flatMap((n) => whole[n]!.filter((x) => x !== id && mine.has(x))));
          cache.set(id, (v = mine.has(id) || linked.size >= 2));
        }
        return v;
      },
    });
  }
  return out;
}
type Next = (t: Taste, rng: () => number) => { id: string; name: string; candidate: Candidate } | null;
function swiping(people: Listener[], next: Next, after?: (t: Taste, id: string) => void) {
  const liked: number[] = [], late: number[] = [], found: number[] = [], share: number[] = [], drought: number[] = [], styles: number[] = [];
  let ms = 0;
  people.forEach((p, n) => {
    const rng = seeded(n + 3);
    const t = { scenes: p.scenes, swipes: [], related: {} } as Taste;
    const yes: string[] = [];
    let dry = 0, worst = 0, lateYes = 0;
    for (let c = 0; c < 40; c++) {
      const start = performance.now();
      const x = next(t, rng);
      ms += performance.now() - start;
      if (!x) break;
      const ok = p.likes(x.id);
      t.swipes.push({ artist: x.candidate, liked: ok });
      if (ok) { yes.push(x.id); after?.(t, x.id); dry = 0; if (c >= 20) lateYes++; }
      else worst = Math.max(worst, ++dry);
    }
    // Un univers est « trouvé » quand au moins trois artistes aimés en viennent ou y touchent.
    const touch = p.worlds.map((w) => yes.filter((id) => w.has(id) || [...(together.get(id) ?? [])]
      .some((l) => whole[l]!.filter((a) => w.has(a)).length >= 2)).length);
    liked.push(yes.length / 40);
    late.push(lateYes / 20);
    found.push(touch.filter((x) => x >= 3).length / p.worlds.length);
    share.push(Math.min(...touch) / Math.max(1, yes.length));
    drought.push(worst);
    styles.push(new Set(t.swipes.filter((s) => s.liked).map((s) => `${s.artist.scene}:${s.artist.style}`)).size);
  });
  return `cartes aimées ${pct(avg(liked))} (20 dernières ${pct(avg(late))}), univers trouvés ${pct(avg(found))}, `
    + `plus longue série de refus ${avg(drought).toFixed(1)}, univers aimés ${avg(styles).toFixed(1)}, part du plus petit ${pct(avg(share))}, ${(ms / people.length / 40).toFixed(1)} ms par carte`;
}

/**
 * Le vrai parcours : 12 artistes de base, une branche de quatre pour chacun des trois premiers choix,
 * puis des cartes à swiper. Tout artiste vu compte, qu'il soit choisi ou non.
 */
const journey = (k = TUNING): Next => {
  const state = new WeakMap<Taste, { show: Candidate[]; opened: number }>();
  const swipe = engine(k);
  return (t, rng) => {
    let s = state.get(t);
    if (!s) state.set(t, (s = { show: treeRoots(t, new Set(), 12, rng, map), opened: 0 }));
    const last = t.swipes.at(-1);
    if (last?.liked && s.opened < 3) {
      const hidden = new Set([...t.swipes.map((x) => x.artist.id), ...s.show.map((c) => c.id)]);
      s.show.push(...treeBranch(t, last.artist.id, hidden, rng, map));
      s.opened++;
    }
    const c = s.show.shift();
    return c ? { id: c.id, name: c.name, candidate: c } : swipe(t, rng);
  };
};
const engine = (k: typeof TUNING): Next => (t, rng) => {
  const r = nextCandidate(t, [], rng, map, k);
  return r && { id: r.artist.id, name: r.artist.name, candidate: r.artist };
};
const people = listeners(process.argv.includes("--reglages") || process.argv.includes("--essai") ? 100 : 150);
/** --essai '{"probe":5}' … : compare des réglages sur le parcours complet. */
const trial = process.argv.indexOf("--essai");

if (trial > 0) {
  for (const k of process.argv.slice(trial + 1)) console.log(k, swiping(people, journey({ ...TUNING, ...JSON.parse(k) })));
} else if (process.argv.includes("--reglages")) {
  // Un réglage à la fois autour des valeurs actuelles.
  const only = process.argv[process.argv.indexOf("--reglages") + 1];
  const grid: Partial<Record<keyof typeof TUNING, unknown[]>> = {
    reach: [0.15, 0.2, 0.4, 0.5], noise: [0.1, 0.5], home: [0.08, 0.3], dislike: [-0.35, -1],
    curiosity: [[0.4, 0.15], [0.6, 0.5], [1.4, 0.35]], fame: [0.2, 0.8], repeat: [0.2, 1], balance: [0, 2],
  };
  console.log("actuel", swiping(people, engine(TUNING)));
  for (const [key, values] of Object.entries(grid)) if (!only || only.split(",").includes(key)) for (const v of values!) {
    console.log(key, JSON.stringify(v), swiping(people, engine({ ...TUNING, [key]: v })));
  }
} else {
  const mind = (likes: string[]) => new Mind({ scenes: [], swipes: likes.map((id) => ({ artist: cand(id), liked: true })) }, map);
  console.log("A. nouveau :", guessing((l) => { const m = mind(l); return (i) => m.guess(i); }));
  console.log("A. notoriété seule :", guessing(() => (i) => map.artists[i]!.fans));
  console.log("A. même pays et style :", guessing((l) => {
    const c = l.map(cand);
    return (i) => { const a = map.artists[i]!; return c.filter((x) => x.scene === a.scenes[0] && x.style === a.style).length + a.fame / 10; };
  }));
  console.log("B. parcours arbre + swipe :", swiping(people, journey()));
  if (!process.argv.includes("--parcours")) console.log("B. nouveau, swipe seul :", swiping(people, engine(TUNING)));
  if (existsSync("scripts/.cache/old-taste.ts")) {
    const old = await import(`./.cache/${"old-taste"}`);
    console.log("B. ancien  :", swiping(people, (t, rng) => {
      const r = old.nextCandidate(t as never, [], rng);
      return r && { id: r.artist.id, name: r.artist.name, candidate: r.artist };
    }, (t, id) => { (t as unknown as { related: Record<string, unknown> }).related[id] = (raw.related[id] ?? []).map((r) => ({ id: r, name: raw.artists[r]?.name ?? r })); }));
  }
  console.log("B. idéal   :", swiping(people, (t, rng) => {
    const seen = new Set(t.swipes.map((s) => s.artist.id));
    const p = people.find((x) => x.scenes === t.scenes)!;
    const pool = map.artists.filter((a) => !seen.has(a.id) && p.likes(a.id));
    const a = pool[Math.floor(rng() * pool.length)];
    return a ? { id: a.id, name: a.name, candidate: cand(a.id) } : null;
  }));
}
