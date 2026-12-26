"use client";
import { Check, Loader2, Search, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { request } from "@/lib/socket";
import type { ArtistNode, TasteView } from "@/shared/types";
import { ErrorText, styleLabel } from "./ui";

/** Une base d'artistes très différents ; chaque choix fait pousser une branche de quatre artistes. */
export function ArtistTree({ onChange, onSwipe }: { onChange: (v: TasteView) => void; onSwipe: () => void }) {
  const [nodes, setNodes] = useState<ArtistNode[] | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [more, setMore] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<ArtistNode[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fail = (e: Error) => setError(e.message);

  useEffect(() => {
    let gone = false;
    request<ArtistNode[]>("taste:roots", { more: false }).then((n) => !gone && setNodes(n), (e: Error) => {
      if (gone) return;
      setError(e.message);
      setNodes([]);
    });
    return () => { gone = true; };
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return setFound(null);
    let gone = false;
    const t = setTimeout(() => request<ArtistNode[]>("taste:search", { q }).then((n) => !gone && setFound(n), (e: Error) => !gone && fail(e)), 300);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [query]);

  async function toggle(node: ArtistNode, searched = false) {
    if (busy.has(node.id)) return;
    const on = !(nodes?.find((n) => n.id === node.id) ?? node).picked;
    const mark = (picked: boolean) => setNodes((l) => l!.map((n) => (n.id === node.id ? { ...n, picked } : n)));
    if (searched) {
      setQuery("");
      setNodes((l) => (l!.some((n) => n.id === node.id) ? l : [{ ...node, from: null }, ...l!]));
    }
    mark(on);
    setBusy((b) => new Set(b).add(node.id));
    if (on) navigator.vibrate?.(15);
    try {
      const r = await request<{ view: TasteView; branch: ArtistNode[] }>("taste:pick", { id: node.id, on });
      setError(null);
      onChange(r.view);
      setNodes((l) => {
        const fresh = r.branch.filter((b) => !l!.some((n) => n.id === b.id));
        const at = l!.findIndex((n) => n.id === node.id);
        return [...l!.slice(0, at + 1), ...fresh, ...l!.slice(at + 1)];
      });
    } catch (e) {
      mark(!on);
      fail(e as Error);
    } finally {
      setBusy((b) => new Set([...b].filter((x) => x !== node.id)));
    }
  }

  async function grow() {
    setMore(true);
    await request<ArtistNode[]>("taste:roots", { more: true })
      .then((n) => setNodes((l) => [...l!, ...n.filter((x) => !l!.some((y) => y.id === x.id))]), fail);
    setMore(false);
  }

  const names = new Map(nodes?.map((n) => [n.id, n.name]));
  const shown = found ?? nodes;
  return (
    <div className="mx-auto w-full max-w-4xl py-6">
      <h1 className="text-3xl font-extrabold leading-[1.05] sm:text-5xl">Choisis tes artistes</h1>
      <p className="mt-3 max-w-xl text-muted">Chaque choix en fait apparaître quatre autres, proches mais différents entre eux.</p>
      <button className="mt-1 min-h-11 font-semibold text-accent hover:underline" onClick={onSwipe}>Je préfère swiper</button>
      <div className="relative mt-3 max-w-md">
        <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} maxLength={60} aria-label="Chercher un artiste" placeholder="Chercher un artiste"
          className="field w-full pl-11 pr-11" />
        {query && <button aria-label="Effacer la recherche" onClick={() => setQuery("")} className="absolute right-0 top-0 grid size-12 place-items-center text-muted hover:text-ink"><X size={18} /></button>}
      </div>
      <ErrorText>{error}</ErrorText>
      {!shown ? <div className="grid h-60 place-items-center text-muted"><Loader2 className="animate-spin" /></div> : (
        <ul className="mt-6 grid grid-cols-3 gap-x-3 gap-y-6 sm:grid-cols-4 lg:grid-cols-6">
          {shown.map((n) => {
            const picked = nodes?.find((x) => x.id === n.id)?.picked ?? n.picked;
            return (
              <motion.li key={n.id} layout initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }}
                transition={{ type: "spring", stiffness: 320, damping: 30 }} className="min-w-0">
                <button aria-pressed={picked} onClick={() => void toggle(n, !!found)} className="group flex w-full flex-col items-center text-center">
                  <span className={`relative aspect-square w-full max-w-32 rounded-full border-[3px] transition ${picked ? "border-accent" : "border-transparent"}`}>
                    <span className="absolute inset-1 grid place-items-center overflow-hidden rounded-full bg-card text-3xl font-extrabold text-muted">
                      {n.picture ? <img src={n.picture} alt="" loading="lazy" className="absolute inset-0 size-full object-cover transition group-hover:scale-105" /> : n.name[0]}
                    </span>
                    {picked && (
                      <span className="absolute bottom-1 right-1 grid size-7 place-items-center rounded-full bg-accent text-ground">
                        {busy.has(n.id) ? <Loader2 size={15} className="animate-spin" /> : <Check size={16} strokeWidth={3} />}
                      </span>
                    )}
                  </span>
                  <span className="mt-2 line-clamp-2 w-full break-words text-sm font-bold leading-tight">{n.name}</span>
                  <span className="mt-0.5 w-full truncate text-xs text-muted">
                    {n.from && names.has(n.from) ? `Via ${names.get(n.from)}` : [styleLabel(n.style), n.scene].filter(Boolean).join(", ")}
                  </span>
                </button>
              </motion.li>
            );
          })}
        </ul>
      )}
      {found?.length === 0 && <p className="py-10 text-center text-muted">Aucun artiste trouvé.</p>}
      {!found && nodes && (
        <button className="btn-quiet mx-auto mt-8" disabled={more} onClick={() => void grow()}>
          {more && <Loader2 size={17} className="animate-spin" />} D'autres artistes
        </button>
      )}
    </div>
  );
}
