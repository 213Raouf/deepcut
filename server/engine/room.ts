import {
  DEFAULT_SETTINGS, ERR_NEED_NAME, MAX_PLAYERS, MAX_PLAYLISTS_PER_PLAYER, PLAYER_COLORS,
  type GuessFeedback, type MatchView, type Phase, type PlaylistView, type PoolView, type ProfileSection, type Provider, type RevealView,
  type RoomSettings, type RoomView, type RoundAudio, type RoundChoice, type SummaryView, type TrackSummary,
  type Vocabulary,
} from "../../shared/types";
import { coreTitle, matchGuess, titleTargets } from "../../shared/text";
import { UserError } from "../providers/http";
import { foundTrack, isComplete, scoreRound, type RoundAnswer } from "./scoring";
import { pickDecoys } from "./decoys";
import { pickRounds, shuffle, type Rng } from "./select";
import { mergePools, sharedArtists, type PoolTrack, type Track } from "./track";

export interface RoomPlaylist {
  id: string;
  provider: Provider;
  name: string;
  tracks: Track[];
  /** Compte importé en entier : ses morceaux portent une section, que le joueur peut couper. */
  profile?: boolean;
  off?: ProfileSection[];
}

const activeTracks = (l: RoomPlaylist) =>
  l.off?.length ? l.tracks.filter((t) => !t.origin || !l.off!.includes(t.origin)) : l.tracks;

const SECTIONS: ProfileSection[] = ["favorites", "top", "artists", "albums", "playlists"];

function playlistView(l: RoomPlaylist): PlaylistView {
  return {
    id: l.id, provider: l.provider, name: l.name, trackCount: activeTracks(l).length,
    sections: !l.profile ? null : SECTIONS.flatMap((id) => {
      const count = l.tracks.filter((t) => t.origin === id).length;
      return count ? [{ id, count, on: !l.off?.includes(id) }] : [];
    }),
  };
}

export interface RoomPlayer {
  id: string;
  /** Identifiant de session, jamais envoyé aux autres joueurs. */
  sid: string;
  name: string;
  color: string;
  connected: boolean;
  score: number;
  streak: number;
  bestStreak: number;
  playlists: RoomPlaylist[];
}

/** Partie rapide : composée par le serveur, sans hôte, fermée aux nouveaux venus. */
export interface RoomMatch {
  kind: MatchView["kind"];
  /** Ressemblances croisées : joueur → autre joueur. */
  others: Record<string, MatchView["others"]>;
}

const MATCH_SETTINGS: Partial<RoomSettings> = { rounds: 8, duration: 12, answer: "choice", youtube: false };

interface PlayedRound {
  pick: PoolTrack;
  answers: Record<string, RoundAnswer>;
  points: Record<string, number>;
}

export interface RoomSnapshot {
  code: string;
  hostId: string;
  settings: RoomSettings;
  phase: Phase;
  players: RoomPlayer[];
  played: string[];
  rounds: PoolTrack[];
  index: number;
  history: PlayedRound[];
  match?: RoomMatch | null;
}

export interface RoomDeps {
  /** L'état a changé : renvoyer une vue à chaque joueur. */
  changed(room: Room): void;
  vocabulary(room: Room, v: Vocabulary): void;
  playable(p: PoolTrack, youtube: boolean): Promise<boolean>;
  loadAudio(p: PoolTrack, youtube: boolean): Promise<RoundAudio | null>;
  /** Morceaux d'artistes voisins, pour des propositions de QCM crédibles. */
  neighbours(t: Track, level: number): Promise<Track[]>;
  coverUrl(remote: string | undefined): string | null;
  finished(room: Room): void;
  rng: Rng;
  randomId(): string;
}

export const READY_TIMEOUT = 7000;
export const COUNTDOWN = 3200;
export const NEXT_DELAY = 1200;
export const REVEAL_MS = 9000;
/** Plus nerveux en partie rapide. */
const MATCH_REVEAL_MS = 5000;
/** Marge pour une réponse envoyée à la dernière seconde. */
const GRACE = 250;
const HOST_GRACE = 15_000;
const LOBBY_GRACE = 60_000;

const label = (t: Track) => t.artists.join(", ");
const answerTitle = (t: Track) => coreTitle(t.title);

export class Room {
  hostId = "";
  phase: Phase = "lobby";
  settings: RoomSettings = { ...DEFAULT_SETTINGS };
  players: RoomPlayer[] = [];
  history: PlayedRound[] = [];

  private played = new Set<string>();
  private rounds: PoolTrack[] = [];
  private index = 0;
  private audio: RoundAudio | null = null;
  private nextAudio: { index: number; promise: Promise<RoundAudio | null>; near: Promise<Track[]> } | null = null;
  /** Titres déjà proposés dans la partie : une mauvaise réponse ne revient pas. */
  private offered = new Set<string>();
  private choices: { view: RoundChoice; correct: boolean }[] | null = null;
  private answers = new Map<string, RoundAnswer>();
  private ready = new Set<string>();
  private startsAt: number | null = null;
  private endsAt: number | null = null;
  private nextAt = 0;
  private preparing: { done: number; total: number } | null = null;
  private notice: string | null = null;
  private timer: NodeJS.Timeout | null = null;
  private graces = new Map<string, NodeJS.Timeout>();
  private poolCache: PoolTrack[] | null = null;
  /** Incrémenté à chaque changement de partie, pour ignorer les tâches asynchrones périmées. */
  private epoch = 0;

  constructor(readonly code: string, private deps: RoomDeps, readonly match: RoomMatch | null = null) {
    if (match) this.settings = { ...this.settings, ...MATCH_SETTINGS, rule: match.kind === "style" ? "common" : "balanced" };
  }

  /* ---------- Joueurs ---------- */

  playerBySid(sid: string) {
    return this.players.find((p) => p.sid === sid);
  }

  join(sid: string, name: string | undefined): RoomPlayer {
    const existing = this.playerBySid(sid);
    if (existing) {
      if (name) existing.name = name;
      this.connect(existing);
      return existing;
    }
    if (this.match && this.phase !== "lobby") throw new UserError("Cette partie rapide est déjà lancée.");
    if (!name) throw new UserError(ERR_NEED_NAME);
    if (this.players.length >= MAX_PLAYERS) throw new UserError(`Ce salon est complet (${MAX_PLAYERS} joueurs).`);
    const color = PLAYER_COLORS.find((c) => !this.players.some((p) => p.color === c)) ?? PLAYER_COLORS[0];
    const player: RoomPlayer = {
      id: this.deps.randomId(), sid, name, color, connected: true,
      score: 0, streak: 0, bestStreak: 0, playlists: [],
    };
    this.players.push(player);
    if (!this.hostId && !this.match) this.hostId = player.id;
    this.deps.changed(this);
    return player;
  }

  private connect(p: RoomPlayer) {
    p.connected = true;
    clearTimeout(this.graces.get(p.id));
    this.graces.delete(p.id);
    this.deps.changed(this);
  }

  disconnect(id: string) {
    const p = this.players.find((x) => x.id === id);
    if (!p) return;
    p.connected = false;
    clearTimeout(this.graces.get(id));
    this.graces.set(id, setTimeout(() => {
      if (p.connected) return;
      if (this.hostId === id) this.passHost();
      this.graces.set(id, setTimeout(() => {
        // En partie, on garde la place : le joueur peut revenir jusqu'au classement final.
        if (!p.connected && this.phase === "lobby") this.remove(id);
      }, LOBBY_GRACE - HOST_GRACE));
      this.deps.changed(this);
    }, HOST_GRACE));
    this.checkProgress();
    this.deps.changed(this);
  }

  private passHost() {
    const next = this.players.find((p) => p.connected && p.id !== this.hostId);
    if (next) this.hostId = next.id;
  }

  remove(id: string) {
    clearTimeout(this.graces.get(id));
    this.graces.delete(id);
    if (this.hostId === id) this.passHost();
    this.players = this.players.filter((p) => p.id !== id);
    if (this.hostId === id) this.hostId = this.players[0]?.id ?? "";
    this.answers.delete(id);
    this.poolCache = null;
    this.checkProgress();
    this.deps.changed(this);
  }

  kick(by: string, id: string) {
    this.requireHost(by);
    if (by === id) throw new UserError("Tu ne peux pas t'exclure toi-même.");
    this.remove(id);
  }

  private requireHost(id: string) {
    if (id !== this.hostId) throw new UserError("Seul l'hôte du salon peut faire ça.");
  }

  /* ---------- Lobby ---------- */

  updateSettings(by: string, patch: Partial<RoomSettings>) {
    this.requireHost(by);
    if (this.phase !== "lobby") throw new UserError("La partie est en cours.");
    this.settings = { ...this.settings, ...patch };
    this.notice = null;
    this.deps.changed(this);
  }

  canAddPlaylist(id: string) {
    const p = this.player(id);
    if (this.phase !== "lobby") throw new UserError("Attends la fin de la partie pour ajouter une playlist.");
    if (p.playlists.length >= MAX_PLAYLISTS_PER_PLAYER) {
      throw new UserError(`${MAX_PLAYLISTS_PER_PLAYER} playlists maximum par joueur.`);
    }
  }

  addPlaylist(id: string, playlist: RoomPlaylist): PlaylistView {
    this.canAddPlaylist(id);
    this.player(id).playlists.push(playlist);
    this.poolCache = null;
    this.notice = null;
    this.deps.changed(this);
    return playlistView(playlist);
  }

  removePlaylist(playerId: string, playlistId: string) {
    if (this.phase !== "lobby") throw new UserError("La partie est en cours.");
    const p = this.player(playerId);
    p.playlists = p.playlists.filter((x) => x.id !== playlistId);
    this.poolCache = null;
    this.deps.changed(this);
  }

  toggleSection(playerId: string, playlistId: string, section: ProfileSection, on: boolean) {
    if (this.phase !== "lobby") throw new UserError("La partie est en cours.");
    const list = this.player(playerId).playlists.find((x) => x.id === playlistId);
    if (!list?.profile) throw new UserError("Compte introuvable.");
    const off = (list.off ?? []).filter((s) => s !== section);
    if (!on) off.push(section);
    if (!activeTracks({ ...list, off }).length) throw new UserError("Garde au moins une source active.");
    list.off = off;
    this.poolCache = null;
    this.deps.changed(this);
  }

  private player(id: string): RoomPlayer {
    const p = this.players.find((x) => x.id === id);
    if (!p) throw new UserError("Tu n'es plus dans ce salon.");
    return p;
  }

  pool(): PoolTrack[] {
    this.poolCache ??= mergePools(
      this.players.flatMap((p) => p.playlists.map((l) => ({ owner: p.id, tracks: activeTracks(l) }))));
    return this.poolCache;
  }

  /** Prévient que des morceaux ont été vérifiés en tâche de fond. */
  tracksChecked() {
    this.poolCache = null;
    if (this.phase === "lobby") this.deps.changed(this);
  }

  /* ---------- Partie ---------- */

  async start(by: string) {
    this.requireHost(by);
    await this.launch();
  }

  /** Démarre sans contrôle d'hôte : utilisé par les parties rapides. */
  async launch() {
    if (this.phase !== "lobby") throw new UserError("La partie est déjà lancée.");
    const pool = this.pool();
    const owners = this.players.filter((p) => p.playlists.length).map((p) => p.id);
    if (!pool.length) throw new UserError("Ajoutez au moins une playlist avant de lancer.");
    if (this.settings.mode === "who" && owners.length < 2) {
      throw new UserError("« Qui écoute ça ? » demande les playlists d'au moins deux joueurs.");
    }
    if (this.settings.answer === "choice" && pool.length < 4) {
      throw new UserError("Le QCM demande au moins 4 morceaux.");
    }

    const epoch = ++this.epoch;
    const total = Math.min(this.settings.rounds, pool.length);
    this.phase = "preparing";
    this.preparing = { done: 0, total };
    this.notice = null;
    this.history = [];
    for (const p of this.players) Object.assign(p, { score: 0, streak: 0, bestStreak: 0 });
    this.offered.clear();
    this.deps.changed(this);

    const picks = await pickRounds(pool, {
      owners, rule: this.settings.rule, count: total, played: this.played, rng: this.deps.rng,
      playable: (p) => (this.epoch === epoch ? this.deps.playable(p, this.settings.youtube) : Promise.resolve(true)),
      onProgress: (done) => {
        if (this.epoch !== epoch) return;
        this.preparing = { done, total };
        this.deps.changed(this);
      },
    });
    if (this.epoch !== epoch) return;
    this.preparing = null;
    if (!picks.length) {
      this.phase = "lobby";
      this.notice = "Aucun extrait audio trouvé pour ces playlists. Essayez-en une autre.";
      this.deps.changed(this);
      return;
    }
    this.rounds = picks;
    this.deps.vocabulary(this, this.vocabulary());
    await this.loadRound(0);
  }

  vocabulary(): Vocabulary {
    const artists = new Set<string>();
    const tracks = new Map<string, [string, string]>();
    for (const { track } of [...this.pool(), ...this.rounds]) {
      track.artists.forEach((a) => artists.add(a));
      const title = answerTitle(track);
      tracks.set(`${title}|${track.artists[0]}`, [title, label(track)]);
    }
    return {
      artists: [...artists].sort((a, b) => a.localeCompare(b)),
      tracks: [...tracks.values()].sort((a, b) => a[0].localeCompare(b[0])),
    };
  }

  private later(ms: number, fn: () => void) {
    if (this.timer) clearTimeout(this.timer);
    const epoch = this.epoch;
    this.timer = setTimeout(() => {
      if (this.epoch === epoch) fn();
    }, ms);
  }

  private fetchAudio(index: number): Promise<RoundAudio | null> {
    if (this.nextAudio?.index === index) return this.nextAudio.promise;
    const pick = this.rounds[index];
    const promise = pick
      ? this.deps.loadAudio(pick, this.settings.youtube).catch(() => null)
      : Promise.resolve(null);
    const near = pick && this.settings.answer === "choice"
      ? this.deps.neighbours(pick.track, this.level(index)).catch(() => []) : Promise.resolve([]);
    this.nextAudio = { index, promise, near };
    return promise;
  }

  /** Difficulté des propositions, de 0 au premier son à 1 au dernier. */
  private level = (index: number) => (this.rounds.length > 1 ? index / (this.rounds.length - 1) : 0.5);

  private async makeChoices(index: number): Promise<{ view: RoundChoice; correct: boolean }[]> {
    const pick = this.rounds[index]!;
    const near = this.nextAudio?.index === index ? await this.nextAudio.near : [];
    const gone = new Set([...this.offered, ...this.rounds.slice(0, index).map((r) => r.track.title)]);
    const options = [
      ...this.pool().filter((p) => p !== pick).map((p) => ({ track: p.track, home: p.owners.some((o) => pick.owners.includes(o)) })),
      ...near.map((track) => ({ track })),
    ];
    const fresh = options.filter((o) => !gone.has(o.track.title));
    const decoys = pickDecoys(pick.track, fresh.length >= 3 ? fresh : options, this.level(index), this.deps.rng);
    decoys.forEach((d) => this.offered.add(d.title));
    const view = (t: Track): RoundChoice => ({ id: this.deps.randomId(), title: answerTitle(t), artist: label(t) });
    return shuffle([{ view: view(pick.track), correct: true }, ...decoys.map((d) => ({ view: view(d), correct: false }))], this.deps.rng);
  }

  private async loadRound(index: number): Promise<void> {
    const epoch = this.epoch;
    this.phase = "loading";
    this.index = index;
    this.audio = null;
    this.startsAt = this.endsAt = null;
    this.answers.clear();
    this.ready.clear();
    this.choices = null;
    this.deps.changed(this);

    const audio = await this.fetchAudio(index);
    if (this.epoch !== epoch) return;
    if (!audio) {
      // Extrait disparu entre-temps : la manche est retirée, pas jouée dans le vide.
      this.nextAudio = null;
      this.rounds.splice(index, 1);
      if (index < this.rounds.length) return this.loadRound(index);
      return this.history.length ? this.finish() : this.abort("Les extraits audio sont indisponibles pour le moment.");
    }
    if (this.settings.answer === "choice") {
      const choices = await this.makeChoices(index);
      if (this.epoch !== epoch) return;
      this.choices = choices;
    }
    this.audio = audio;
    this.later(READY_TIMEOUT, () => this.beginRound());
    this.deps.changed(this);
  }

  markReady(playerId: string, index: number) {
    if (this.phase !== "loading" || !this.audio || index !== this.index) return;
    this.ready.add(playerId);
    this.checkProgress();
  }

  private beginRound() {
    const delay = this.history.length === 0 ? COUNTDOWN : NEXT_DELAY;
    this.phase = "playing";
    this.startsAt = Date.now() + delay;
    this.endsAt = this.startsAt + this.settings.duration * 1000;
    this.later(delay + this.settings.duration * 1000 + GRACE, () => this.endRound());
    this.deps.changed(this);
    if (this.index + 1 < this.rounds.length) void this.fetchAudio(this.index + 1);
  }

  /** Avance dès que tous les joueurs connectés sont prêts ou ont tout trouvé. */
  private checkProgress() {
    const active = this.players.filter((p) => p.connected);
    if (!active.length) return;
    if (this.phase === "loading" && this.audio && active.every((p) => this.ready.has(p.id))) this.beginRound();
    if (this.phase === "playing" && active.every((p) => isComplete(this.answers.get(p.id), this.settings))) {
      this.later(500, () => this.endRound());
    }
  }

  /** Vérifie que la réponse est recevable et renvoie le temps écoulé. */
  private openAnswer(playerId: string, index: number): { answer: RoundAnswer; ms: number } {
    this.player(playerId);
    const now = Date.now();
    if (this.phase !== "playing" || index !== this.index || now < this.startsAt! || now > this.endsAt! + GRACE) {
      throw new UserError("La manche est terminée.");
    }
    let answer = this.answers.get(playerId);
    if (!answer) this.answers.set(playerId, (answer = {}));
    return { answer, ms: Math.min(now - this.startsAt!, this.settings.duration * 1000) };
  }

  guessText(playerId: string, index: number, text: string): GuessFeedback {
    if (this.settings.answer !== "text") throw new UserError("Cette partie se joue en QCM.");
    const { answer, ms } = this.openAnswer(playerId, index);
    const { track } = this.rounds[this.index]!;
    const wantsArtist = this.settings.target !== "title" && answer.artistMs === undefined;
    const wantsTitle = this.settings.target !== "artist" && answer.titleMs === undefined;
    const artist = wantsArtist ? matchGuess(text, track.artists) : "miss";
    const title = wantsTitle ? matchGuess(text, titleTargets(track.title)) : "miss";
    if (artist === "hit") answer.artistMs = ms;
    if (title === "hit") answer.titleMs = ms;
    if (artist === "hit" || title === "hit") {
      this.checkProgress();
      this.deps.changed(this);
    }
    return {
      artist: artist === "hit", title: title === "hit",
      close: artist !== "hit" && title !== "hit" && (artist === "close" || title === "close"),
    };
  }

  guessChoice(playerId: string, index: number, choiceId: string) {
    const { answer, ms } = this.openAnswer(playerId, index);
    const choice = this.choices?.find((c) => c.view.id === choiceId);
    if (!choice) throw new UserError("Réponse inconnue.");
    if (answer.choiceId) throw new UserError("Ta réponse est déjà enregistrée.");
    Object.assign(answer, { choiceId, choiceOk: choice.correct, choiceMs: ms });
    this.checkProgress();
    this.deps.changed(this);
  }

  guessWho(playerId: string, index: number, whoId: string) {
    if (this.settings.mode !== "who") throw new UserError("Ce n'est pas le mode de jeu en cours.");
    const { answer } = this.openAnswer(playerId, index);
    if (!this.contributors().includes(whoId)) throw new UserError("Joueur inconnu.");
    if (answer.whoId) throw new UserError("Ta réponse est déjà enregistrée.");
    answer.whoId = whoId;
    answer.whoOk = this.rounds[this.index]!.owners.includes(whoId);
    this.checkProgress();
    this.deps.changed(this);
  }

  private contributors() {
    return this.players.filter((p) => p.playlists.length).map((p) => p.id);
  }

  skip(by: string) {
    this.requireHost(by);
    if (this.phase === "playing") this.endRound();
    else if (this.phase === "reveal") this.advance();
    else throw new UserError("Rien à passer pour le moment.");
  }

  private endRound() {
    if (this.phase !== "playing") return;
    const pick = this.rounds[this.index]!;
    const round: PlayedRound = { pick, answers: Object.fromEntries(this.answers), points: {} };
    for (const p of this.players) {
      const r = scoreRound(this.answers.get(p.id), this.settings.duration * 1000, p.streak, !!this.match);
      p.score += r.points;
      p.streak = r.streak;
      p.bestStreak = Math.max(p.bestStreak, r.streak);
      round.points[p.id] = r.points;
    }
    this.history.push(round);
    this.played.add(pick.track.id);
    this.phase = "reveal";
    const pause = this.match ? MATCH_REVEAL_MS : REVEAL_MS;
    this.nextAt = Date.now() + pause;
    this.later(pause, () => this.advance());
    this.deps.changed(this);
  }

  private advance() {
    if (this.index + 1 < this.rounds.length) void this.loadRound(this.index + 1);
    else this.finish();
  }

  private finish() {
    this.epoch++;
    this.phase = "finished";
    this.deps.changed(this);
    this.deps.finished(this);
  }

  /** Musique du monde : le son ne vient de personne en particulier. */
  private ownersOf = (p: PoolTrack) => (this.match?.kind === "world" ? [] : p.owners);

  abort(notice: string) {
    this.epoch++;
    this.phase = "lobby";
    this.notice = notice;
    this.deps.changed(this);
  }

  reset(by: string) {
    this.requireHost(by);
    if (this.phase === "lobby") return;
    this.epoch++;
    if (this.timer) clearTimeout(this.timer);
    this.phase = "lobby";
    this.preparing = null;
    this.nextAudio = null;
    this.rounds = [];
    this.history = [];
    // Les places laissées par des joueurs partis se libèrent entre deux parties.
    this.players = this.players.filter((p) => p.connected);
    this.poolCache = null;
    for (const p of this.players) Object.assign(p, { score: 0, streak: 0, bestStreak: 0 });
    this.deps.changed(this);
  }

  dispose() {
    this.epoch++;
    if (this.timer) clearTimeout(this.timer);
    this.graces.forEach((t) => clearTimeout(t));
    this.graces.clear();
  }

  /* ---------- Vues ---------- */

  private poolView(): PoolView {
    const pool = this.pool();
    const mix = new Map<string, { owners: string[]; count: number }>();
    const popularity = [0, 0, 0, 0, 0];
    let checked = 0, shared = 0;
    for (const { track, owners } of pool) {
      const key = [...owners].sort().join();
      const m = mix.get(key);
      if (m) m.count++;
      else mix.set(key, { owners, count: 1 });
      if (owners.length > 1) shared++;
      if (track.checked) {
        checked++;
        popularity[Math.min(4, Math.floor((track.popularity ?? 0) / 20))]!++;
      }
    }
    return {
      total: pool.length, shared, checked, mix: [...mix.values()], popularity,
      sharedArtists: [...sharedArtists(pool).values()].slice(0, 8),
    };
  }

  private revealView(): RevealView {
    const { pick, answers, points } = this.history.at(-1)!;
    const t = pick.track;
    return {
      title: t.title, artist: label(t), album: t.album ?? null, year: t.year ?? null,
      coverUrl: this.deps.coverUrl(t.coverUrl), popularity: t.popularity ?? null,
      owners: this.ownersOf(pick), origins: pick.origins, links: t.links, nextAt: this.nextAt,
      results: this.players.map((p) => {
        const a = answers[p.id];
        const ms = Math.min(a?.artistMs ?? Infinity, a?.titleMs ?? Infinity, a?.choiceOk ? a.choiceMs! : Infinity);
        return {
          playerId: p.id,
          artist: a?.artistMs !== undefined || !!a?.choiceOk,
          title: a?.titleMs !== undefined || !!a?.choiceOk,
          who: this.settings.mode === "who" ? !!a?.whoOk : null,
          ms: Number.isFinite(ms) ? ms : null,
          points: points[p.id] ?? 0,
        };
      }),
    };
  }

  private summaryView(): SummaryView {
    const tracks = this.history.map(({ pick, answers }): TrackSummary => ({
      title: pick.track.title, artist: label(pick.track),
      coverUrl: this.deps.coverUrl(pick.track.coverUrl), popularity: pick.track.popularity ?? null,
      owners: this.ownersOf(pick),
      foundBy: this.players.filter((p) => foundTrack(answers[p.id])).map((p) => p.id),
    }));
    const obscurity = (pop: number | null) => 100 - (pop ?? 0);

    let nicheExpert: SummaryView["nicheExpert"] = null;
    let fastest: SummaryView["fastest"] = null;
    for (const p of this.players) {
      const points = tracks.reduce((s, t) => s + (t.foundBy.includes(p.id) ? obscurity(t.popularity) : 0), 0);
      if (points > (nicheExpert?.points ?? 0)) nicheExpert = { playerId: p.id, points };
      this.history.forEach((r, i) => {
        const a = r.answers[p.id];
        const ms = Math.min(a?.artistMs ?? Infinity, a?.titleMs ?? Infinity, a?.choiceOk ? a.choiceMs! : Infinity);
        if (ms < (fastest?.ms ?? Infinity)) fastest = { playerId: p.id, ms, title: tracks[i]!.title };
      });
    }
    return {
      ranking: [...this.players].sort((a, b) => b.score - a.score).map((p) => ({
        playerId: p.id, score: p.score, bestStreak: p.bestStreak,
        found: tracks.filter((t) => t.foundBy.includes(p.id)).length,
      })),
      nicheExpert, fastest,
      mostObscure: tracks.filter((t) => t.foundBy.length)
        .sort((a, b) => obscurity(b.popularity) - obscurity(a.popularity))[0] ?? null,
      tracks,
    };
  }

  viewFor(playerId: string): RoomView {
    const inRound = this.phase === "loading" || this.phase === "playing";
    const mine = this.answers.get(playerId);
    const track = this.rounds[this.index]?.track;
    return {
      code: this.code, phase: this.phase, settings: this.settings,
      match: this.match && { kind: this.match.kind, others: this.match.others[playerId] ?? {} },
      players: this.players.map((p) => {
        const a = this.answers.get(p.id);
        const any = !!a && Object.keys(a).length > 0;
        return {
          id: p.id, name: p.name, color: p.color, connected: p.connected, isHost: p.id === this.hostId,
          score: p.score, streak: p.streak,
          playlists: p.playlists.map(playlistView),
          progress: !inRound ? "none" : isComplete(a, this.settings) ? "done" : any ? "partial" : "none",
        };
      }),
      pool: this.poolView(),
      preparing: this.preparing,
      round: this.audio && (inRound || this.phase === "reveal")
        ? {
            index: this.index, total: this.rounds.length, audio: this.audio,
            startsAt: this.startsAt, endsAt: this.endsAt,
            choices: this.choices?.map((c) => c.view) ?? null,
            whoChoices: this.settings.mode === "who" ? this.contributors() : null,
          }
        : null,
      reveal: this.phase === "reveal" ? this.revealView() : null,
      summary: this.phase === "finished" ? this.summaryView() : null,
      notice: this.notice,
      me: {
        id: playerId,
        artist: inRound && mine?.artistMs !== undefined && track ? label(track) : null,
        title: inRound && mine?.titleMs !== undefined && track ? answerTitle(track) : null,
        choiceId: mine?.choiceId ?? null,
        whoId: mine?.whoId ?? null,
      },
    };
  }

  /* ---------- Reprise après redémarrage ---------- */

  snapshot(): RoomSnapshot {
    return {
      code: this.code, hostId: this.hostId, settings: this.settings, phase: this.phase,
      players: this.players, played: [...this.played], rounds: this.rounds, index: this.index,
      history: this.history, match: this.match,
    };
  }

  static restore(s: RoomSnapshot, deps: RoomDeps): Room {
    const room = new Room(s.code, deps, s.match ?? null);
    room.hostId = s.hostId;
    room.settings = s.settings;
    room.players = s.players.map((p) => ({ ...p, connected: false }));
    room.played = new Set(s.played);
    room.rounds = s.rounds;
    room.index = s.index;
    room.history = s.history;
    room.phase = s.phase === "preparing" ? "lobby" : s.phase;
    return room;
  }

  /** Relance une partie interrompue : la manche coupée est rejouée depuis le début. */
  resume() {
    if (this.phase === "loading" || this.phase === "playing") void this.loadRound(this.index);
    else if (this.phase === "reveal") this.advance();
    else if (this.match && this.phase === "lobby") {
      if (this.pool().length) void this.launch();
      else this.abort("La partie a été interrompue. Relance une recherche.");
    }
  }
}
