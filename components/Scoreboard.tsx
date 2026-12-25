"use client";
import { Check, Crown, Flame } from "lucide-react";
import { motion } from "motion/react";
import type { PlayerView, RevealView } from "@/shared/types";
import { Avatar } from "./ui";

export function Scoreboard({ players, meId, reveal }: { players: PlayerView[]; meId: string; reveal: RevealView | null }) {
  const sorted = [...players].sort((a, b) => b.score - a.score);
  return (
    <ol className="flex flex-col gap-1.5" aria-label="Classement">
      {sorted.map((p, i) => {
        const r = reveal?.results.find((x) => x.playerId === p.id);
        return (
          <motion.li key={p.id} layout transition={{ type: "spring", stiffness: 380, damping: 34 }}
            className={`flex items-center gap-3 rounded-xl px-3 py-2 ${p.id === meId ? "bg-card" : ""}`}>
            <span className="w-4 text-center text-sm font-bold tabular-nums text-muted">{i + 1}</span>
            <span className="relative">
              <Avatar player={p} size={34} />
              {p.progress === "done" && (
                <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }}
                  className="absolute -bottom-1 -right-1 grid size-[18px] place-items-center rounded-full bg-good text-ground ring-2 ring-ground">
                  <Check size={11} strokeWidth={4} aria-label="A répondu" />
                </motion.span>
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 font-semibold">
                <span className="truncate">{p.name}</span>
                {p.isHost && <Crown size={13} className="shrink-0 text-muted" aria-label="Hôte" />}
              </span>
              {r ? (
                <span className="block truncate text-xs text-muted">{resultText(r)}</span>
              ) : !p.connected ? (
                <span className="block text-xs text-muted">Déconnecté</span>
              ) : p.progress === "partial" ? (
                <span className="block text-xs text-muted">Sur la piste</span>
              ) : null}
            </span>
            {p.streak >= 2 && (
              <span className="flex items-center gap-0.5 text-xs font-bold tabular-nums text-accent" title={`Série de ${p.streak}`}>
                <Flame size={13} aria-label="Série de" />{p.streak}
              </span>
            )}
            <span className="text-right tabular-nums">
              <span className="block font-extrabold">{p.score.toLocaleString("fr")}</span>
              {r && r.points > 0 && (
                <motion.span initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="block text-xs font-bold text-good">
                  +{r.points}
                </motion.span>
              )}
            </span>
          </motion.li>
        );
      })}
    </ol>
  );
}

function resultText(r: RevealView["results"][number]): string {
  const time = r.ms !== null ? ` en ${(r.ms / 1000).toLocaleString("fr", { maximumFractionDigits: 1 })} s` : "";
  const track = r.artist && r.title ? `Tout trouvé${time}` : r.artist ? `Artiste${time}` : r.title ? `Titre${time}` : "";
  return [track, r.who && (track ? "bonne playlist" : "Bonne playlist")].filter(Boolean).join(", ") || "Rien trouvé";
}
