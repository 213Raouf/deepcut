import { describe, expect, it } from "vitest";
import { scoreRound } from "../server/engine/scoring";
import { formGroups, GROUP_MAX, OPEN_TO_ALL, PATIENCE, threshold, type Waiting } from "../server/engine/matchmaking";
import { atlas } from "../server/engine/atlas";
import {
  affinity, commonGround, emptyTaste, Mind, nextCandidate, treeBranch, treeRoots, worldSeeds, type Candidate, type Taste, type Why,
} from "../server/engine/taste";

const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

/** Un joueur simulé qui swipe selon une règle. */
function swipeAll(scenes: string[], likes: (c: Candidate) => boolean, count: number, seed = 1) {
  const taste: Taste = emptyTaste(scenes);
  const rng = seeded(seed * 7919);
  const log: { artist: Candidate; why: Why; liked: boolean }[] = [];
  for (let i = 0; i < count; i++) {
    const next = nextCandidate(taste, [], rng);
    if (!next) break;
    const liked = likes(next.artist);
    taste.swipes.push({ artist: next.artist, liked });
    log.push({ ...next, liked });
  }
  return { taste, log };
}
const is = (scene: string, ...styles: string[]) => (c: Candidate) => {
  const a = atlas.artists[atlas.index(c.id)!]!;
  return a.scenes.includes(scene) && (!styles.length || styles.includes(a.style));
};
const frRap = is("fr", "rap");
const share = <T,>(l: T[], f: (x: T) => boolean) => l.filter(f).length / l.length;
const id = (name: string) => atlas.artists[atlas.named(name)!]!.id;

describe("carte des artistes", () => {
  it("rapproche les artistes d'un même public et éloigne les autres", () => {
    const sim = (a: string, b: string) => atlas.sim(atlas.named(a)!, atlas.named(b)!);
    expect(atlas.size).toBeGreaterThan(3000);
    for (const [a, b, far] of [["Cheb Hasni", "Khaled", "BTS"], ["Drake", "Kanye West", "Cheb Hasni"], ["Damso", "PNL", "AC/DC"], ["Fairuz", "Umm Kulthum", "Damso"]] as const) {
      expect(sim(a, b), `${a} et ${b}`).toBeGreaterThan(sim(a, far) + 0.3);
    }
  });
  it("connaît les vrais pays, doubles origines comprises", () => {
    const of = (n: string) => atlas.artists[atlas.named(n)!]!.scenes;
    expect(of("Metallica")).toEqual(["us"]);
    expect(of("David Guetta")).toEqual(["fr"]);
    expect(of("Céline Dion")).toEqual(["qc"]);
    expect([...of("Rim'K")].sort()).toEqual(["dz", "fr"]);
    expect(share(atlas.artists.slice(0, atlas.size), (a) => a.sure >= 0.6)).toBeGreaterThan(0.85);
  });
  it("situe un artiste absent d'après ses voisins, sans jamais le proposer d'office", () => {
    const i = atlas.place("test-1", "Rappeur Inconnu", 40, [id("Damso"), id("PNL"), id("Jok'air")])!;
    expect(atlas.artists[i]!.style).toBe("rap");
    expect(atlas.sim(i, atlas.named("Damso")!)).toBeGreaterThan(0.7);
    expect(i).toBeGreaterThanOrEqual(atlas.size);
    expect(atlas.place("test-2", "Sans Voisin", 10, [])).toBeUndefined();
    expect(atlas.search("rappeur inc", 3)).toContain(i);
  });
});

describe("propositions d'artistes", () => {
  it("fait d'abord le tour des origines choisies", () => {
    for (let seed = 1; seed <= 8; seed++) {
      const first = swipeAll(["fr", "dz", "ca"], () => false, 9, seed).log;
      for (const s of ["fr", "dz", "ca"]) expect(first.some((l) => is(s)(l.artist)), `${s}, tirage ${seed}`).toBe(true);
    }
  });
  it("se rapproche de ce que le joueur aime sans s'y enfermer", () => {
    const runs = Array.from({ length: 8 }, (_, i) => swipeAll(["fr", "dz", "ca"], frRap, 40, i + 1).log);
    const late = share(runs.flatMap((l) => l.slice(15)), (l) => l.liked);
    // Ce que verrait quelqu'un qui refuse tout.
    const neutral = share(swipeAll(["fr", "dz", "ca"], () => false, 40).log, (l) => frRap(l.artist));
    expect(late).toBeGreaterThan(neutral + 0.3);
    expect(late).toBeGreaterThan(0.5);
    expect(late).toBeLessThan(0.9);
    for (const l of runs) expect(new Set(l.slice(15).map((x) => x.artist.style)).size).toBeGreaterThan(2);
  });
  it("garde vivants deux univers sans rapport", () => {
    const least = (scenes: string[], seed: number) => {
      const yes = swipeAll(scenes, (c) => is("dz", "rai")(c) || is("kr")(c), 60, seed).log.filter((l) => l.liked);
      const rai = yes.filter((l) => is("dz")(l.artist)).length;
      return Math.min(rai, yes.length - rai);
    };
    // Pays choisis : aucun ne disparaît. Sans indication : le second univers est trouvé le plus souvent.
    for (const seed of [1, 2, 4]) expect(least(["dz", "kr"], seed), `tirage ${seed}`).toBeGreaterThanOrEqual(8);
    expect([1, 4, 5, 6].filter((seed) => least([], seed) >= 3).length).toBeGreaterThanOrEqual(2);
  });
  it("délaisse un style refusé, mais pas un artiste simplement inconnu", () => {
    const after = (liked: boolean | null) => {
      const t = swipeAll(["dz", "ma"], (c) => c.style !== "rap", 12, 2).taste;
      for (const n of ["Soolking", "L'Algérino", "Didine Canon 16"]) {
        const a = atlas.artists[atlas.named(n)!]!;
        t.swipes.push({ artist: { id: a.id, name: n, scene: "dz", style: "rap", near: [] }, liked });
      }
      return new Mind(t).guess(atlas.named("Flenn")!);
    };
    expect(after(false)).toBeLessThan(after(null) - 0.15);
    expect(after(true)).toBeGreaterThan(after(null) + 0.3);
  });
  it("ne repropose jamais un artiste, même en attente", () => {
    const { log } = swipeAll([], () => false, 80);
    expect(new Set(log.map((l) => l.artist.id)).size).toBe(80);
    const first = nextCandidate(emptyTaste(["fr"]), [], seeded())!.artist.id;
    expect(nextCandidate(emptyTaste(["fr"]), [first], seeded())!.artist.id).not.toBe(first);
  });
});

describe("arbre d'artistes", () => {
  const spread = (l: Candidate[]) => {
    const at = l.map((c) => atlas.index(c.id)!);
    const pairs = at.flatMap((x, i) => at.slice(i + 1).map((y) => atlas.sim(x, y)));
    return pairs.reduce((s, v) => s + v, 0) / pairs.length;
  };
  it("part d'une base très variée, centrée sur les pays choisis", () => {
    for (let seed = 1; seed <= 6; seed++) {
      const roots = treeRoots(emptyTaste(["fr", "dz", "ca"]), new Set(), 12, seeded(seed * 991));
      expect(roots).toHaveLength(12);
      expect(spread(roots)).toBeLessThan(0.35);
      expect(share(roots, (c) => ["fr", "dz", "ca"].some((s) => is(s)(c)))).toBeGreaterThan(0.6);
      expect(new Set(roots.map((c) => c.style)).size).toBeGreaterThan(3);
    }
  });
  it("ouvre quatre branches proches du parent, mais différentes entre elles", () => {
    for (const n of ["Soolking", "Cheb Hasni", "Drake", "Damso", "Daft Punk", "Fairuz"]) {
      const b = treeBranch(emptyTaste(["fr"]), id(n), new Set(), seeded(3));
      const at = atlas.named(n)!, nearest = atlas.around(at, 4, (i) => i < atlas.size).map((x) => atlas.artists[x.i]!);
      expect(b, n).toHaveLength(4);
      for (const c of b) expect(atlas.sim(at, atlas.index(c.id)!), `${n} → ${c.name}`).toBeGreaterThan(0.3);
      expect(spread(b), n).toBeLessThan(spread(nearest as unknown as Candidate[]));
    }
  });
  it("ne remontre pas ce qui est déjà affiché", () => {
    const seen = new Set(treeBranch(emptyTaste(), id("Damso"), new Set(), seeded()).map((c) => c.id));
    expect(treeBranch(emptyTaste(), id("Damso"), seen, seeded()).some((c) => seen.has(c.id))).toBe(false);
  });
});

const rap = swipeAll(["fr"], frRap, 25, 3).taste;
const rap2 = swipeAll(["fr"], frRap, 25, 8).taste;
const rock = swipeAll(["uk", "us"], (c) => c.style === "rock", 25, 2).taste;
const rai = swipeAll(["dz"], is("dz", "rai"), 25, 2).taste;
const japan = swipeAll(["jp"], is("jp"), 25, 5).taste;

describe("ressemblance", () => {
  it("classe les goûts proches devant les goûts éloignés, dans les deux sens", () => {
    expect(affinity(rap, rap)).toBeCloseTo(1);
    expect(affinity(rap, rap2)).toBeGreaterThan(0.5);
    expect(affinity(rap, japan)).toBeLessThan(0.2);
    // Refuser les mêmes choses ne suffit pas à se ressembler.
    expect(affinity(rai, rock)).toBeLessThan(0.3);
    expect(affinity(rap, rap2)).toBeCloseTo(affinity(rap2, rap));
    expect(affinity(rap, emptyTaste())).toBe(0);
  });
  it("cherche un terrain commun et varie le mode Mondial", () => {
    const mixed = emptyTaste();
    for (const n of ["BTS", "Damso", "AC/DC", "PNL", "Fairuz"]) mixed.swipes.push({ artist: { id: id(n), name: n, scene: "", style: "", near: [] }, liked: true });
    const wins = Array.from({ length: 20 }, (_, i) => commonGround(mixed, [rap], seeded(i * 77 + 5)).slice(0, 2).map((c) => c.name));
    expect(share(wins.flat(), (n) => n === "Damso" || n === "PNL")).toBeGreaterThan(0.7);
    const world = worldSeeds(12, seeded(5));
    expect(new Set(world.map((c) => c.scene)).size).toBeGreaterThan(9);
  });
});

describe("mise en relation", () => {
  const w = (sid: string, taste: Taste | null, since = 0, kind: Waiting["kind"] = "style"): Waiting => ({ sid, taste, since, kind });
  const ids = (g: Waiting[][]) => g.map((x) => x.map((y) => y.sid).sort());
  it("attend un peu avant de lancer à deux, mais part tout de suite à quatre", () => {
    const two = [w("a", rap), w("b", rap2)];
    expect(formGroups(two, PATIENCE - 1)).toEqual([]);
    expect(ids(formGroups(two, PATIENCE))).toEqual([["a", "b"]]);
    expect(ids(formGroups([...two, w("c", rap), w("d", rap2)], 100))).toEqual([["a", "b", "c", "d"]]);
  });
  it("sépare les goûts éloignés, puis élargit après une longue attente", () => {
    const q = [w("a", rap), w("j", japan)];
    expect(formGroups(q, PATIENCE)).toEqual([]);
    expect(threshold(OPEN_TO_ALL)).toBe(0);
    expect(ids(formGroups(q, OPEN_TO_ALL))).toEqual([["a", "j"]]);
  });
  it("ne mélange pas les modes, ne dépasse pas la taille maximale et ne lance jamais seul", () => {
    expect(formGroups([w("a", rap), w("b", rap, 0, "world")], 1e6)).toEqual([]);
    const many = formGroups(Array.from({ length: 13 }, (_, i) => w(`p${i}`, null, 0, "world")), PATIENCE);
    expect(many.map((g) => g.length)).toEqual([GROUP_MAX, GROUP_MAX]);
    expect(new Set(many.flat().map((x) => x.sid)).size).toBe(12);
  });
});

describe("score rapide", () => {
  it("récompense surtout la vitesse", () => {
    const at = (choiceMs: number, choiceOk = true) => scoreRound({ choiceOk, choiceMs } as never, 12_000, 0, true).points;
    expect(at(0)).toBeGreaterThan(at(6000));
    expect(at(6000)).toBeGreaterThan(at(12_000));
    expect(at(0)).toBeGreaterThanOrEqual(2.5 * at(12_000));
    expect(at(0, false)).toBe(0);
  });
});
