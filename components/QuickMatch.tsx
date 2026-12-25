"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { unlockAudio } from "@/lib/audio";
import { loadName, saveName } from "@/lib/player-name";
import { getSocket, request } from "@/lib/socket";
import type { MatchKind, TasteView } from "@/shared/types";
import { Logo } from "./Logo";
import { ErrorText, plural, styleLabel } from "./ui";

export function QuickMatch() {
  const router = useRouter();
  const [taste, setTaste] = useState<TasteView | null>(null);
  const [name, setName] = useState("");
  const [search, setSearch] = useState<MatchKind | null>(null);
  const [others, setOthers] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(loadName());
    const s = getSocket();
    request<TasteView>("taste:get").then(setTaste, (e: Error) => setError(e.message));
    const onStatus = (p: { others: number }) => setOthers(p.others);
    const onFound = (p: { code: string }) => {
      if (p.code) return router.push(`/r/${p.code}`);
      setSearch(null);
      setError("Le serveur est plein. Réessaie dans un instant.");
    };
    const onLost = () => {
      setSearch(null);
      setError("Connexion perdue pendant la recherche. Relance-la.");
    };
    s.on("match:status", onStatus);
    s.on("match:found", onFound);
    s.on("disconnect", onLost);
    return () => {
      s.emit("match:leave");
      s.off("match:status", onStatus);
      s.off("match:found", onFound);
      s.off("disconnect", onLost);
    };
  }, [router]);

  useEffect(() => {
    if (!search) return;
    setSeconds(0);
    const t = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [search]);

  async function go(kind: MatchKind) {
    if (!name.trim()) return setError("Choisis d'abord un pseudo.");
    void unlockAudio();
    saveName(name.trim());
    setError(null);
    setOthers(0);
    try {
      await request("match:join", { kind, name });
      setSearch(kind);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col px-4 py-4 lg:px-8">
      <header className="flex min-h-11 items-center"><Link href="/" aria-label="Accueil"><Logo /></Link></header>
      {search ? (
        <div className="my-auto py-10 text-center" role="status">
          <Pulse />
          <h1 className="mt-8 text-3xl font-extrabold sm:text-4xl">
            {others ? `${plural(others, "joueur")} en vue` : search === "style" ? "On cherche des gens comme toi" : "On cherche des joueurs"}
          </h1>
          <p className="mt-2 tabular-nums text-muted">
            {others ? (seconds < 12 ? "On laisse quelques secondes aux derniers pour arriver." : "Vos goûts sont assez différents. On élargit la recherche.") : seconds < 15 ? `Recherche depuis ${seconds} s` : "Personne d'autre en ligne pour l'instant. On continue de chercher."}
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            {seconds >= 15 && !others && (
              <button className="btn-primary" onClick={() => void request("match:solo").catch((e: Error) => setError(e.message))}>Jouer seul en attendant</button>
            )}
            <button className="btn-quiet" onClick={() => {
              getSocket().emit("match:leave");
              setSearch(null);
            }}>Annuler</button>
          </div>
        </div>
      ) : (
        <div className="my-auto py-8">
          <h1 className="text-4xl font-extrabold leading-[1.02] sm:text-6xl">Partie rapide</h1>
          <p className="mt-4 text-muted">8 sons, 12 secondes chacun, quatre réponses. Plus tu réponds vite, plus tu marques.</p>
          <label className="mt-8 block text-sm font-medium text-muted" htmlFor="name">Ton pseudo</label>
          <input id="name" className="field mt-2 max-w-sm" maxLength={20} value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" />
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            {taste?.ready ? (
              <Choice title="Mon style" onClick={() => void go("style")}
                text={`Des joueurs aux goûts proches, sur vos artistes. Pour toi : ${taste.styles.slice(0, 2).map((s) => styleLabel(s.style)).join(" et ")}.`} />
            ) : (
              <Link href="/profil" className="rounded-2xl border border-dashed border-line p-5 transition hover:border-muted">
                <span className="block text-2xl font-extrabold">Mon style</span>
                <span className="mt-2 block text-muted">Crée d'abord ton profil : swipe quelques artistes, ça prend une minute.</span>
              </Link>
            )}
            <Choice title="Mondial" text="Tout le monde joue ensemble, sur des artistes des quatre coins du monde." onClick={() => void go("world")} />
          </div>
        </div>
      )}
      <ErrorText>{error}</ErrorText>
    </main>
  );
}

const Choice = ({ title, text, onClick }: { title: string; text: string; onClick: () => void }) => (
  <button onClick={onClick} className="rounded-2xl bg-card p-5 text-left transition hover:bg-line">
    <span className="block text-2xl font-extrabold">{title}</span>
    <span className="mt-2 block text-muted">{text}</span>
  </button>
);

const Pulse = () => (
  <div aria-hidden className="mx-auto flex h-16 items-center justify-center gap-2">
    {Array.from({ length: 9 }, (_, i) => (
      <span key={i} className="h-full w-2 rounded-full bg-accent" style={{ animation: `wait 1.1s ${i * 0.09}s ease-in-out infinite alternate` }} />
    ))}
  </div>
);
