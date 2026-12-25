"use client";
import { Gauge, Gem, Medal } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { RoomView } from "@/shared/types";
import { Avatar, names, nicheLabel, plural } from "./ui";

const HEIGHTS = ["h-36", "h-24", "h-16"];

export function Summary({ view, onReplay }: { view: RoomView; onReplay: () => void }) {
  const s = view.summary!;
  const player = (id: string) => view.players.find((p) => p.id === id);
  const host = player(view.me.id)?.isHost;
  const top = s.ranking.slice(0, 3);
  const winner = player(s.ranking[0]?.playerId ?? "");
  const tie = s.ranking.length > 1 && s.ranking[0]!.score === s.ranking[1]!.score;
  // Deuxième, premier, troisième : l'ordre d'un vrai podium.
  const podium = [top[1], top[0], top[2]];

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-4 pb-12 lg:px-8">
      <h1 className="mt-2 text-center text-3xl font-extrabold sm:text-5xl">
        {s.ranking.length < 2 ? "Partie terminée" : tie ? "Égalité au sommet" : `${winner?.name} remporte la partie`}
      </h1>

      <div className="mx-auto mt-8 flex max-w-lg items-end justify-center gap-3">
        {podium.map((r, slot) => {
          const p = r && player(r.playerId);
          if (!r || !p) return null;
          const rank = [1, 0, 2][slot]!;
          return (
            <div key={p.id} className="flex min-w-0 max-w-40 flex-1 flex-col items-center">
              <Avatar player={{ ...p, connected: true }} size={rank === 0 ? 64 : 48} />
              <span className="mt-2 max-w-full truncate font-bold">{p.name}</span>
              <span className="text-sm tabular-nums text-muted">{r.score.toLocaleString("fr")} pts</span>
              <motion.div initial={{ scaleY: 0 }} animate={{ scaleY: 1 }}
                transition={{ delay: 0.15 * (2 - rank), type: "spring", stiffness: 160, damping: 20 }}
                className={`mt-3 grid w-full origin-bottom place-items-start justify-center rounded-t-xl pt-3 text-2xl font-extrabold text-ground ${HEIGHTS[rank]}`}
                style={{ background: p.color }}>
                {rank + 1}
              </motion.div>
            </div>
          );
        })}
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {s.nicheExpert && (
          <Award icon={<Gem size={18} />} label="Plus gros connaisseur niche" main={player(s.nicheExpert.playerId)?.name ?? ""}
            sub={`${plural(s.nicheExpert.points, "point")} d'obscurité cumulés`} />
        )}
        {s.mostObscure && (
          <Award icon={<Medal size={18} />} label="Son le plus obscur trouvé" main={s.mostObscure.title}
            sub={`${s.mostObscure.artist}, trouvé par ${names(s.mostObscure.foundBy, view.players)}`} />
        )}
        {s.fastest && (
          <Award icon={<Gauge size={18} />} label="Réponse la plus rapide" main={player(s.fastest.playerId)?.name ?? ""}
            sub={`${(s.fastest.ms / 1000).toLocaleString("fr", { maximumFractionDigits: 2 })} s sur ${s.fastest.title}`} />
        )}
      </div>

      <div className="mt-8 flex justify-center">
        {view.match ? <Link href="/jouer" className="btn-primary min-h-14 px-8 text-lg">Nouvelle partie rapide</Link> : host
          ? <button className="btn-primary min-h-14 px-8 text-lg" onClick={onReplay}>Rejouer avec ce salon</button>
          : <p className="text-muted">L'hôte peut relancer une partie.</p>}
      </div>

      <div className="mt-12 grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[320px_minmax(0,1fr)]">
        <section>
          <h2 className="mb-3 text-xl font-bold">Classement</h2>
          <table className="w-full text-left tabular-nums">
            <thead className="text-xs text-muted">
              <tr><th className="pb-2 font-medium">Joueur</th><th className="pb-2 text-right font-medium">Trouvés</th>
                <th className="pb-2 text-right font-medium">Série</th><th className="pb-2 text-right font-medium">Score</th></tr>
            </thead>
            <tbody>
              {s.ranking.map((r) => (
                <tr key={r.playerId} className="border-t border-line">
                  <td className="max-w-32 truncate py-2.5 font-semibold">{player(r.playerId)?.name}</td>
                  <td className="text-right text-muted">{r.found}/{s.tracks.length}</td>
                  <td className="text-right text-muted">{r.bestStreak}</td>
                  <td className="text-right font-extrabold">{r.score.toLocaleString("fr")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="min-w-0">
          <h2 className="mb-3 text-xl font-bold">Les sons de la partie</h2>
          <ul>
            {s.tracks.map((t, i) => (
              <li key={i} className="flex items-center gap-3 border-t border-line py-2.5">
                {t.coverUrl ? <img src={t.coverUrl} alt="" className="size-11 rounded-lg object-cover" /> : <span className="size-11 rounded-lg bg-card" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{t.title}</span>
                  <span className="block truncate text-sm text-muted">{t.artist} · {nicheLabel(t.popularity)}</span>
                </span>
                <span className="flex -space-x-2" title={t.owners.length ? `Apporté par ${names(t.owners, view.players)}` : undefined}>
                  {t.owners.flatMap((o) => player(o) ?? []).map((p) => <Avatar key={p.id} player={{ ...p, connected: true }} size={26} />)}
                </span>
                <span className="w-24 text-right text-sm text-muted">
                  {t.foundBy.length ? `Trouvé par ${t.foundBy.length}` : "Personne"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

function Award({ icon, label, main, sub }: { icon: ReactNode; label: string; main: string; sub: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-card p-4">
      <p className="flex items-center gap-2 text-sm text-muted"><span className="text-accent">{icon}</span>{label}</p>
      <p className="mt-2 truncate text-xl font-extrabold">{main}</p>
      <p className="mt-0.5 text-sm text-muted">{sub}</p>
    </div>
  );
}
