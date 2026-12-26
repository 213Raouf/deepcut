"use client";
import { Heart, Loader2, Undo2, Volume2, VolumeX, X } from "lucide-react";
import { AnimatePresence, motion, useMotionValue, useTransform, type PanInfo } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { accentFrom, setAccent } from "@/lib/accent";
import { getVolume } from "@/lib/audio";
import { request } from "@/lib/socket";
import type { ArtistCard, TasteView } from "@/shared/types";
import { ErrorText, styleLabel } from "./ui";

const THROW = 110;

export function SwipeDeck({ onChange }: { onChange: (v: TasteView) => void }) {
  const [cards, setCards] = useState<ArtistCard[] | null>(null);
  const [past, setPast] = useState<ArtistCard[]>([]);
  const [direction, setDirection] = useState(1);
  const [inflight, setInflight] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const top = cards?.[0] ?? null;

  useEffect(() => {
    let gone = false;
    request<ArtistCard[]>("taste:deal").then((c) => !gone && setCards(c), (e: Error) => {
      if (gone) return;
      setError(e.message);
      setCards([]);
    });
    return () => {
      gone = true;
      setAccent(null);
    };
  }, []);

  useEffect(() => {
    if (top?.picture) void accentFrom(top.picture).then(setAccent);
  }, [top?.picture]);

  const swipe = useCallback(async (liked: boolean | null) => {
    if (!top) return;
    setDirection(liked === null ? 0 : liked ? 1 : -1);
    setCards((c) => c!.slice(1));
    setPast((p) => [...p.slice(-20), top]);
    setInflight((n) => n + 1);
    navigator.vibrate?.(liked ? 25 : 10);
    try {
      const r = await request<{ view: TasteView; card: ArtistCard | null }>("taste:swipe", { id: top.id, liked });
      setError(null);
      onChange(r.view);
      if (r.card) setCards((c) => (c!.some((x) => x.id === r.card!.id) ? c : [...c!, r.card!]));
    } catch (e) {
      setError((e as Error).message);
      setCards((c) => [top, ...c!]);
      setPast((p) => p.filter((x) => x !== top));
    } finally {
      setInflight((n) => n - 1);
    }
  }, [top, onChange]);

  async function undo() {
    const last = past.at(-1);
    if (!last || inflight) return;
    setInflight((n) => n + 1);
    try {
      onChange(await request<TasteView>("taste:undo"));
      setPast((p) => p.slice(0, -1));
      setCards((c) => [last, ...c!]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setInflight((n) => n - 1);
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") void swipe(true);
      if (e.key === "ArrowLeft") void swipe(false);
      if (e.key === "ArrowDown") void swipe(null);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [swipe]);

  return (
    <div className="mx-auto flex w-full max-w-sm flex-1 flex-col">
      <div className="relative mx-auto aspect-[4/5] max-h-[58dvh] w-full" aria-live="polite">
        {!top && (
          <div className="absolute inset-0 grid place-items-center rounded-3xl bg-card px-8 text-center text-muted">
            {cards === null || inflight ? <Loader2 className="animate-spin" /> : "Plus d'artiste à proposer pour le moment."}
          </div>
        )}
        <AnimatePresence custom={direction}>
          {cards?.slice(0, 2).reverse().map((c) => (
            <Card key={c.id} card={c} active={c === top} direction={direction} onSwipe={swipe} />
          ))}
        </AnimatePresence>
      </div>
      <div className="mt-5 flex items-center justify-center gap-5">
        <button aria-label="Je n'aime pas" disabled={!top} onClick={() => void swipe(false)}
          className="grid size-16 place-items-center rounded-full bg-card text-ink transition hover:bg-line active:scale-95 disabled:opacity-40"><X size={28} /></button>
        <button aria-label="Revenir à la carte précédente" disabled={!past.length || inflight > 0} onClick={() => void undo()}
          className="grid size-12 place-items-center rounded-full text-muted transition hover:bg-card hover:text-ink disabled:opacity-30"><Undo2 size={20} /></button>
        <button aria-label="J'aime" disabled={!top} onClick={() => void swipe(true)}
          className="grid size-16 place-items-center rounded-full bg-accent text-ground transition hover:brightness-110 active:scale-95 disabled:opacity-40"><Heart size={27} fill="currentColor" /></button>
      </div>
      <button className="btn mx-auto mt-3 min-h-11 text-sm font-semibold text-muted hover:text-ink" disabled={!top} onClick={() => void swipe(null)}>Je ne sais pas</button>
      <div className="text-center"><ErrorText>{error}</ErrorText></div>
      <Clip clip={top?.clip ?? null} />
    </div>
  );
}

function Card({ card, active, direction, onSwipe }: {
  card: ArtistCard; active: boolean; direction: number; onSwipe: (liked: boolean | null) => void;
}) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-250, 250], [-14, 14]);
  const yes = useTransform(x, [30, THROW], [0, 1]);
  const no = useTransform(x, [-THROW, -30], [1, 0]);
  const release = (_: unknown, i: PanInfo) => {
    if (Math.abs(i.offset.x) > THROW || Math.abs(i.velocity.x) > 600) onSwipe((i.offset.x || i.velocity.x) > 0);
  };
  return (
    <motion.article aria-hidden={!active} drag={active ? "x" : false} dragSnapToOrigin dragElastic={0.9} dragConstraints={{ left: 0, right: 0 }}
      onDragEnd={release} style={{ x, rotate, touchAction: "pan-y" }}
      variants={{ out: (d: number) => ({ x: d * 520, y: d ? 0 : 160, rotate: d * 18, opacity: 0, transition: { duration: 0.28 } }) }}
      custom={direction} initial={{ scale: 0.94, opacity: 0 }} animate={{ scale: active ? 1 : 0.95, opacity: 1 }} exit="out"
      className={`absolute inset-0 overflow-hidden rounded-3xl bg-card shadow-2xl shadow-black/50 ${active ? "cursor-grab active:cursor-grabbing" : ""}`}>
      {card.picture && <img src={card.picture} alt="" draggable={false} className="absolute inset-0 size-full object-cover" />}
      <div className="absolute inset-0 bg-gradient-to-t from-ground via-ground/25 to-transparent" />
      <motion.span style={{ opacity: yes }} className="absolute left-5 top-5 rounded-lg bg-accent px-3 py-1 text-lg font-extrabold text-ground">J'aime</motion.span>
      <motion.span style={{ opacity: no }} className="absolute right-5 top-5 rounded-lg bg-ink px-3 py-1 text-lg font-extrabold text-ground">Non</motion.span>
      <div className="absolute inset-x-0 bottom-0 p-5">
        <p className="text-sm font-medium text-ink/80">{card.reason}</p>
        <h2 className="mt-1 text-4xl font-extrabold leading-none">{card.name}</h2>
        <p className="mt-2 truncate text-sm text-ink/80">{styleLabel(card.style)}{card.clip && ` · ${card.clip.title}`}</p>
      </div>
    </motion.article>
  );
}

/** L'extrait du titre le plus connu, lancé dès que la carte arrive devant. */
function Clip({ clip }: { clip: ArtistCard["clip"] }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [muted, setMuted] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const url = clip?.url;

  useEffect(() => {
    const a = audio.current!;
    if (!url) return a.pause();
    a.src = url;
    a.volume = getVolume() ** 2;
    a.play().then(() => setBlocked(false), (e: Error) => setBlocked(e.name === "NotAllowedError"));
    return () => a.pause();
  }, [url]);

  return (
    <>
      <audio ref={audio} loop muted={muted} />
      <button className="btn mx-auto text-sm text-muted hover:text-ink" disabled={!url}
        onClick={() => {
          if (blocked) return void audio.current!.play().then(() => setBlocked(false), () => {});
          setMuted(!muted);
        }}>
        {muted || blocked ? <VolumeX size={17} /> : <Volume2 size={17} />}
        {!clip ? "Pas d'extrait pour cet artiste" : blocked ? "Écouter l'extrait" : muted ? "Remettre le son" : "Couper le son"}
      </button>
    </>
  );
}
