import type { RoomSettings } from "../../shared/types";

/** Réponses d'un joueur sur une manche. Les temps sont en ms depuis le départ. */
export interface RoundAnswer {
  artistMs?: number;
  titleMs?: number;
  choiceId?: string;
  choiceOk?: boolean;
  choiceMs?: number;
  whoId?: string;
  whoOk?: boolean;
}

const PART = 100;
const SPEED = 50;
const CHOICE = 150;
const CHOICE_SPEED = 75;
const WHO = 100;
/** Partie rapide : la vitesse compte pour les deux tiers. */
const FAST = { base: 100, speed: 200 };

export const streakMultiplier = (streak: number) => 1 + Math.min(Math.max(streak - 1, 0), 5) / 10;

export const foundTrack = (a: RoundAnswer | undefined) =>
  !!a && (a.artistMs !== undefined || a.titleMs !== undefined || a.choiceOk === true);

export function scoreRound(
  answer: RoundAnswer | undefined, durationMs: number, streak: number, fast = false,
): { points: number; streak: number } {
  if (!answer) return { points: 0, streak: 0 };
  const speed = (ms: number) => Math.min(1, Math.max(0, 1 - ms / durationMs));
  let points = 0;
  if (answer.artistMs !== undefined) points += PART + SPEED * speed(answer.artistMs);
  if (answer.titleMs !== undefined) points += PART + SPEED * speed(answer.titleMs);
  if (answer.choiceOk) {
    const s = speed(answer.choiceMs ?? durationMs);
    points += fast ? FAST.base + FAST.speed * s : CHOICE + CHOICE_SPEED * s;
  }
  const next = foundTrack(answer) ? streak + 1 : 0;
  points *= streakMultiplier(next);
  // La devinette du propriétaire est un bonus fixe : on veut que les gens prennent le temps d'y penser.
  if (answer.whoOk) points += WHO;
  return { points: Math.round(points), streak: next };
}

export function isComplete(a: RoundAnswer | undefined, s: RoomSettings): boolean {
  if (!a) return false;
  const whoDone = s.mode !== "who" || a.whoId !== undefined;
  if (s.answer === "choice") return a.choiceId !== undefined && whoDone;
  const artist = s.target === "title" || a.artistMs !== undefined;
  const title = s.target === "artist" || a.titleMs !== undefined;
  return artist && title && whoDone;
}
