import { describe, expect, it } from "vitest";
import { scoreRound } from "../server/engine/scoring";
import { formGroups, GROUP_MAX, OPEN_TO_ALL, PATIENCE, threshold, type Waiting } from "../server/engine/matchmaking";
import { affinity, emptyTaste, nextCandidate, SCENES, type Candidate, type Taste, type Why } from "../server/engine/taste";

const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

/** Un joueur simulé qui swipe selon une règle ; chaque artiste a huit voisins fictifs. */
function swipeAll(scenes: string[], likes: (c: Candidate) => boolean, count: number, seed = 1) {
  const taste: Taste = emptyTaste(scenes);
  const rng = seeded(seed);
  const log: { artist: Candidate; why: Why; liked: boolean }[] = [];
  for (let i = 0; i < count; i++) {
    const next = nextCandidate(taste, [], rng);
    if (!next) break;
    const liked = likes(next.artist);
    taste.swipes.push({ artist: next.artist, liked });
    if (liked) taste.related[next.artist.id] = Array.from({ length: 8 }, (_, k) => ({ id: `${next.artist.id}-${k}`, name: `Voisin ${k}` }));
    log.push({ ...next, liked });
  }
  return { taste, log };
}
const frRap = (c: Candidate) => c.scene === "fr" && c.style === "rap";
const share = <T,>(l: T[], f: (x: T) => boolean) => l.filter(f).length / l.length;

describe("propositions d'artistes", () => {
  it("fait d'abord le tour des origines choisies", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const first = swipeAll(["fr", "dz", "ca"], () => false, 6, seed).log.map((l) => l.artist.scene);
      expect(["fr", "dz", "ca"].map((s) => first.filter((x) => x === s).length)).toEqual([2, 2, 2]);
    }
  });
  it("se rapproche de ce que le joueur aime sans s'y enfermer", () => {
    const runs = Array.from({ length: 20 }, (_, i) => swipeAll(["fr", "dz", "ca"], frRap, 40, i + 1).log);
    const early = share(runs.flatMap((l) => l.slice(0, 6)), (l) => frRap(l.artist));
    const late = share(runs.flatMap((l) => l.slice(15)), (l) => frRap(l.artist));
    expect(late).toBeGreaterThan(2 * early);
    expect(late).toBeGreaterThan(0.5);
    expect(late).toBeLessThan(0.9);
    for (const l of runs) expect(new Set(l.slice(15).map((x) => x.artist.style)).size).toBeGreaterThan(3);
  });
  it("délaisse un style refusé", () => {
    const runs = Array.from({ length: 20 }, (_, i) => swipeAll(["dz", "ma"], (c) => c.style !== "rap", 25, i + 1).log);
    const early = share(runs.flatMap((l) => l.slice(0, 8)), (l) => l.artist.style === "rap");
    const late = share(runs.flatMap((l) => l.slice(15)), (l) => l.artist.style === "rap");
    expect(late).toBeLessThan(early / 2);
  });
  it("ne repropose jamais un artiste, même en attente, et couvre tout le catalogue", () => {
    const { log } = swipeAll([], () => false, 1000);
    const all = new Set(SCENES.flatMap((s) => s.artists.map((a) => a.id)));
    expect(new Set(log.map((l) => l.artist.id)).size).toBe(log.length);
    expect(log.length).toBe(all.size);
    const first = nextCandidate(emptyTaste(["fr"]), [], seeded())!.artist.id;
    expect(nextCandidate(emptyTaste(["fr"]), [first], seeded())!.artist.id).not.toBe(first);
  });
});

const rap = swipeAll(["fr"], frRap, 25, 3).taste;
const rap2 = swipeAll(["fr"], frRap, 25, 8).taste;
const japan = swipeAll(["jp"], (c) => c.scene === "jp" && c.style !== "rap", 25, 5).taste;

describe("ressemblance", () => {
  it("classe les goûts proches devant les goûts éloignés, dans les deux sens", () => {
    expect(affinity(rap, rap)).toBeCloseTo(1);
    expect(affinity(rap, rap2)).toBeGreaterThan(0.6);
    expect(affinity(rap, japan)).toBeLessThan(0.2);
    expect(affinity(rap, rap2)).toBeCloseTo(affinity(rap2, rap));
    expect(affinity(rap, emptyTaste())).toBe(0);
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
