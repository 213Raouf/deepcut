"use client";
import { Check, ChevronDown, Copy, Crown, Loader2, Plus, Share2, Trash2, UserX } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { fetchSession, request, type SessionInfo } from "@/lib/socket";
import {
  MAX_PLAYLISTS_PER_PLAYER, type BlendRule, type PlayerView, type PlaylistView, type RoomSettings, type RoomView, type TasteView,
} from "@/shared/types";
import { BlendStrip } from "./BlendStrip";
import { Avatar, ErrorText, plural, ProviderBadge, SECTIONS, Segmented, Toggle } from "./ui";

const RULES: Record<BlendRule, { label: string; hint: string }> = {
  balanced: { label: "Équilibré", hint: "Autant de sons pour chaque joueur." },
  common: { label: "En commun", hint: "Priorité aux sons et artistes présents chez au moins deux joueurs." },
  niche: { label: "Deep cut", hint: "Priorité aux morceaux les moins écoutés de chaque playlist." },
};

export function Lobby({ view }: { view: RoomView }) {
  const me = view.players.find((p) => p.id === view.me.id)!;
  const [error, setError] = useState<string | null>(null);
  const preparing = view.phase === "preparing";
  const { settings, pool } = view;
  const contributors = view.players.filter((p) => p.playlists.length).length;
  const blocker =
    !pool.total ? "Ajoutez au moins une playlist"
    : settings.mode === "who" && contributors < 2 ? "Il faut les playlists de deux joueurs"
    : settings.answer === "choice" && pool.total < 4 ? "Le QCM demande 4 morceaux"
    : null;

  const act = (event: Parameters<typeof request>[0], ...args: unknown[]) =>
    request(event, ...args).then(() => setError(null), (e: Error) => setError(e.message));

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-4 pb-32 lg:px-8 lg:pb-12">
      <Invite code={view.code} />
      <Mix view={view} />
      <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section>
          <h2 className="mb-4 text-xl font-bold">Joueurs <span className="tabular-nums text-muted">{view.players.length}/8</span></h2>
          <ul className="flex flex-col gap-3">
            {view.players.map((p) => (
              <PlayerRow key={p.id} player={p} mine={p.id === me.id} canKick={me.isHost && p.id !== me.id}
                onKick={() => void act("player:kick", { id: p.id })} disabled={preparing} code={view.code} />
            ))}
          </ul>
        </section>
        <section>
          <h2 className="mb-4 text-xl font-bold">Règles</h2>
          <Settings settings={settings} disabled={!me.isHost || preparing}
            onChange={(patch) => void act("room:settings", patch)} />
          {!me.isHost && <p className="mt-4 text-sm text-muted">Seul l'hôte peut changer les règles.</p>}
        </section>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-ground/95 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:static lg:mt-8 lg:border-0 lg:bg-transparent lg:p-0">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 lg:items-end">
          <ErrorText>{error ?? view.notice}</ErrorText>
          {me.isHost ? (
            <button className="btn-primary min-h-14 w-full text-lg lg:w-[360px]" disabled={!!blocker || preparing} onClick={() => void act("game:start")}>
              {preparing
                ? <><Loader2 className="animate-spin" size={20} /> Tirage des sons {view.preparing?.done}/{view.preparing?.total}</>
                : blocker ?? "Lancer la partie"}
            </button>
          ) : (
            <p className="py-3 text-center text-muted lg:text-right">
              {preparing ? "La partie démarre…" : "En attente du lancement par l'hôte."}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function Invite({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const link = () => `${location.origin}/r/${code}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(link());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      prompt("Copie ce lien pour inviter tes amis :", link());
    }
  }
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare("share" in navigator && matchMedia("(pointer: coarse)").matches), []);
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 pt-2">
      <div>
        <p className="text-sm text-muted">Code du salon</p>
        <p className="text-5xl font-extrabold tracking-[0.06em] tabular-nums sm:text-6xl">{code}</p>
      </div>
      <button className="btn-quiet"
        onClick={() => (canShare ? navigator.share({ title: "Deepcut", text: "Rejoins mon blind test", url: link() }).catch(() => {}) : void copy())}>
        {canShare ? <Share2 size={18} /> : copied ? <Check size={18} /> : <Copy size={18} />}
        {canShare ? "Inviter" : copied ? "Lien copié" : "Copier le lien d'invitation"}
      </button>
    </div>
  );
}

function Mix({ view }: { view: RoomView }) {
  const { pool, players } = view;
  const colors = useMemo(() => new Map(players.map((p) => [p.id, p.color])), [players]);
  const max = Math.max(1, ...pool.popularity);
  return (
    <section className="mt-8" aria-label="Mélange du salon">
      <BlendStrip mix={pool.mix} colors={colors} bars={72} height={84} />
      {pool.total === 0 ? (
        <p className="mt-3 text-muted">Chaque playlist ajoutée remplit le bac commun, à la couleur de son joueur.</p>
      ) : (
        <div className="mt-4 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <div>
            <p className="text-lg font-bold tabular-nums">
              {plural(pool.total, "morceau", "morceaux")}
              {pool.shared > 0 && <span className="font-medium text-muted">, dont {pool.shared} en commun</span>}
            </p>
            {pool.sharedArtists.length > 0 && (
              <p className="mt-0.5 text-sm text-muted">Artistes partagés : {pool.sharedArtists.join(", ")}</p>
            )}
            {pool.checked < pool.total && (
              <p className="mt-0.5 text-sm tabular-nums text-muted">Recherche des extraits : {pool.checked}/{pool.total}</p>
            )}
          </div>
          {pool.checked > 0 && (
            <div role="img" aria-label={`Popularité, du plus obscur au plus connu : ${pool.popularity.join(", ")} morceaux`}
              className="flex items-end gap-2 text-xs text-muted">
              <span>Obscur</span>
              <span className="flex h-9 items-end gap-1">
                {pool.popularity.map((n, i) => (
                  <span key={i} className="w-5 rounded-t-[3px] bg-muted/70 transition-[height] duration-500"
                    style={{ height: `${Math.max(6, (n / max) * 100)}%` }} title={plural(n, "morceau", "morceaux")} />
                ))}
              </span>
              <span>Tube</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function PlayerRow({ player: p, mine, canKick, onKick, disabled, code }: {
  player: PlayerView; mine: boolean; canKick: boolean; onKick: () => void; disabled: boolean; code: string;
}) {
  return (
    <li className="rounded-2xl bg-card p-4">
      <div className="flex items-center gap-3">
        <Avatar player={p} />
        <span className="flex min-w-0 flex-1 items-center gap-1.5 font-bold">
          <span className="truncate">{p.name}</span>
          {mine && <span className="font-medium text-muted">(toi)</span>}
          {p.isHost && <Crown size={14} className="shrink-0 text-muted" aria-label="Hôte" />}
        </span>
        {!p.connected && <span className="text-sm text-muted">Déconnecté</span>}
        {canKick && (
          <button onClick={onKick} aria-label={`Exclure ${p.name}`} className="grid size-11 place-items-center rounded-lg text-muted hover:bg-line hover:text-ink">
            <UserX size={18} />
          </button>
        )}
      </div>
      {p.playlists.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1">
          {p.playlists.map((l) => (
            <li key={l.id} className="rounded-lg bg-raised">
              <div className="flex min-h-11 items-center gap-3 pl-3 pr-1">
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{l.name}</span>
              <span className="shrink-0 text-xs tabular-nums text-muted">{l.trackCount} sons</span>
              <ProviderBadge provider={l.provider} />
              {mine ? (
                <button disabled={disabled} onClick={() => void request("playlist:remove", { id: l.id }).catch(() => {})}
                  aria-label={`Retirer ${l.name}`} className="grid size-10 place-items-center rounded-lg text-muted hover:text-ink">
                  <Trash2 size={16} />
                </button>
              ) : <span className="w-2" />}
              </div>
              {l.sections && <Sections playlist={l} disabled={!mine || disabled} />}
            </li>
          ))}
        </ul>
      )}
      {mine && p.playlists.length < MAX_PLAYLISTS_PER_PLAYER && <AddPlaylist disabled={disabled} code={code} first={!p.playlists.length} />}
      {!mine && !p.playlists.length && <p className="mt-2 text-sm text-muted">Pas encore de playlist.</p>}
    </li>
  );
}

/** Les facettes d'un compte importé ; son propriétaire choisit lesquelles entrent dans la partie. */
function Sections({ playlist, disabled }: { playlist: PlaylistView; disabled: boolean }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="px-3 pb-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Sources de ${playlist.name}`}>
        {playlist.sections!.map((s) => (
          <button key={s.id} type="button" disabled={disabled} aria-pressed={s.on}
            onClick={() => request("playlist:section", { id: playlist.id, section: s.id, on: !s.on })
              .then(() => setError(null), (e: Error) => setError(e.message))}
            className={`flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition disabled:cursor-default
              ${s.on ? "border-line bg-line text-ink" : "border-dashed border-line text-muted line-through"}`}>
            {SECTIONS[s.id].label}<span className="text-xs tabular-nums text-muted">{s.count}</span>
          </button>
        ))}
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

function AddPlaylist({ disabled, code, first }: { disabled: boolean; code: string; first: boolean }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [likes, setLikes] = useState(0);

  useEffect(() => {
    fetchSession().then(setSession, () => null);
    request<TasteView>("taste:get").then((t) => setLikes(t.likes.length), () => null);
    const q = new URLSearchParams(location.search).get("spotify");
    if (!q) return;
    if (q === "refus") setError("Connexion Spotify annulée.");
    if (q === "erreur") setError("Spotify a refusé la connexion. Tant que l'app est en mode développement, seuls les comptes déclarés y ont accès : utilise un lien.");
    history.replaceState(null, "", location.pathname);
  }, []);

  async function addTaste() {
    setBusy(true);
    await request("playlist:taste").then(() => setError(null), (e: Error) => setError(e.message));
    setBusy(false);
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await request<PlaylistView>("playlist:link", { url });
      setUrl("");
    } catch (x) {
      setError((x as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 flex flex-col gap-2">
      <form onSubmit={add} className="flex gap-2">
        <input className="field" value={url} onChange={(e) => setUrl(e.target.value)} disabled={disabled || busy} inputMode="url"
          aria-label="Lien de playlist" placeholder={first ? "Lien de playlist ou de profil" : "Ajouter une autre source"} />
        <button className={`${first ? "btn-primary" : "btn-quiet bg-line"} min-h-12 shrink-0`} disabled={disabled || busy || !url.trim()}>
          {busy ? <Loader2 size={18} className="animate-spin" /> : <Plus size={18} />}Ajouter
        </button>
      </form>
      <ErrorText>{error}</ErrorText>
      {first && !error && (
        <p className="text-sm text-muted">
          Une playlist publique Spotify, YouTube ou Deezer. Ou ton profil Deezer{session?.lastfm && " ou Last.fm"}, pour
          tout importer d'un coup : favoris, artistes suivis, albums.
        </p>
      )}
      {likes > 0 && (
        <button className="btn-quiet bg-line text-sm" disabled={disabled || busy} onClick={() => void addTaste()}>
          Utiliser mon profil musical ({plural(likes, "artiste")})
        </button>
      )}
      {session?.spotify.enabled && (session.spotify.connected
        ? <SpotifySources name={session.spotify.name} disabled={disabled} onError={setError} onGone={() => setSession({ ...session, spotify: { ...session.spotify, connected: false } })} />
        : <a className="btn-quiet bg-line text-sm" href={`/api/spotify/login?next=/r/${code}`}>Connecter mon compte Spotify</a>)}
    </div>
  );
}

function SpotifySources({ name, disabled, onError, onGone }: {
  name: string | null; disabled: boolean; onError: (e: string | null) => void; onGone: () => void;
}) {
  const [sources, setSources] = useState<{ id: string; name: string; count: number | null }[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch("/api/spotify/sources").then(async (r) => {
      const body = await r.json();
      if (r.ok) return setSources(body.sources);
      onError(body.error);
      if (r.status === 401) onGone();
    }, () => onError("Spotify ne répond pas."));
  }, []);
  const load = (source: string) => {
    setBusy(true);
    request("playlist:spotify", { source })
      .then(() => onError(null), (x: Error) => onError(x.message)).finally(() => setBusy(false));
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button className="btn-quiet w-full bg-line text-sm" disabled={disabled || busy} onClick={() => load("profile")}>
        {busy && <Loader2 size={16} className="animate-spin" />}Explorer tout mon compte Spotify
      </button>
      <select className="field min-w-0 flex-1 text-sm" value="" disabled={disabled || busy || !sources} aria-label="Mes playlists Spotify"
        onChange={(e) => load(e.target.value)}>
        <option value="" disabled>{busy ? "Import en cours…" : sources ? `Playlists de ${name}` : "Chargement de tes playlists…"}</option>
        {sources?.map((s) => <option key={s.id} value={s.id}>{s.name}{s.count !== null ? ` (${s.count})` : ""}</option>)}
      </select>
      <button className="btn shrink-0 px-2 text-sm text-muted hover:text-ink"
        onClick={() => void fetch("/api/spotify/disconnect", { method: "POST" }).then(onGone)}>Déconnecter</button>
    </div>
  );
}

function Settings({ settings: s, disabled, onChange }: {
  settings: RoomSettings; disabled: boolean; onChange: (p: Partial<RoomSettings>) => void;
}) {
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-2" role="group" aria-label="Mode de jeu">
        {([
          ["classic", "Classique", "Trouver l'artiste et le titre."],
          ["who", "Qui écoute ça ?", "Deviner aussi de quelle playlist vient le son."],
        ] as const).map(([mode, title, hint]) => (
          <button key={mode} disabled={disabled} aria-pressed={s.mode === mode} onClick={() => onChange({ mode })}
            className={`rounded-xl border p-4 text-left transition ${s.mode === mode ? "border-accent bg-accent/10" : "border-line enabled:hover:border-muted"}`}>
            <span className="block font-bold">{title}</span>
            <span className="mt-0.5 block text-sm text-muted">{hint}</span>
          </button>
        ))}
      </div>
      <div>
        <Segmented label="Mélange" value={s.rule} disabled={disabled} onChange={(rule) => onChange({ rule })}
          options={(Object.keys(RULES) as BlendRule[]).map((value) => ({ value, label: RULES[value].label }))} />
        <p className="mt-2 text-sm text-muted">{RULES[s.rule].hint}</p>
      </div>
      <Segmented label="Nombre de sons" value={s.rounds} disabled={disabled} onChange={(rounds) => onChange({ rounds })}
        options={[5, 10, 15, 20, 30].map((value) => ({ value, label: String(value) }))} />
      <details className="group">
        <summary className="flex min-h-11 list-none items-center justify-between font-semibold [&::-webkit-details-marker]:hidden">
          Options avancées <ChevronDown size={18} className="text-muted transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-3 flex flex-col gap-5">
          <Segmented label="Durée d'une manche" value={s.duration} disabled={disabled} onChange={(duration) => onChange({ duration })}
            options={[10, 15, 20, 30].map((value) => ({ value, label: `${value} s` }))} />
          <Segmented label="Réponse" value={s.answer} disabled={disabled} onChange={(answer) => onChange({ answer })}
            options={[{ value: "text", label: "Saisie libre" }, { value: "choice", label: "QCM" }]} />
          {s.answer === "text" && (
            <>
              <Segmented label="À trouver" value={s.target} disabled={disabled} onChange={(target) => onChange({ target })}
                options={[{ value: "both", label: "Les deux" }, { value: "artist", label: "Artiste" }, { value: "title", label: "Titre" }]} />
              <Toggle label="Suggestions" hint="Propose des artistes et titres du salon pendant la saisie." checked={s.suggestions}
                disabled={disabled} onChange={(suggestions) => onChange({ suggestions })} />
            </>
          )}
          <Toggle label="Sons rares via YouTube" hint="Pour les morceaux absents des catalogues officiels." checked={s.youtube}
            disabled={disabled} onChange={(youtube) => onChange({ youtube })} />
        </div>
      </details>
    </div>
  );
}
