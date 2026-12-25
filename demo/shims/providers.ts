import type { Track } from "../../server/engine/track";
import { UserError } from "../../server/providers/http";

export async function check() {}
export const isPlayable = () => true;
export const loadAudio = async (t: Track) => ({ kind: "preview" as const, data: t.previewUrl! });
export async function importLink(): Promise<never> {
  throw new UserError("Pas d'import dans cette démo. Utilise ton profil musical juste en dessous.");
}
export const loadSource = importLink;
