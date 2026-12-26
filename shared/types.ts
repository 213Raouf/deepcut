/** Types partagés entre le serveur de jeu et le client. */

export type Provider = "spotify" | "youtube" | "deezer" | "lastfm";

/** D'où vient un morceau quand un joueur importe tout son compte. */
export type ProfileSection = "favorites" | "top" | "artists" | "albums" | "playlists";

export type GameMode = "classic" | "who";
export type BlendRule = "balanced" | "common" | "niche";
export type AnswerType = "text" | "choice";
export type Target = "both" | "artist" | "title";

export interface RoomSettings {
  mode: GameMode;
  rule: BlendRule;
  rounds: number;
  /** Durée d'une manche, en secondes. */
  duration: number;
  answer: AnswerType;
  target: Target;
  suggestions: boolean;
  /** Autorise le lecteur YouTube pour les sons absents des catalogues officiels. */
  youtube: boolean;
}

export const DEFAULT_SETTINGS: RoomSettings = {
  mode: "classic",
  rule: "balanced",
  rounds: 10,
  duration: 20,
  answer: "text",
  target: "both",
  suggestions: true,
  youtube: true,
};

/** Renvoyé quand un nouveau venu tente d'entrer sans pseudo. */
export const ERR_NEED_NAME = "Choisis un pseudo pour entrer.";
export const ERR_NO_ROOM = "Aucun salon avec ce code.";

export const MAX_PLAYERS = 8;
export const MAX_PLAYLISTS_PER_PLAYER = 3;
export const PLAYER_COLORS = [
  "#FF7A59", "#5CC8FF", "#B7E35F", "#C99BFF",
  "#FFD255", "#FF8FC2", "#4FE0B5", "#8FA6FF",
] as const;

/** Partie rapide : entre joueurs aux goûts proches, ou sur des artistes du monde entier. */
export type MatchKind = "style" | "world";

export interface MatchView {
  kind: MatchKind;
  /** Ressemblance avec chaque autre joueur, en pourcentage, et artistes aimés en commun. */
  others: Record<string, { affinity: number; artists: string[] }>;
}

export interface TasteView {
  scenes: string[];
  allScenes: { id: string; label: string }[];
  likes: { id: string; name: string }[];
  swipes: number;
  styles: { style: string; share: number }[];
  /** Assez d'artistes aimés pour jouer « Mon style ». */
  ready: boolean;
  minLikes: number;
}

/** Un artiste dans l'arbre. `from` : celui dont il est une branche. */
export interface ArtistNode {
  id: string;
  name: string;
  style: string;
  /** Pays, si l'on en est assez sûr. */
  scene: string | null;
  picture: string | null;
  from: string | null;
  picked: boolean;
}

export interface ArtistCard {
  id: string;
  name: string;
  style: string;
  scene: string | null;
  reason: string;
  picture: string | null;
  clip: { title: string; url: string } | null;
}

export type Phase = "lobby" | "preparing" | "loading" | "playing" | "reveal" | "finished";

export interface PlaylistView {
  id: string;
  provider: Provider;
  name: string;
  /** Morceaux des sections actives uniquement. */
  trackCount: number;
  /** Présent pour un compte importé en entier. */
  sections: { id: ProfileSection; count: number; on: boolean }[] | null;
}

export interface PlayerView {
  id: string;
  name: string;
  color: string;
  connected: boolean;
  isHost: boolean;
  score: number;
  streak: number;
  playlists: PlaylistView[];
  /** Avancement dans la manche, sans révéler le contenu de la réponse. */
  progress: "none" | "partial" | "done";
}

/** Le mélange du salon, agrégé par combinaison de propriétaires. */
export interface PoolView {
  total: number;
  shared: number;
  /** Nombre de morceaux déjà vérifiés auprès des catalogues. */
  checked: number;
  mix: { owners: string[]; count: number }[];
  /** 5 tranches de popularité, de la plus obscure à la plus connue. */
  popularity: number[];
  sharedArtists: string[];
}

export type RoundAudio =
  | { kind: "preview"; url: string }
  | { kind: "youtube"; videoId: string; startSeconds: number };

export interface RoundChoice {
  id: string;
  title: string;
  artist: string;
}

export interface RoundView {
  index: number;
  total: number;
  audio: RoundAudio;
  /** Horodatages serveur (ms). Null tant que tous les joueurs n'ont pas chargé l'extrait. */
  startsAt: number | null;
  endsAt: number | null;
  choices: RoundChoice[] | null;
  whoChoices: string[] | null;
}

export interface RevealView {
  title: string;
  artist: string;
  album: string | null;
  year: number | null;
  coverUrl: string | null;
  popularity: number | null;
  owners: string[];
  /** Section du compte de chaque propriétaire, quand elle est connue. */
  origins: Record<string, ProfileSection>;
  links: Partial<Record<Provider, string>>;
  nextAt: number;
  results: {
    playerId: string;
    artist: boolean;
    title: boolean;
    who: boolean | null;
    ms: number | null;
    points: number;
  }[];
}

export interface TrackSummary {
  title: string;
  artist: string;
  coverUrl: string | null;
  popularity: number | null;
  owners: string[];
  foundBy: string[];
}

export interface SummaryView {
  ranking: { playerId: string; score: number; found: number; bestStreak: number }[];
  nicheExpert: { playerId: string; points: number } | null;
  fastest: { playerId: string; ms: number; title: string } | null;
  mostObscure: TrackSummary | null;
  tracks: TrackSummary[];
}

export interface MeView {
  id: string;
  /** Bonne réponse affichée une fois trouvée. */
  artist: string | null;
  title: string | null;
  choiceId: string | null;
  whoId: string | null;
}

export interface RoomView {
  code: string;
  phase: Phase;
  settings: RoomSettings;
  match: MatchView | null;
  players: PlayerView[];
  pool: PoolView;
  preparing: { done: number; total: number } | null;
  round: RoundView | null;
  reveal: RevealView | null;
  summary: SummaryView | null;
  notice: string | null;
  me: MeView;
}

export interface Vocabulary {
  artists: string[];
  /** Couples [titre, artiste]. */
  tracks: [string, string][];
}

export type GuessFeedback = { artist: boolean; title: boolean; close: boolean };

export type Ack<T = null> = { ok: true; data: T } | { ok: false; error: string };

export interface ClientEvents {
  "clock:sync": (ack: (serverNow: number) => void) => void;
  "room:create": (p: { name: string }, ack: (r: Ack<{ code: string }>) => void) => void;
  "room:join": (p: { code: string; name?: string }, ack: (r: Ack) => void) => void;
  "room:leave": () => void;
  "room:settings": (p: Partial<RoomSettings>, ack: (r: Ack) => void) => void;
  "playlist:link": (p: { url: string }, ack: (r: Ack<PlaylistView>) => void) => void;
  "playlist:spotify": (p: { source: string }, ack: (r: Ack<PlaylistView>) => void) => void;
  "playlist:taste": (ack: (r: Ack<PlaylistView>) => void) => void;
  "taste:get": (ack: (r: Ack<TasteView>) => void) => void;
  "taste:scenes": (p: { scenes: string[] }, ack: (r: Ack<TasteView>) => void) => void;
  "taste:deal": (ack: (r: Ack<ArtistCard[]>) => void) => void;
  "taste:swipe": (p: { id: string; liked: boolean | null }, ack: (r: Ack<{ view: TasteView; card: ArtistCard | null }>) => void) => void;
  "taste:roots": (p: { more: boolean }, ack: (r: Ack<ArtistNode[]>) => void) => void;
  "taste:pick": (p: { id: string; on: boolean }, ack: (r: Ack<{ view: TasteView; branch: ArtistNode[] }>) => void) => void;
  "taste:search": (p: { q: string }, ack: (r: Ack<ArtistNode[]>) => void) => void;
  "taste:undo": (ack: (r: Ack<TasteView>) => void) => void;
  "taste:reset": (ack: (r: Ack<TasteView>) => void) => void;
  "match:join": (p: { kind: MatchKind; name: string }, ack: (r: Ack) => void) => void;
  "match:solo": (ack: (r: Ack) => void) => void;
  "match:leave": () => void;
  "playlist:section": (p: { id: string; section: ProfileSection; on: boolean }, ack: (r: Ack) => void) => void;
  "playlist:remove": (p: { id: string }, ack: (r: Ack) => void) => void;
  "player:kick": (p: { id: string }, ack: (r: Ack) => void) => void;
  "game:start": (ack: (r: Ack) => void) => void;
  "game:reset": (ack: (r: Ack) => void) => void;
  "round:ready": (p: { index: number }) => void;
  "round:skip": (ack: (r: Ack) => void) => void;
  "guess:text": (p: { index: number; text: string }, ack: (r: Ack<GuessFeedback>) => void) => void;
  "guess:choice": (p: { index: number; id: string }, ack: (r: Ack) => void) => void;
  "guess:who": (p: { index: number; id: string }, ack: (r: Ack) => void) => void;
}

export interface ServerEvents {
  "room:state": (view: RoomView) => void;
  "room:kicked": () => void;
  /** Nombre d'autres joueurs en attente dans la même file. */
  "match:status": (p: { others: number }) => void;
  "match:found": (p: { code: string }) => void;
  "game:vocab": (v: Vocabulary) => void;
}
