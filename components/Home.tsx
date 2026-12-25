"use client";
import { ChevronRight, Loader2, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { unlockAudio } from "@/lib/audio";
import { loadName, saveName } from "@/lib/player-name";
import { getSocket, request } from "@/lib/socket";
import { PLAYER_COLORS, type TasteView } from "@/shared/types";
import { BlendStrip } from "./BlendStrip";
import { Logo } from "./Logo";
import { ErrorText, plural, styleLabel } from "./ui";

/* Illustration : trois playlists qui arrivent l'une après l'autre dans le bac commun. */
const DEMO = [
  { id: "a", name: "Ta playlist", color: PLAYER_COLORS[0] },
  { id: "b", name: "Celle d'Inès", color: PLAYER_COLORS[1] },
  { id: "c", name: "Celle de Malik", color: PLAYER_COLORS[4] },
];
const COLORS = new Map(DEMO.map((d) => [d.id, d.color as string]));
const STEPS = [
  [{ owners: ["a"], count: 1 }],
  [{ owners: ["a"], count: 5 }, { owners: ["b"], count: 5 }, { owners: ["a", "b"], count: 2 }],
  [{ owners: ["a"], count: 5 }, { owners: ["b"], count: 5 }, { owners: ["c"], count: 5 }, { owners: ["a", "b"], count: 1 },
    { owners: ["b", "c"], count: 1 }, { owners: ["a", "c"], count: 1 }],
];

export function Home() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [taste, setTaste] = useState<TasteView | null>(null);

  useEffect(() => {
    setName(loadName());
    const s = getSocket();
    if (s.connected) s.emit("room:leave");
    request<TasteView>("taste:get").then(setTaste, () => null);
    const timers = [setTimeout(() => setStep(1), 900), setTimeout(() => setStep(2), 2000)];
    return () => timers.forEach(clearTimeout);
  }, []);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Choisis d'abord un pseudo.");
    void unlockAudio();
    saveName(name.trim());
    setBusy(true);
    setError(null);
    try {
      const room = await request<{ code: string }>("room:create", { name });
      router.push(`/r/${room.code}`);
    } catch (x) {
      setError((x as Error).message);
      setBusy(false);
    }
  }

  function join(e: FormEvent) {
    e.preventDefault();
    if (name.trim()) saveName(name.trim());
    if (code.length === 6) router.push(`/r/${code}`);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-6xl flex-col px-4 py-5 lg:px-8">
      <Logo large />
      <div className="my-auto grid items-center gap-x-16 gap-y-10 py-10 lg:grid-cols-[1.15fr_1fr]">
        <div className="min-w-0">
          <h1 className="text-[clamp(2.5rem,6.5vw,4.75rem)] font-extrabold leading-[0.98] tracking-[-0.045em]">
            Vos playlists, un seul blind test.
          </h1>
          <p className="mt-5 max-w-md text-lg text-muted">
            Chacun colle la sienne, Deepcut les mélange et vous devinez les sons des autres. Rap underground et raretés compris.
          </p>
          <BlendStrip className="mt-10" mix={STEPS[step]!} colors={COLORS} bars={54} height={96} />
          <ul aria-hidden className="mt-3 flex flex-wrap gap-x-5 text-sm text-muted">
            {DEMO.map((d, i) => (
              <li key={d.id} className="flex items-center gap-2 transition-opacity duration-500" style={{ opacity: i <= step ? 1 : 0 }}>
                <span className="size-2.5 rounded-[3px]" style={{ background: d.color }} />{d.name}
              </li>
            ))}
          </ul>
        </div>
        <div className="w-full min-w-0 max-w-md rounded-3xl bg-card p-6 lg:justify-self-end">
          <form onSubmit={create} className="flex flex-col gap-3">
            <label className="text-sm font-medium text-muted" htmlFor="name">Ton pseudo</label>
            <input id="name" className="field" maxLength={20} value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" />
            <button className="btn-primary min-h-16 text-xl" disabled={busy}>
              {busy && <Loader2 size={20} className="animate-spin" />}Créer un salon
            </button>
            <button type="button" className="btn-quiet min-h-14 bg-line text-lg" onClick={() => {
              if (name.trim()) saveName(name.trim());
              router.push("/jouer");
            }}><Zap size={19} /> Partie rapide</button>
            <ErrorText>{error}</ErrorText>
          </form>
          <form onSubmit={join} className="mt-5 border-t border-line pt-5">
            <label className="text-sm font-medium text-muted" htmlFor="code">Rejoindre avec un code</label>
            <div className="mt-3 flex gap-2">
              <input id="code" className="field text-lg font-bold uppercase tracking-[0.18em]" value={code} maxLength={6}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                autoComplete="off" autoCapitalize="characters" spellCheck={false} />
              <button className="btn-quiet min-h-12 bg-line" disabled={code.length !== 6}>Rejoindre</button>
            </div>
          </form>
          <Link href="/profil" className="mt-5 flex min-h-14 items-center gap-3 border-t border-line pt-5">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{taste?.swipes ? "Ton profil musical" : "Crée ton profil musical"}</span>
              <span className="block truncate text-sm text-muted">
                {taste?.styles.length
                  ? `${taste.styles.slice(0, 2).map((s) => styleLabel(s.style)).join(", ")} · ${plural(taste.likes.length, "artiste")}`
                  : "Swipe des artistes, on trouve des joueurs comme toi."}
              </span>
            </span>
            <ChevronRight size={20} className="shrink-0 text-muted" />
          </Link>
        </div>
      </div>
    </main>
  );
}
