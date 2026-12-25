"use client";
import { useMemo } from "react";

/**
 * Le bac à disques commun, vu de profil : une tranche par morceau, à la couleur du joueur qui
 * l'a apporté. Un morceau présent chez plusieurs joueurs porte leurs couleurs superposées.
 */
export function BlendStrip({ mix, colors, bars = 64, height = 72, className = "" }: {
  mix: { owners: string[]; count: number }[]; colors: Map<string, string>;
  bars?: number; height?: number; className?: string;
}) {
  const slices = useMemo(() => {
    const total = mix.reduce((s, m) => s + m.count, 0);
    if (!total) return Array.from({ length: bars }, () => null);
    const out: string[][] = [];
    // Répartition proportionnelle, chaque combinaison étant étalée sur toute la largeur.
    const credit = mix.map(() => 0);
    for (let i = 0; i < bars; i++) {
      mix.forEach((m, k) => (credit[k]! += m.count / total));
      const k = credit.indexOf(Math.max(...credit));
      credit[k]! -= 1;
      out.push(mix[k]!.owners);
    }
    return out;
  }, [mix, bars]);

  return (
    <div aria-hidden className={`flex items-end gap-[2px] sm:gap-[3px] ${className}`} style={{ height }}>
      {slices.map((owners, i) => {
        const list = owners?.map((o) => colors.get(o) ?? "#555");
        const step = list ? 100 / list.length : 0;
        return (
          <span key={i} className="min-w-0 flex-1 rounded-[2px] sm:rounded-[3px] transition-[background] duration-500"
            style={{
              height: `${72 + ((i * 37) % 29)}%`,
              transitionDelay: `${i * 6}ms`,
              background: !list ? "var(--color-card)"
                : list.length === 1 ? list[0]
                : `linear-gradient(${list.map((c, n) => `${c} ${n * step}% ${(n + 1) * step}%`).join(",")})`,
            }} />
        );
      })}
    </div>
  );
}
