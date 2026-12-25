"use client";
import { Check, ExternalLink, SkipForward, X } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadClip, playAt, stopAudio } from "@/lib/audio";
import { getSocket, request, serverNow } from "@/lib/socket";
import type { GuessFeedback, Provider, RevealView, RoomView, RoundView, Vocabulary } from "@/shared/types";
import { GuessBar } from "./GuessBar";
import { Ring } from "./Ring";
import { Scoreboard } from "./Scoreboard";
import { Avatar, names, nicheLabel, providerLabel, SECTIONS } from "./ui";
import { YouTubeClip } from "./YouTubeClip";

/** Précharge l'extrait, signale qu'il est prêt, puis le lance à l'heure dite par le serveur. */
function useRoundAudio(round: RoundView | null) {
  const buffer = useRef<{ url: string; data: AudioBuffer } | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const url = round?.audio.kind === "preview" ? round.audio.url : null;
  const index = round?.index;
  const startsAt = round?.startsAt ?? null;

  useEffect(() => {
    if (!url || index === undefined) return;
    let stale = false;
    const ready = () => !stale && getSocket().emit("round:ready", { index });
    loadClip(url).then((data) => {
      if (stale) return;
      buffer.current = { url, data };
      setLoaded(url);
      ready();
    }, ready);
    return () => {
      stale = true;
    };
  }, [url, index]);

  useEffect(() => {
    if (startsAt && loaded === url && buffer.current?.url === url) playAt(buffer.current!.data, startsAt);
  }, [startsAt, loaded, url]);

  useEffect(() => {
    if (!url) stopAudio(0.4);
  }, [url]);
  useEffect(() => () => stopAudio(0.4), []);
}

export function Game({ view, vocab }: { view: RoomView; vocab: Vocabulary | null }) {
  const { round, reveal, me, players, settings } = view;
  const host = players.find((p) => p.id === me.id)?.isHost;
  const [flash, setFlash] = useState<{ id: number; good: boolean } | null>(null);
  useRoundAudio(round);

  const youtube = round?.audio.kind === "youtube" ? round.audio : null;
  const youtubeReady = useCallback(() => {
    if (round) getSocket().emit("round:ready", { index: round.index });
  }, [round?.index]);

  const onResult = (f: GuessFeedback) => setFlash((x) => ({ id: (x?.id ?? 0) + 1, good: f.artist || f.title }));

  return (
    <div className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-4 px-4 pb-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:px-8">
      {flash && (
        <div key={flash.id} aria-hidden className="pointer-events-none fixed inset-0 z-30 opacity-0"
          style={{ background: flash.good ? "var(--color-good)" : "var(--color-bad)", animation: "flash 420ms ease-out" }} />
      )}
      <div className="relative flex min-w-0 flex-col">
        {round && <Progress index={round.index} total={round.total} />}
        <div className="relative flex flex-1 flex-col">
          {youtube && !reveal && (
            <div className="absolute inset-x-0 top-0 mx-auto w-[min(100%,46dvh,420px)]">
              <div className="relative aspect-square">
                <YouTubeClip {...youtube} startsAt={round!.startsAt} onReady={youtubeReady} />
                {/* Masque la vidéo, qui affiche la réponse. */}
                <div className="absolute left-1/2 top-1/2 size-[250px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-ground" />
              </div>
            </div>
          )}
            {reveal ? (
              <motion.div key="reveal" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.25 }}>
                <Reveal view={view} reveal={reveal} />
              </motion.div>
            ) : (
              <motion.div key={`play-${round?.index ?? "x"}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                transition={{ duration: 0.2 }} className="relative flex flex-1 flex-col">
                <div className="mx-auto w-[min(100%,46dvh,420px)]">
                  <Ring startsAt={round?.startsAt ?? null} endsAt={round?.endsAt ?? null} synthetic={!!youtube} />
                </div>
                {round && (
                  <div className="mx-auto mt-auto flex w-full max-w-xl flex-col gap-4 pt-3">
                    {round.choices
                      ? <Choices key={round.index} round={round} chosen={me.choiceId} />
                      : <TextAnswer view={view} round={round} vocab={vocab} onResult={onResult} />}
                    {round.whoChoices && <Who view={view} round={round} />}
                  </div>
                )}
              </motion.div>
            )}
        </div>
      </div>
      <aside className="lg:pt-10">
        <Scoreboard players={players} meId={me.id} reveal={reveal} />
        {host && (view.phase === "playing" || view.phase === "reveal") && (
          <button className="btn mt-3 w-full text-sm text-muted hover:text-ink" onClick={() => void request("round:skip").catch(() => {})}>
            <SkipForward size={16} /> {reveal ? "Manche suivante" : "Passer ce son"}
          </button>
        )}
        {settings.mode === "who" && !reveal && (
          <p className="mt-4 hidden px-3 text-sm text-muted lg:block">
            Trouver de quelle playlist vient le son rapporte 100 points, sans chrono.
          </p>
        )}
      </aside>
    </div>
  );
}

function Progress({ index, total }: { index: number; total: number }) {
  return (
    <div className="mb-3 flex items-center gap-3">
      <span className="text-sm font-bold tabular-nums">Son {index + 1}<span className="text-muted">/{total}</span></span>
      <div aria-hidden className="flex flex-1 gap-1">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors duration-500 ${i <= index ? "bg-accent" : "bg-card"} ${i < index ? "opacity-50" : ""}`} />
        ))}
      </div>
    </div>
  );
}

function TextAnswer({ view, round, vocab, onResult }: {
  view: RoomView; round: RoundView; vocab: Vocabulary | null; onResult: (f: GuessFeedback) => void;
}) {
  const { me, settings } = view;
  const needArtist = settings.target !== "title", needTitle = settings.target !== "artist";
  const done = (!needArtist || me.artist) && (!needTitle || me.title);
  const missing = needArtist && !me.artist ? (needTitle && !me.title ? "Artiste, titre, ou les deux" : "Il manque l'artiste") : "Il manque le titre";
  return (
    <div>
      <div className="mb-3 flex gap-2">
        {needArtist && <Slot label="Artiste" value={me.artist} />}
        {needTitle && <Slot label="Titre" value={me.title} />}
      </div>
      {done
        ? <p className="grid min-h-14 place-items-center rounded-xl bg-card font-semibold text-good">Tout trouvé, bien joué.</p>
        : <GuessBar key={round.index} index={round.index} vocab={vocab} suggestions={settings.suggestions} placeholder={missing} onResult={onResult} />}
    </div>
  );
}

function Slot({ label, value }: { label: string; value: string | null }) {
  return (
    <div className={`flex min-h-14 min-w-0 flex-1 flex-col justify-center rounded-xl border px-3 transition-colors
      ${value ? "border-good/60 bg-good/10" : "border-dashed border-line"}`}>
      <span className="text-xs font-medium text-muted">{label}</span>
      {value && (
        <motion.span initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="truncate font-bold">{value}</motion.span>
      )}
    </div>
  );
}

function Choices({ round, chosen }: { round: RoundView; chosen: string | null }) {
  const [pending, setPending] = useState<string | null>(null);
  const picked = chosen ?? pending;
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {round.choices!.map((c) => (
        <button key={c.id} disabled={!!picked} aria-pressed={picked === c.id}
          onClick={() => {
            setPending(c.id);
            navigator.vibrate?.(15);
            request("guess:choice", { index: round.index, id: c.id }).catch(() => setPending(null));
          }}
          className={`min-h-16 min-w-0 rounded-xl border px-4 py-2 text-left transition
            ${picked === c.id ? "border-accent bg-accent/15" : "border-line bg-card enabled:hover:border-muted disabled:opacity-40"}`}>
          <span className="block truncate font-bold">{c.title}</span>
          <span className="block truncate text-sm text-muted">{c.artist}</span>
        </button>
      ))}
    </div>
  );
}

function Who({ view, round }: { view: RoomView; round: RoundView }) {
  const { me, players } = view;
  return (
    <fieldset disabled={!!me.whoId}>
      <legend className="mb-2 text-sm font-medium text-muted">Dans la playlist de qui ?</legend>
      <div className="flex flex-wrap gap-2">
        {round.whoChoices!.flatMap((id) => {
          const p = players.find((x) => x.id === id);
          if (!p) return [];
          const mine = me.whoId === id;
          return (
            <button key={id} type="button" aria-pressed={mine}
              onClick={() => void request("guess:who", { index: round.index, id }).catch(() => {})}
              className={`flex min-h-11 items-center gap-2 rounded-full border py-1 pl-1 pr-4 font-semibold transition
                ${mine ? "border-accent bg-accent/15" : "border-line bg-card enabled:hover:border-muted disabled:opacity-40"}`}>
              <Avatar player={{ ...p, connected: true }} size={32} />{p.id === me.id ? "Moi" : p.name}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function Reveal({ view, reveal }: { view: RoomView; reveal: RevealView }) {
  const mine = reveal.results.find((r) => r.playerId === view.me.id);
  const owners = view.players.filter((p) => reveal.owners.includes(p.id));
  const origin = reveal.owners.length === 1 ? reveal.origins[reveal.owners[0]!] : undefined;
  const links = Object.entries(reveal.links) as [Provider, string][];
  return (
    <div className="flex flex-col items-center gap-6 pt-2 text-center lg:pt-6">
      <Cover src={reveal.coverUrl} alt={`Pochette de ${reveal.title}`} />
      <div className="max-w-full">
        <h2 className="text-3xl font-extrabold leading-tight sm:text-4xl">{reveal.title}</h2>
        <p className="mt-1 text-lg font-medium text-accent">{reveal.artist}</p>
        <p className="mt-1 text-sm text-muted">
          {[reveal.album, reveal.year, nicheLabel(reveal.popularity)].filter(Boolean).join(" · ")}
        </p>
      </div>
      {owners.length > 0 && (
        <div className="flex items-center gap-2.5 rounded-full bg-card py-1.5 pl-1.5 pr-4">
          <span className="flex -space-x-2">{owners.map((p) => <Avatar key={p.id} player={{ ...p, connected: true }} size={30} />)}</span>
          <span className="text-sm">
            Apporté par <strong>{names(reveal.owners, view.players)}</strong>
            {origin && <span className="text-muted">, {SECTIONS[origin].origin}</span>}
          </span>
          {mine?.who !== null && mine && (mine.who
            ? <Check size={17} className="text-good" aria-label="Bien deviné" />
            : <X size={17} className="text-bad" aria-label="Raté" />)}
        </div>
      )}
      {links.length > 0 && (
        <div className="flex flex-wrap justify-center gap-x-5 gap-y-1">
          {links.map(([p, href]) => (
            <a key={p} href={href} target="_blank" rel="noreferrer"
              className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
              Ouvrir sur {providerLabel(p)} <ExternalLink size={14} />
            </a>
          ))}
        </div>
      )}
      <NextBar at={reveal.nextAt} />
    </div>
  );
}

function Cover({ src, alt }: { src: string | null; alt: string }) {
  const box = "size-[min(62vw,34dvh,300px)] rounded-2xl shadow-2xl shadow-black/60";
  return src
    ? <img src={src} alt={alt} className={`${box} object-cover`} />
    : <div className={`${box} grid place-items-center bg-card text-sm text-muted`}>Pas de pochette</div>;
}

function NextBar({ at }: { at: number }) {
  const bar = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const left = Math.max(0, at - serverNow());
    const a = bar.current!.animate([{ transform: `scaleX(${Math.min(1, left / 9000)})` }, { transform: "scaleX(0)" }],
      { duration: left, fill: "forwards" });
    return () => a.cancel();
  }, [at]);
  return (
    <div className="h-1 w-40 overflow-hidden rounded-full bg-card">
      <span ref={bar} className="block h-full origin-left bg-accent" />
    </div>
  );
}
