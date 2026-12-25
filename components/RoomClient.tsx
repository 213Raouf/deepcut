"use client";
import { LogOut, Volume2, VolumeX } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { accentFrom, setAccent } from "@/lib/accent";
import { getVolume, isUnlocked, setVolume, unlockAudio } from "@/lib/audio";
import { loadName, saveName } from "@/lib/player-name";
import { getSocket, request } from "@/lib/socket";
import { useRoom } from "@/lib/useRoom";
import { Game } from "./Game";
import { Lobby } from "./Lobby";
import { Logo } from "./Logo";
import { MatchIntro } from "./MatchIntro";
import { Summary } from "./Summary";
import { ErrorText } from "./ui";

export function RoomClient({ code }: { code: string }) {
  const { view, vocab, entry, online, error, join } = useRoom(code);
  const router = useRouter();
  const cover = view?.reveal?.coverUrl ?? null;

  useEffect(() => {
    if (cover) void accentFrom(cover).then(setAccent);
  }, [cover]);
  useEffect(() => {
    if (view?.phase === "lobby") setAccent(null);
  }, [view?.phase]);
  useEffect(() => () => setAccent(null), []);

  if (entry === "not-found") return <Message title="Ce salon n'existe pas" text="Le code est peut-être erroné, ou le salon a été fermé." />;
  if (entry === "kicked") return <Message title="Tu as été exclu du salon" text="L'hôte t'a retiré de la partie." />;
  if (entry === "need-name") return <JoinGate code={code} error={error} onJoin={join} />;
  if (!view) return <Message title="Connexion au salon…" />;

  const playing = !["lobby", "preparing", "finished"].includes(view.phase);
  return (
    <div className="relative isolate flex min-h-dvh flex-col overflow-x-clip">
      <Backdrop cover={cover} strong={playing} />
      <header className="mx-auto flex w-full max-w-6xl items-center gap-2 px-4 py-3 lg:px-8">
        <Logo />
        <span className="flex-1" />
        <Volume />
        <button aria-label="Quitter le salon" title="Quitter le salon"
          className="grid size-11 place-items-center rounded-lg text-muted hover:bg-card hover:text-ink"
          onClick={() => {
            getSocket().emit("room:leave");
            router.push("/");
          }}>
          <LogOut size={19} />
        </button>
      </header>
      {!online && <p role="status" className="bg-bad/15 py-2 text-center text-sm font-semibold text-bad">Connexion perdue, nouvelle tentative…</p>}
      {playing && <SoundGate />}
      {view.phase === "finished" ? <Summary view={view} onReplay={() => void request("game:reset").catch(() => {})} />
        : playing ? <Game view={view} vocab={vocab} />
        : view.match ? <MatchIntro view={view} />
        : <Lobby view={view} />}
    </div>
  );
}

/** Fond teinté par la dernière pochette révélée. Pendant la manche, il ne trahit rien. */
function Backdrop({ cover, strong }: { cover: string | null; strong: boolean }) {
  return (
    <div aria-hidden className="fixed inset-0 -z-10 bg-ground">
      {cover && <img src={cover} alt="" className="absolute inset-0 size-full scale-125 object-cover opacity-30 blur-3xl" />}
      <div className="absolute inset-0 transition-opacity duration-700"
        style={{ opacity: strong ? 0.2 : 0.09, background: "radial-gradient(80% 60% at 35% 30%, var(--accent), transparent 70%)" }} />
    </div>
  );
}

function Volume() {
  const [v, setV] = useState(0.8);
  useEffect(() => setV(Number(localStorage.getItem("deepcut:volume") ?? getVolume())), []);
  const change = (n: number) => {
    setV(n);
    setVolume(n);
  };
  return (
    <div className="flex items-center">
      <button aria-label={v ? "Couper le son" : "Remettre le son"} onClick={() => change(v ? 0 : 0.8)}
        className="grid size-11 place-items-center rounded-lg text-muted hover:bg-card hover:text-ink">
        {v ? <Volume2 size={20} /> : <VolumeX size={20} />}
      </button>
      <input type="range" min={0} max={1} step={0.05} value={v} onChange={(e) => change(Number(e.target.value))}
        aria-label="Volume" className="hidden w-24 accent-[var(--accent)] sm:block" />
    </div>
  );
}

/** Après un rechargement, le navigateur exige un geste avant de laisser jouer du son. */
function SoundGate() {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => void unlockAudio().then((ok) => setBlocked(!ok)), 300);
    return () => clearTimeout(t);
  }, []);
  if (!blocked) return null;
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-ground/85">
      <button autoFocus className="btn-primary min-h-14 px-8 text-lg"
        onClick={() => void unlockAudio().then(() => setBlocked(!isUnlocked()))}>
        <Volume2 size={22} /> Activer le son
      </button>
    </div>
  );
}

function JoinGate({ code, error, onJoin }: { code: string; error: string | null; onJoin: (name: string) => Promise<void> }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setName(loadName()), []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    void unlockAudio();
    saveName(name.trim());
    setBusy(true);
    await onJoin(name.trim());
    setBusy(false);
  }
  return (
    <Shell>
      <p className="text-muted">Tu rejoins le salon</p>
      <h1 className="text-5xl font-extrabold tracking-[0.06em]">{code}</h1>
      <form onSubmit={submit} className="mt-8 flex w-full flex-col gap-3">
        <input className="field text-center text-lg" autoFocus maxLength={20} value={name} onChange={(e) => setName(e.target.value)}
          placeholder="Ton pseudo" aria-label="Ton pseudo" autoComplete="nickname" />
        <button className="btn-primary min-h-14 text-lg" disabled={!name.trim() || busy}>Entrer</button>
        <ErrorText>{error}</ErrorText>
      </form>
    </Shell>
  );
}

function Message({ title, text }: { title: string; text?: string }) {
  return (
    <Shell>
      <h1 className="text-3xl font-extrabold">{title}</h1>
      {text && <><p className="mt-2 text-muted">{text}</p><Link href="/" className="btn-primary mt-8">Retour à l'accueil</Link></>}
    </Shell>
  );
}

const Shell = ({ children }: { children: ReactNode }) => (
  <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center px-4 text-center">{children}</main>
);
