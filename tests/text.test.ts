import { describe, expect, it } from "vitest";
import { compact, coreTitle, fold, matchGuess, parseVideoTitle, titleTargets, versionTag } from "../shared/text";

describe("normalisation", () => {
  it("ignore accents, ponctuation et symboles", () => {
    expect(fold("A$AP Rocky")).toBe("asap rocky");
    expect(compact("L’Été  Indien !")).toBe("leteindien");
    expect(compact("Bigflo & Oli")).toBe(compact("Bigflo et Oli"));
  });
  it("garde les alphabets non latins et les titres sans lettre", () => {
    expect(fold("夜に駆ける")).not.toBe("");
    expect(fold("???")).toBe("???");
  });
  it("isole le titre à deviner", () => {
    expect(coreTitle("NEW LIFE (feat. Ye)")).toBe("NEW LIFE");
    expect(coreTitle("Song 2 - 2012 Remaster")).toBe("Song 2");
    expect(coreTitle("Money feat. X")).toBe("Money");
    expect(coreTitle("Paris - Marseille")).toBe("Paris - Marseille");
    expect(coreTitle("(Interlude)")).toBe("(Interlude)");
  });
  it("distingue les versions, sans se tromper sur un titre qui contient le mot", () => {
    expect(versionTag("Nuit (Remix)")).toBe("remix");
    expect(versionTag("Live Forever")).toBe("");
    expect(versionTag("Nuit")).toBe("");
  });
});

describe("matchGuess", () => {
  const title = titleTargets("Poussière d'Or (feat. Dalva)");
  it("tolère les fautes de frappe", () => {
    expect(matchGuess("pousiere dor", title)).toBe("hit");
    expect(matchGuess("POUSSIERE D OR", title)).toBe("hit");
  });
  it("trouve artiste et titre dans la même phrase", () => {
    expect(matchGuess("yung marbre poussiere d'or", title)).toBe("hit");
    expect(matchGuess("yung marbre poussiere d'or", ["Yung Marbre"])).toBe("hit");
  });
  it("signale une réponse proche et rejette le reste", () => {
    expect(matchGuess("poussiere", title)).toBe("close");
    expect(matchGuess("grand boulevard", title)).toBe("miss");
    expect(matchGuess("  ", title)).toBe("miss");
  });
  it("est strict sur les titres courts et les numéros", () => {
    expect(matchGuess("sic", ["SCH"])).toBe("miss");
    expect(matchGuess("part 1", ["Part 2"])).not.toBe("hit");
    expect(matchGuess("1998", ["1999"])).not.toBe("hit");
  });
});

describe("titres YouTube", () => {
  it("sépare artiste et titre", () => {
    expect(parseVideoTitle("Kaskad Noir - Néon Citerne (Clip Officiel)", "Label X"))
      .toEqual({ artists: ["Kaskad Noir"], title: "Néon Citerne" });
    expect(parseVideoTitle("Vernis", "Dalva - Topic")).toEqual({ artists: ["Dalva"], title: "Vernis" });
    expect(parseVideoTitle("A x B - Duo [Official Video] | Label", "Z").artists).toEqual(["A", "B"]);
    expect(parseVideoTitle("BELLAKEO (Video Oficial) - Peso Pluma, Anitta", "Peso Pluma"))
      .toEqual({ title: "BELLAKEO", artists: ["Peso Pluma", "Anitta"] });
    expect(parseVideoTitle("Lighthouse", "HarborKidVEVO").artists).toEqual(["HarborKid"]);
  });
});
