"use client";
import Link from "next/link";
import { motion } from "motion/react";
import type { RoomView } from "@/shared/types";
import { Avatar } from "./ui";

/** Présentation des joueurs, le temps que la partie rapide se prépare. */
export function MatchIntro({ view }: { view: RoomView }) {
  const others = view.players.filter((p) => p.id !== view.me.id);
  const me = view.players.find((p) => p.id === view.me.id);
  const style = view.match!.kind === "style";
  return (
    <div className="mx-auto my-auto w-full max-w-2xl px-4 py-10 text-center">
      <h1 className="text-4xl font-extrabold sm:text-5xl">{!others.length ? "C'est parti" : others.length === 1 ? "Adversaire trouvé" : "Adversaires trouvés"}</h1>
      <p className="mt-3 text-muted" role="status">
        {view.notice ?? (style ? "On pioche dans les artistes que vous aimez." : "On pioche dans la musique du monde entier.")}
      </p>
      <ul className="mt-10 flex flex-wrap justify-center gap-x-8 gap-y-6">
        {(others.length ? others : me ? [me] : []).map((p, i) => {
          const link = view.match!.others[p.id];
          return (
            <motion.li key={p.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.12 * i }} className="flex w-36 flex-col items-center">
              <Avatar player={{ ...p, connected: true }} size={72} />
              <span className="mt-3 max-w-full truncate text-lg font-bold">{p.name}</span>
              {style && link && link.affinity > 0 && <span className="font-semibold tabular-nums text-accent">{link.affinity} % comme toi</span>}
              {link?.artists.length ? <span className="mt-1 text-sm text-muted">Vous aimez {link.artists.join(", ")}</span> : null}
            </motion.li>
          );
        })}
      </ul>
      {view.notice
        ? <Link href="/jouer" className="btn-primary mt-10">Nouvelle recherche</Link>
        : <p className="mt-10 text-sm text-muted">8 sons, 12 secondes chacun. La vitesse fait les points.</p>}
    </div>
  );
}
