"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { unlockAudio } from "@/lib/audio";
import { request } from "@/lib/socket";
import type { TasteView } from "@/shared/types";
import { ArtistTree } from "./ArtistTree";
import { Logo } from "./Logo";
import { SwipeDeck } from "./SwipeDeck";
import { ErrorText, plural, styleLabel } from "./ui";

type Step = "scenes" | "tree" | "swipe" | "result";

export function ProfileFlow() {
  const [view, setView] = useState<TasteView | null>(null);
  const [step, setStep] = useState<Step>("scenes");
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const fail = (e: Error) => setError(e.message);

  useEffect(() => {
    request<TasteView>("taste:get").then((v) => {
      setView(v);
      setPicked(v.scenes);
      if (v.swipes) setStep("result");
    }, fail);
  }, []);

  function begin(scenes: string[]) {
    void unlockAudio();
    request<TasteView>("taste:scenes", { scenes }).then((v) => {
      setView(v);
      setError(null);
      setStep("tree");
    }, fail);
  }

  function goSwipe() {
    void unlockAudio();
    setStep("swipe");
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col overflow-x-clip px-4 py-4 lg:px-8">
      <header className="flex min-h-11 items-center justify-between gap-4">
        <Link href="/" aria-label="Accueil"><Logo /></Link>
        {(step === "swipe" || step === "tree") && view && (
          view.ready
            ? <button className="btn-primary" onClick={() => setStep("result")}>Terminer</button>
            : <span className="text-sm font-semibold tabular-nums text-muted">{view.likes.length}/{view.minLikes} artistes aimés</span>
        )}
      </header>
      {!view ? <div className="grid flex-1 place-items-center"><ErrorText>{error}</ErrorText></div>
        : step === "scenes" ? (
          <div className="mx-auto my-auto w-full max-w-3xl py-8">
            <h1 className="text-4xl font-extrabold leading-[1.02] sm:text-6xl">Tu viens d'où, musicalement ?</h1>
            <p className="mt-4 max-w-xl text-muted">
              Tes origines, là où tu as grandi, les pays que tu écoutes. Choisis-en autant que tu veux : on part de là, puis on s'adapte.
            </p>
            <div className="mt-8 flex flex-wrap gap-2" role="group" aria-label="Pays et scènes">
              {view.allScenes.map((s) => {
                const on = picked.includes(s.id);
                return (
                  <button key={s.id} aria-pressed={on} onClick={() => setPicked(on ? picked.filter((x) => x !== s.id) : [...picked, s.id])}
                    className={`min-h-11 rounded-full border px-4 font-semibold transition ${on ? "border-accent bg-accent text-ground" : "border-line hover:border-muted"}`}>
                    {s.label}
                  </button>
                );
              })}
            </div>
            <div className="sticky bottom-0 mt-6 flex flex-wrap items-center gap-x-3 bg-ground py-3">
              <button className="btn-primary min-h-14 px-8 text-lg max-sm:w-full" disabled={!picked.length} onClick={() => begin(picked)}>Continuer</button>
              <button className="btn min-h-11 text-muted hover:text-ink max-sm:w-full" onClick={() => begin([])}>Passer, propose-moi de tout</button>
            </div>
            <p className="mt-2 text-sm text-muted">Ces choix restent privés : les autres joueurs ne les voient jamais.</p>
            <ErrorText>{error}</ErrorText>
          </div>
        ) : step === "tree" ? <ArtistTree onChange={setView} onSwipe={goSwipe} /> : step === "swipe" ? (
          <div className="flex flex-1 flex-col pt-4"><SwipeDeck onChange={setView} /></div>
        ) : (
          <Result view={view} onSwipe={goSwipe} onTree={() => setStep("tree")} onScenes={() => setStep("scenes")}
            onReset={() => void request<TasteView>("taste:reset").then((v) => {
              setView(v);
              setPicked([]);
              setStep("scenes");
            }, fail)} />
        )}
    </main>
  );
}

function Result({ view, onSwipe, onTree, onScenes, onReset }: {
  view: TasteView; onSwipe: () => void; onTree: () => void; onScenes: () => void; onReset: () => void;
}) {
  const [sure, setSure] = useState(false);
  const main = view.styles.slice(0, 2).map((s) => styleLabel(s.style));
  return (
    <div className="mx-auto my-auto w-full max-w-3xl py-8">
      <p className="text-muted">Ton profil musical</p>
      <h1 className="mt-1 text-4xl font-extrabold leading-[1.02] sm:text-6xl">{main.length ? main.join(" et ") : "Encore à découvrir"}</h1>
      <div className="mt-8 grid gap-8 sm:grid-cols-2">
        <section>
          <h2 className="mb-3 font-bold">Ce que tu aimes</h2>
          <ul className="flex flex-col gap-3">
            {view.styles.map((s) => (
              <li key={s.style}>
                <div className="flex justify-between text-sm"><span className="font-semibold">{styleLabel(s.style)}</span><span className="tabular-nums text-muted">{Math.round(s.share * 100)} %</span></div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-card"><div className="h-full rounded-full bg-accent" style={{ width: `${s.share * 100}%` }} /></div>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2 className="mb-3 font-bold">{plural(view.likes.length, "artiste aimé", "artistes aimés")}</h2>
          <p className="leading-relaxed text-muted">{view.likes.map((a) => a.name).join(", ") || "Aucun pour l'instant."}</p>
        </section>
      </div>
      <div className="mt-10 flex flex-wrap items-center gap-3">
        {view.ready && <Link href="/jouer" className="btn-primary min-h-14 px-8 text-lg">Partie rapide</Link>}
        <button className={`${view.ready ? "btn-quiet" : "btn-primary"} min-h-14`} onClick={onSwipe}>
          {view.ready ? "Affiner en swipant" : `Encore ${plural(view.minLikes - view.likes.length, "artiste")} à aimer`}
        </button>
        <button className="btn-quiet min-h-14" onClick={onTree}>Ajouter des artistes</button>
      </div>
      <div className="mt-6 flex flex-wrap gap-x-5 text-sm">
        <button className="min-h-11 text-muted hover:text-ink" onClick={onScenes}>Changer de pays</button>
        <button className="min-h-11 text-muted hover:text-ink" onClick={() => (sure ? onReset() : setSure(true))}>
          {sure ? "Confirmer : tout effacer" : "Effacer mon profil"}
        </button>
      </div>
    </div>
  );
}
