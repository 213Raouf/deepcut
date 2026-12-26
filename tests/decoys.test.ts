import { describe, expect, it } from "vitest";
import { atlas } from "../server/engine/atlas";
import { pickDecoys, type Option } from "../server/engine/decoys";
import type { Track } from "../server/engine/track";

const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const tracks = (name: string, n = 5): Track[] => Array.from({ length: n }, (_, k) => ({
  id: `${name}${k}`, title: `${name} chanson ${"abcdef"[k]}`, artists: [name], links: {}, popularity: 80 - k * 12,
}));
const NEAR = ["PNL", "SCH", "Ninho", "Jok'air", "Hamza", "Jul", "Nekfeu", "Laylow"];
const FAR = ["BTS", "Fairuz", "AC/DC", "Bob Marley & The Wailers", "Shakira"];
const options: Option[] = ["Damso", ...NEAR, ...FAR].flatMap((n) => tracks(n)).map((track) => ({ track }));
const answer = tracks("Damso")[1]!;
const others = options.filter((o) => o.track.title !== answer.title);
const runs = (level: number, n = 400) => {
  const rng = seeded(41);
  return Array.from({ length: n }, () => pickDecoys(answer, others, level, rng));
};

describe("propositions du QCM", () => {
  it("donne trois titres distincts, jamais celui de la réponse, même dans une autre version", () => {
    const again: Option = { track: { ...answer, id: "x", title: `${answer.title} (Live)`, artists: ["Reprise"] } };
    const rng = seeded(3);
    for (let i = 0; i < 100; i++) {
      const d = pickDecoys(answer, [again, ...others], 0.5, rng);
      expect(new Set(d.map((t) => t.title)).size).toBe(3);
      expect(d.some((t) => t.title.startsWith(answer.title))).toBe(false);
    }
    expect(pickDecoys(answer, others.slice(0, 2), 0.5, rng)).toHaveLength(2);
    expect(pickDecoys(answer, [], 0.5, rng)).toEqual([]);
  });
  it("préfère le même univers, de plus en plus au fil de la partie", () => {
    const far = (level: number) => runs(level).flat().filter((t) => FAR.includes(t.artists[0]!)).length;
    expect(far(1)).toBe(0);
    expect(far(0)).toBeLessThan(40);
  });
  it("un artiste en double ne trahit pas la réponse", () => {
    let mine = 0, bluff = 0;
    for (const d of [...runs(0.5, 600), ...runs(1, 600)]) {
      const names = [answer, ...d].map((t) => t.artists[0]!);
      const twin = names.find((n, i) => names.indexOf(n) !== i);
      if (twin === "Damso") mine++;
      else if (twin) bluff++;
    }
    expect(mine).toBeGreaterThan(60);
    expect(mine / (mine + bluff)).toBeGreaterThan(0.38);
    expect(mine / (mine + bluff)).toBeLessThan(0.62);
  });
  it("la place de la réponse, en notoriété comme en proximité, ne se devine pas", () => {
    const sim = (a: Track, b: Track) => atlas.sim(atlas.named(a.artists[0]!)!, atlas.named(b.artists[0]!)!);
    const all = runs(1, 800);
    const wins = (score: (t: Track, set: Track[]) => number) => all.filter((d) => {
      const set = [answer, ...d], s = set.map((t) => score(t, set));
      return s.every((v, i) => i === 0 || v < s[0]!);
    }).length / all.length;
    expect(wins((t) => t.popularity!)).toBeLessThan(0.36);
    expect(wins((t) => -t.popularity!)).toBeLessThan(0.36);
    expect(wins((t, set) => set.reduce((s, x) => (x === t ? s : s + sim(t, x)), 0))).toBeLessThan(0.4);
  });
  it("reste utilisable avec des artistes inconnus de la carte", () => {
    const unknown = ["Zzz Un", "Zzz Deux", "Zzz Trois", "Zzz Quatre", "Zzz Cinq"].flatMap((n) => tracks(n, 2)).map((track) => ({ track }));
    expect(pickDecoys(tracks("Zzz Zéro")[0]!, unknown, 0.7, seeded(2))).toHaveLength(3);
  });
});
