/**
 * Demande à Wikidata (données publiques, CC0) le pays des artistes de la carte, retrouvés par leur
 * identifiant Deezer : pays d'origine d'un groupe, nationalité d'une personne, à défaut lieu de formation.
 * Écrit scripts/countries.json. Usage : npx tsx scripts/countries.ts
 */
import { readFileSync, writeFileSync } from "node:fs";

const ids = (JSON.parse(readFileSync("shared/artists.json", "utf8")) as { artists: [string][] }).artists.map((a) => a[0]);
const found: Record<string, { own: Set<string>; formed: Set<string> }> = {};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

for (let i = 0; i < ids.length; i += 250) {
  const query = `SELECT ?d ?own ?formed WHERE {
    VALUES ?d { ${ids.slice(i, i + 250).map((x) => `"${x}"`).join(" ")} }
    ?a wdt:P2722 ?d.
    OPTIONAL { ?a wdt:P495|wdt:P27 ?c. ?c wdt:P297 ?own. }
    OPTIONAL { ?a wdt:P740/wdt:P17 ?f. ?f wdt:P297 ?formed. }
  }`;
  for (let tries = 0; ; tries++) {
    const r = await fetch("https://query.wikidata.org/sparql", {
      method: "POST", body: new URLSearchParams({ query }), signal: AbortSignal.timeout(50_000),
      headers: { Accept: "application/sparql-results+json", "User-Agent": "artist-map-builder/1.0" },
    }).catch((e: Error) => e);
    if (!(r instanceof Error) && r.ok) {
      const { results } = (await r.json()) as { results: { bindings: { d: { value: string }; own?: { value: string }; formed?: { value: string } }[] } };
      for (const b of results.bindings) {
        const e = (found[b.d.value] ??= { own: new Set(), formed: new Set() });
        if (b.own) e.own.add(b.own.value.toLowerCase());
        if (b.formed) e.formed.add(b.formed.value.toLowerCase());
      }
      break;
    }
    if (tries >= 3) throw new Error(`Wikidata : ${r instanceof Error ? r.message : r.status}`);
    await wait(5000 * (tries + 1));
  }
  await wait(1000);
}
const out = Object.entries(found).map(([id, e]) => [id, [...(e.own.size ? e.own : e.formed)].sort()] as const).filter(([, c]) => c.length)
  .sort((a, b) => Number(a[0]) - Number(b[0]));
writeFileSync("scripts/countries.json", `{\n${out.map(([id, c]) => `"${id}":${JSON.stringify(c)}`).join(",\n")}\n}\n`);
console.log(`${out.length} artistes sur ${ids.length} ont un pays`);
