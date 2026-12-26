/**
 * Collecte sur l'API publique de Deezer de quoi construire la carte des artistes :
 *  - les artistes proches, en partant de shared/scenes.json et sur deux niveaux ;
 *  - les artistes réunis dans des playlists publiques (sans rien garder de leurs auteurs).
 * Reprend là où elle s'était arrêtée. Usage : npx tsx scripts/crawl.ts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const DIR = "scripts/.cache";
mkdirSync(DIR, { recursive: true });
interface Raw {
  artists: Record<string, { name: string; fans: number }>;
  related: Record<string, string[]>;
  playlists: Record<string, { query: string; artists: string[] }>;
  searched: string[];
}
const FILE = `${DIR}/raw.json`;
const raw: Raw = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { artists: {}, related: {}, playlists: {}, searched: [] };
const save = () => writeFileSync(FILE, JSON.stringify(raw));

/** 8 requêtes par seconde : sous la limite de 50 toutes les 5 secondes. */
let slot = 0;
async function api<T>(path: string): Promise<T | null> {
  for (let i = 0; i < 6; i++) {
    slot = Math.max(slot + 122, Date.now());
    await new Promise((s) => setTimeout(s, slot - Date.now()));
    const r = await fetch(`https://api.deezer.com/${path}`, { signal: AbortSignal.timeout(12_000) })
      .then((x) => x.json() as Promise<T & { error?: { code: number } }>, () => null);
    if (r && !r.error) return r;
    if (r?.error && r.error.code !== 4) return null;
    await new Promise((s) => setTimeout(s, 1500));
  }
  return null;
}
async function each<T>(items: T[], label: string, fn: (x: T) => Promise<void>) {
  const queue = [...items];
  let done = 0;
  await Promise.all(Array.from({ length: 12 }, async () => {
    for (let x = queue.shift(); x !== undefined; x = queue.shift()) {
      await fn(x);
      if (++done % 200 === 0) {
        save();
        console.log(`${label} : ${done}/${items.length}, ${Object.keys(raw.artists).length} artistes connus`);
      }
    }
  }));
  save();
  console.log(`${label} : terminé (${items.length})`);
}

interface Artist { id: number; name: string; nb_fan: number }
const related = async (id: string) => {
  if (raw.related[id]) return;
  const r = await api<{ data: Artist[] }>(`artist/${id}/related?limit=20`);
  if (!r) return;
  raw.related[id] = r.data.map((a) => String(a.id));
  for (const a of r.data) raw.artists[a.id] = { name: a.name, fans: a.nb_fan };
};

const scenes = JSON.parse(readFileSync("shared/scenes.json", "utf8")) as { label: string; artists: { id: string; name: string; style: string }[] }[];
const seeds = [...new Set(scenes.flatMap((s) => s.artists.map((a) => a.id)))];
await each(seeds, "Niveau 1", related);

const queries = [
  ...new Set(scenes.flatMap((s) => [...new Set(s.artists.map((a) => a.style))].map((st) => `${st} ${s.label.split(" et ")[0]}`.toLowerCase()))),
  // Playlists d'humeur : elles mélangent les genres, comme de vrais auditeurs.
  "soirée", "road trip", "sport motivation", "chill", "années 90", "années 2000", "été", "mariage", "douche", "travail concentration",
  "rap et pop", "mes coups de coeur", "ambiance maghreb", "afro party", "throwback", "barbecue", "tristesse", "gaming", "french touch", "world music",
  "cuisine", "dimanche", "voiture", "fête de famille", "best of 2025", "découvertes", "nostalgie", "summer hits", "mood", "love songs",
].filter((q) => !raw.searched.includes(q));
const found = new Map<string, string>();
await each(queries, "Recherche de playlists", async (q) => {
  const r = await api<{ data: { id: number; nb_tracks: number }[] }>(`search/playlist?limit=12&q=${encodeURIComponent(q)}`);
  if (!r) return;
  raw.searched.push(q);
  r.data.filter((p) => p.nb_tracks >= 20 && p.nb_tracks <= 400).slice(0, 5).forEach((p) => found.set(String(p.id), q));
});
await each([...found].filter(([id]) => !raw.playlists[id]), "Playlists", async ([id, query]) => {
  const r = await api<{ data: { artist: { id: number; name: string } }[] }>(`playlist/${id}/tracks?limit=100`);
  if (r) raw.playlists[id] = { query, artists: [...new Set(r.data.map((t) => String(t.artist.id)))] };
});

// Deuxième niveau : les artistes les plus souvent cités d'abord.
const cited = new Map<string, number>();
for (const l of Object.values(raw.related)) for (const id of l) cited.set(id, (cited.get(id) ?? 0) + 1);
for (const p of Object.values(raw.playlists)) for (const id of p.artists) cited.set(id, (cited.get(id) ?? 0) + 0.7);
const next = [...cited].filter(([id]) => !raw.related[id]).sort((a, b) => b[1] - a[1]).map(([id]) => id);
await each(next.slice(0, 3600), "Niveau 2", related);
console.log(Object.keys(raw.artists).length, "artistes,", Object.keys(raw.related).length, "explorés,", Object.keys(raw.playlists).length, "playlists");
