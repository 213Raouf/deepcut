import { describe, expect, it } from "vitest";
import { scoreRound } from "../server/engine/scoring";
import { pickDecoys, pickRounds } from "../server/engine/select";
import { mergePools, sharedArtists, type Track } from "../server/engine/track";
import { matchScore } from "../server/providers/deezer";

const track = (id: string, title: string, artist: string, extra: Partial<Track> = {}): Track =>
  ({ id, title, artists: [artist], links: {}, ...extra });
/** Générateur déterministe. */
const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

describe("fusion", () => {
  it("dédoublonne par ISRC puis par titre, artiste et durée", () => {
    const pool = mergePools([
      { owner: "a", tracks: [track("1", "Nuit", "X", { isrc: "I1" }), track("2", "Contre-Jour", "Dalva", { durationMs: 180_000 })] },
      { owner: "b", tracks: [
        track("3", "Autre nom", "Y", { isrc: "I1" }),
        track("4", "contre jour (feat. Z)", "DALVA", { durationMs: 183_000, youtubeId: "yt" }),
        track("5", "Contre-Jour (Live)", "Dalva"),
        track("6", "Contre-Jour", "Dalva", { durationMs: 300_000 }),
      ] },
    ]);
    expect(pool.map((p) => [p.track.id, p.owners])).toEqual([
      ["1", ["a", "b"]], ["2", ["a", "b"]], ["5", ["b"]], ["6", ["b"]],
    ]);
    expect(pool[1]!.track.youtubeId).toBe("yt");
  });
  it("garde pour chaque joueur la provenance du morceau", () => {
    const [p] = mergePools([
      { owner: "a", tracks: [track("1", "Nuit", "X", { origin: "favorites" }), track("2", "Nuit", "X", { origin: "artists" })] },
      { owner: "b", tracks: [track("3", "Nuit", "X", { origin: "albums" })] },
    ]);
    expect(p!.origins).toEqual({ a: "favorites", b: "albums" });
  });
  it("ne compte pas deux fois un joueur", () => {
    const t = track("1", "Nuit", "X");
    expect(mergePools([{ owner: "a", tracks: [t, t] }])[0]!.owners).toEqual(["a"]);
  });
});

describe("tirage", () => {
  const big = Array.from({ length: 40 }, (_, i) => track(`a${i}`, `Titre A${i}`, `Artiste A${i}`, { popularity: i * 2 }));
  const small = Array.from({ length: 6 }, (_, i) => track(`b${i}`, `Titre B${i}`, `Artiste B${i}`, { popularity: 90 }));
  const pool = mergePools([{ owner: "a", tracks: big }, { owner: "b", tracks: small }]);
  const base = { owners: ["a", "b"], count: 10, played: new Set<string>(), rng: seeded(), playable: async () => true };
  const by = (r: typeof pool, o: string) => r.filter((p) => p.owners.includes(o)).length;

  it("donne autant de sons à chaque joueur, quelle que soit la taille de sa playlist", async () => {
    const r = await pickRounds(pool, { ...base, rule: "balanced" });
    expect([by(r, "a"), by(r, "b")]).toEqual([5, 5]);
  });
  it("remplace un morceau injouable par un autre du même joueur", async () => {
    const r = await pickRounds(pool, { ...base, rule: "balanced", playable: async (p) => p.track.id !== "b0" });
    expect([by(r, "a"), by(r, "b")]).toEqual([5, 5]);
  });
  it("complète avec les autres joueurs quand une playlist est épuisée", async () => {
    const r = await pickRounds(pool, { ...base, rule: "balanced", count: 20 });
    expect([by(r, "a"), by(r, "b")]).toEqual([14, 6]);
  });
  it("s'arrête si rien n'est jouable", async () => {
    expect(await pickRounds(pool, { ...base, rule: "balanced", playable: async () => false })).toEqual([]);
  });
  it("mode niche : sert les morceaux les moins populaires", async () => {
    const r = await pickRounds(pool, { ...base, rule: "niche" });
    const max = Math.max(...r.filter((p) => p.owners.includes("a")).map((p) => p.track.popularity!));
    expect(max).toBeLessThan(25);
  });
  it("mode niche : un morceau pas encore vérifié ne passe pas pour une rareté", async () => {
    const p2 = mergePools([{ owner: "a", tracks: [
      track("inconnu", "Inconnu", "X"), track("rare", "Rare", "Y", { popularity: 5 }), track("absent", "Absent", "Z", { checked: true }),
    ] }]);
    const r = await pickRounds(p2, { ...base, owners: ["a"], rule: "niche", count: 2 });
    expect(r.map((p) => p.track.id).sort()).toEqual(["absent", "rare"]);
  });
  it("goûts communs : sert d'abord les morceaux puis les artistes partagés", async () => {
    const p2 = mergePools([
      { owner: "a", tracks: [...big, track("s1", "Commun", "Partagé"), track("s2", "Solo A", "Dalva")] },
      { owner: "b", tracks: [...small, track("s3", "Commun", "Partagé"), track("s4", "Solo B", "Dalva")] },
    ]);
    expect([...sharedArtists(p2).values()].sort()).toEqual(["Dalva", "Partagé"]);
    const r = await pickRounds(p2, { ...base, rule: "common", count: 3 });
    expect(r.map((p) => p.track.title).sort()).toEqual(["Commun", "Solo A", "Solo B"]);
  });
  it("évite les morceaux déjà joués", async () => {
    const r = await pickRounds(pool, { ...base, rule: "balanced", count: 4, played: new Set(["b0", "b1", "b2", "b3"]) });
    expect(r.filter((p) => p.owners.includes("b")).map((p) => p.track.id).sort()).toEqual(["b4", "b5"]);
  });
  it("les leurres du QCM n'ont jamais le même titre que la réponse", () => {
    const p2 = mergePools([{ owner: "a", tracks: [track("1", "Nuit", "X"), track("2", "Nuit", "Y"), ...big.slice(0, 5)] }]);
    const d = pickDecoys(p2[0]!, p2, seeded());
    expect(d).toHaveLength(3);
    expect(d.some((p) => p.track.title === "Nuit")).toBe(false);
  });
});

describe("score", () => {
  it("récompense la rapidité et la série", () => {
    expect(scoreRound({ artistMs: 0, titleMs: 0 }, 20_000, 0)).toEqual({ points: 300, streak: 1 });
    expect(scoreRound({ artistMs: 20_000 }, 20_000, 0)).toEqual({ points: 100, streak: 1 });
    expect(scoreRound({ artistMs: 20_000 }, 20_000, 2)).toEqual({ points: 120, streak: 3 });
    expect(scoreRound({ artistMs: 20_000 }, 20_000, 50).points).toBe(150);
  });
  it("casse la série quand rien n'est trouvé, même avec le bon propriétaire", () => {
    expect(scoreRound({ whoOk: true, whoId: "x" }, 20_000, 4)).toEqual({ points: 100, streak: 0 });
    expect(scoreRound(undefined, 20_000, 4)).toEqual({ points: 0, streak: 0 });
  });
});

describe("correspondance Deezer", () => {
  const wanted = track("sp:1", "Orage Sec (feat. Dalva)", "Mina Volt", { durationMs: 200_000 });
  it("accepte le bon morceau, refuse homonymes, versions et durées éloignées", () => {
    expect(matchScore(wanted, track("d", "Orage Sec", "Mina Volt", { durationMs: 201_000 }))).toBeGreaterThan(1.9);
    expect(matchScore(wanted, track("d", "Orage Sec", "Autre Groupe"))).toBe(0);
    expect(matchScore(wanted, track("d", "Orage Sec (Remix)", "Mina Volt"))).toBe(0);
    expect(matchScore(wanted, track("d", "Orage Sec", "Mina Volt", { durationMs: 260_000 }))).toBe(0);
  });
});
