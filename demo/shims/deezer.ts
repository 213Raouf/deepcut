import { SCENES } from "../../server/engine/taste";
import related from "../related.json";
import { grooveUrl } from "../synth";
import { picture, TRACKS } from "../tunes";

const RELATED = related as unknown as Record<string, [string, string][]>;
const name = new Map<string, string>();
const style = new Map<string, string>();
for (const s of SCENES) for (const a of s.artists) {
  name.set(a.id, a.name);
  style.set(a.id, a.style);
}
for (const [id, list] of Object.entries(RELATED)) for (const [r, n] of list) {
  if (!name.has(r)) name.set(r, n);
  if (!style.has(r)) style.set(r, style.get(id)!);
}

export const relatedArtists = async (id: string) => (RELATED[id] ?? []).map(([r, n]) => ({ id: r, name: n }));
export async function artistClip(id: string) {
  const n = name.get(id) ?? "";
  return { title: "ambiance de démo", preview: grooveUrl(style.get(id) ?? "pop"), picture: picture(n + id, n.replace(/^(the|cheb|les) /i, "")[0]?.toUpperCase()) };
}
/** Quelques airs du domaine public, à la place des titres de l'artiste. */
export async function artistTracks(id: string) {
  const start = Number(id.slice(-4));
  return Array.from({ length: 6 }, (_, i) => ({ ...TRACKS[(start * 7 + i * 5) % TRACKS.length]! }));
}
