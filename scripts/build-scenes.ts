/**
 * Régénère shared/scenes.json à partir de scripts/scenes.txt : associe chaque nom à son
 * identifiant Deezer (l'homonyme le plus suivi) et écarte les artistes sans extrait.
 * Les noms déjà résolus sont repris tels quels ; --tout les revérifie.
 * Usage : npx tsx scripts/build-scenes.ts [--tout]
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { compact } from "../shared/text";

interface Found { id: number; name: string; nb_fan: number }
async function api<T>(path: string): Promise<T> {
  for (let i = 0; i < 5; i++) {
    const r = await fetch(`https://api.deezer.com/${path}`).then((x) => x.json() as Promise<T & { error?: { code: number } }>, () => null);
    if (r && r.error?.code !== 4) return r;
    await new Promise((s) => setTimeout(s, 1500));
  }
  throw new Error(`Deezer ne répond pas : ${path}`);
}

const jobs = readFileSync("scripts/scenes.txt", "utf8").trim().split("\n").flatMap((line) => {
  const [id, label, groups] = line.split("|") as [string, string, string];
  return groups.split(";").flatMap((g) => {
    const [style, names] = g.split(/:(.*)/s) as [string, string];
    return names.split(/(?<!\\),/).map((n) => ({ id, label, style, name: n.replace("\\,", ",").trim() }));
  });
});
interface Scene { id: string; artists: { id: string; name: string; style: string }[] }
const known = process.argv.includes("--tout") || !existsSync("shared/scenes.json") ? []
  : (JSON.parse(readFileSync("shared/scenes.json", "utf8")) as Scene[]);
const rejected: string[] = [];
const kept: ((typeof jobs)[number] & { artist: number; fans: number })[] = [];
const queue = jobs.map((job, order) => ({ job, order }));
const result: (typeof kept[number] | null)[] = [];
await Promise.all(Array.from({ length: 5 }, async () => {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { job, order } = next;
    const old = known.find((s) => s.id === job.id)?.artists.find((a) => compact(a.name) === compact(job.name));
    if (old) {
      result[order] = { ...job, name: old.name, artist: Number(old.id), fans: Infinity };
      continue;
    }
    await new Promise((s) => setTimeout(s, 450));
    const { data = [] } = await api<{ data?: Found[] }>(`search/artist?limit=15&q=${encodeURIComponent(job.name)}`);
    const best = data.filter((a) => compact(a.name) === compact(job.name)).sort((a, b) => b.nb_fan - a.nb_fan)[0];
    const top = best && (await api<{ data?: { preview: string }[] }>(`artist/${best.id}/top?limit=5`)).data?.some((t) => t.preview);
    if (!best || !top || best.nb_fan < 1000) rejected.push(`${job.label} / ${job.name} (${best ? `${best.nb_fan} fans, extrait ${!!top}` : "introuvable"})`);
    else result[order] = { ...job, name: best.name, artist: best.id, fans: best.nb_fan };
  }
}));
for (const r of result) if (r) kept.push(r);

const scenes = [...new Set(jobs.map((j) => j.id))].map((id) => ({
  id, label: jobs.find((j) => j.id === id)!.label,
  artists: kept.filter((k) => k.id === id).map((k) => ({ id: String(k.artist), name: k.name, style: k.style })),
}));
writeFileSync("shared/scenes.json", `[\n${scenes.map((s) => `  ${JSON.stringify(s)}`).join(",\n")}\n]\n`);
console.log(`${kept.length}/${jobs.length} artistes retenus. Écartés :\n  ${rejected.join("\n  ")}`);
console.log("À vérifier (peu suivis) :", kept.filter((k) => k.fans < 15000).map((k) => `${k.name}=${k.fans}`).join(", "));
