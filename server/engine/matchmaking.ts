import type { MatchKind } from "../../shared/types";
import { affinity, type Taste } from "./taste";

export interface Waiting { sid: string; kind: MatchKind; taste: Taste | null; since: number }

export const GROUP_MAX = 6;
/** À partir de ce nombre, inutile d'attendre davantage. */
export const GROUP_GOOD = 4;
/** Temps laissé aux autres pour arriver quand on n'est encore que deux ou trois. */
export const PATIENCE = 10_000;
/** Au bout de ce délai, on complète avec tous ceux qui attendent, même aux goûts éloignés. */
export const OPEN_TO_ALL = 25_000;

/** Exigence de ressemblance : stricte au début, nulle après vingt-cinq secondes. */
export const threshold = (waited: number) => 0.5 * Math.max(0, 1 - Math.max(0, waited - 5000) / (OPEN_TO_ALL - 5000));

/** Forme les groupes prêts à jouer, en servant d'abord ceux qui attendent depuis le plus longtemps. */
export function formGroups(queue: readonly Waiting[], now: number): Waiting[][] {
  const groups: Waiting[][] = [];
  const free = [...queue].sort((a, b) => a.since - b.since);
  for (let i = 0; i < free.length; ) {
    const lead = free[i]!;
    const waited = now - lead.since;
    const partners = free
      .filter((w) => w !== lead && w.kind === lead.kind)
      .map((w) => ({ w, score: lead.kind === "world" ? 1 : affinity(lead.taste!, w.taste!) }))
      .filter((x) => lead.kind === "world" || x.score >= threshold(waited))
      .sort((a, b) => b.score - a.score || a.w.since - b.w.since)
      .slice(0, GROUP_MAX - 1).map((x) => x.w);
    const group = [lead, ...partners];
    if (group.length >= GROUP_GOOD || (group.length >= 2 && waited >= PATIENCE)) {
      groups.push(group);
      for (const w of group) free.splice(free.indexOf(w), 1);
    } else i++;
  }
  return groups;
}
