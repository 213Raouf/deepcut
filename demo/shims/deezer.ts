import { atlas } from "../../server/engine/atlas";
import { grooveUrl } from "../synth";
import { picture, TRACKS } from "../tunes";

const of = (id: string) => atlas.artists[atlas.index(id) ?? -1];
const drawing = (id: string) => {
  const n = of(id)?.name ?? "";
  return picture(n + id, n.replace(/^(the|cheb|les) /i, "")[0]?.toUpperCase());
};
export const relatedArtists = async () => [];
export const searchArtists = async () => [];
export const artistPicture = async (id: string) => drawing(id);
export const artistClip = async (id: string) =>
  ({ title: "ambiance de démo", preview: grooveUrl(of(id)?.style ?? "pop"), picture: drawing(id) });
/** Quelques airs du domaine public, à la place des titres de l'artiste. */
export async function artistTracks(id: string) {
  const start = Number(id.slice(-4));
  return Array.from({ length: 6 }, (_, i) => ({ ...TRACKS[(start * 7 + i * 5) % TRACKS.length]! }));
}
