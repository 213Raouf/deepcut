import { config } from "../config";
import { deleteAccount, getAccount, saveAccount } from "../db";
import type { Track } from "../engine/track";
import { tracksByArtistName } from "./deezer";
import { getJson, http, UserError } from "./http";
import { buildProfile, SAMPLE, sampleEach, type Profile } from "./profile";

/* ---------- Import par lien public ---------- */

interface EmbedTrack {
  uri: string;
  title: string;
  subtitle: string;
  duration: number;
  entityType: string;
  audioPreview?: { url?: string } | null;
}

/** Lit la page d'intégration publique. Spotify y expose au plus les 100 premiers titres. */
export function parseEmbed(html: string): { name: string; tracks: Track[] } {
  const json = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  const entity = json && JSON.parse(json)?.props?.pageProps?.state?.data?.entity;
  if (!entity?.trackList) throw new UserError("Playlist Spotify introuvable ou privée.");
  const tracks = (entity.trackList as EmbedTrack[])
    .filter((t) => t.entityType === "track" && t.title && t.subtitle)
    .map((t): Track => {
      const id = t.uri.split(":").pop()!;
      return {
        id: `sp:${id}`,
        title: t.title,
        // Séparateur insécable : « Tyler, The Creator » garde ainsi sa virgule.
        artists: t.subtitle.split(/,\u00a0/).map((a) => a.trim()).filter(Boolean),
        durationMs: t.duration,
        previewUrl: t.audioPreview?.url || undefined,
        links: { spotify: `https://open.spotify.com/track/${id}` },
      };
    });
  return { name: entity.name ?? entity.title, tracks };
}

export async function spotifyEmbed(kind: string, id: string) {
  const res = await http(`${config.hosts.spotifyOpen}/embed/${kind}/${id}`);
  if (res.status === 404) throw new UserError("Playlist Spotify introuvable ou privée.");
  if (!res.ok) throw new Error(`Spotify embed HTTP ${res.status}`);
  return parseEmbed(await res.text());
}

/** Pochette officielle, utilisée quand Deezer ne connaît pas le morceau. */
export async function spotifyCover(trackUrl: string): Promise<string | undefined> {
  const r = await getJson<{ thumbnail_url?: string }>(
    `${config.hosts.spotifyOpen}/oembed?url=${encodeURIComponent(trackUrl)}`).catch(() => null);
  return r?.thumbnail_url;
}

/* ---------- Compte connecté (OAuth) ---------- */

export const SPOTIFY_SCOPES = "playlist-read-private user-library-read user-top-read user-follow-read";
export const spotifyEnabled = () => !!(config.spotify.clientId && config.spotify.clientSecret);
const redirectUri = () => `${config.publicUrl}/api/spotify/callback`;

export function authorizeUrl(state: string): string {
  const q = new URLSearchParams({
    client_id: config.spotify.clientId!, response_type: "code", redirect_uri: redirectUri(),
    scope: SPOTIFY_SCOPES, state,
  });
  return `${config.hosts.spotifyAccounts}/authorize?${q}`;
}

interface TokenResponse { access_token: string; refresh_token?: string; expires_in: number }

async function requestToken(body: Record<string, string>): Promise<TokenResponse> {
  const basic = Buffer.from(`${config.spotify.clientId}:${config.spotify.clientSecret}`).toString("base64");
  return getJson<TokenResponse>(`${config.hosts.spotifyAccounts}/api/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
  });
}

export async function completeLogin(userId: string, code: string) {
  const t = await requestToken({ grant_type: "authorization_code", code, redirect_uri: redirectUri() });
  // Hors de la liste des testeurs déclarés, Spotify renvoie 403 dès ce premier appel.
  const me = await getJson<{ display_name?: string; id: string }>(`${config.hosts.spotifyApi}/me`, {
    headers: { Authorization: `Bearer ${t.access_token}` },
  });
  await saveAccount(userId, {
    displayName: me.display_name || me.id,
    accessToken: t.access_token,
    refreshToken: t.refresh_token ?? "",
    expiresAt: Date.now() + t.expires_in * 1000,
  });
}

async function api<T>(userId: string, path: string): Promise<T> {
  let account = await getAccount(userId);
  if (!account) throw new UserError("Compte Spotify non connecté.");
  if (account.expiresAt < Date.now() + 60_000) {
    try {
      const t = await requestToken({ grant_type: "refresh_token", refresh_token: account.refreshToken });
      account = {
        ...account, accessToken: t.access_token, refreshToken: t.refresh_token ?? account.refreshToken,
        expiresAt: Date.now() + t.expires_in * 1000,
      };
      await saveAccount(userId, account);
    } catch {
      await deleteAccount(userId);
      throw new UserError("Ta connexion Spotify a expiré. Reconnecte ton compte.");
    }
  }
  return getJson<T>(config.hosts.spotifyApi + path, {
    headers: { Authorization: `Bearer ${account.accessToken}` },
  });
}

interface ApiTrack {
  id: string | null;
  type?: string;
  name: string;
  duration_ms: number;
  artists: { name: string }[];
  album?: { name: string; release_date?: string; images?: { url: string }[] };
  external_ids?: { isrc?: string };
}
interface Page<T> { items: T[]; next: string | null; total: number }

function fromApi(t: ApiTrack | null | undefined): Track | null {
  if (!t?.id || !t.name || (t.type && t.type !== "track")) return null;
  return {
    id: `sp:${t.id}`,
    title: t.name,
    artists: t.artists.map((a) => a.name),
    isrc: t.external_ids?.isrc,
    album: t.album?.name,
    year: Number(t.album?.release_date?.slice(0, 4)) || undefined,
    durationMs: t.duration_ms,
    coverUrl: t.album?.images?.[0]?.url,
    links: { spotify: `https://open.spotify.com/track/${t.id}` },
  };
}

async function collect<T>(userId: string, path: string, size: number, max: number): Promise<T[]> {
  const out: T[] = [];
  const sep = path.includes("?") ? "&" : "?";
  for (let offset = 0; offset < max; offset += size) {
    const page = await api<Page<T>>(userId, `${path}${sep}limit=${size}&offset=${offset}`);
    out.push(...page.items);
    if (!page.next) break;
  }
  return out;
}

export interface SpotifySource { id: string; name: string; count: number | null }

const FIXED: Record<string, { name: string; range?: string }> = {
  liked: { name: "Titres likés" },
  top_short: { name: "Top du mois", range: "short_term" },
  top_medium: { name: "Top des 6 derniers mois", range: "medium_term" },
  top_long: { name: "Top de l'année", range: "long_term" },
};

/** Depuis février 2026, Spotify ne livre le contenu que des playlists de l'utilisateur. */
export async function listSources(userId: string): Promise<SpotifySource[]> {
  interface P { id: string; name: string; owner: { id: string }; collaborative?: boolean; items?: { total: number }; tracks?: { total: number } }
  const [me, playlists] = await Promise.all([
    api<{ id: string }>(userId, "/me"),
    collect<P>(userId, "/me/playlists", 50, 200),
  ]);
  return [
    ...Object.entries(FIXED).map(([id, f]) => ({ id, name: f.name, count: null })),
    ...playlists
      .filter((p) => p && (p.owner.id === me.id || p.collaborative))
      .map((p) => ({ id: p.id, name: p.name, count: p.items?.total ?? p.tracks?.total ?? null })),
  ];
}

/** Explore le compte connecté : titres likés, tops, albums, playlists et artistes suivis. */
async function accountProfile(userId: string): Promise<Profile> {
  const account = await getAccount(userId);
  if (!account) throw new UserError("Compte Spotify non connecté.");
  const known = (list: (ApiTrack | null | undefined)[]) => list.map(fromApi).filter((t): t is Track => !!t);
  return buildProfile(`Compte de ${account.displayName}`, {
    favorites: async () => known(
      (await collect<{ track: ApiTrack }>(userId, "/me/tracks", 50, SAMPLE.favorites)).map((i) => i.track)),
    top: async () => known((await Promise.all(["medium_term", "long_term"].map((range) =>
      collect<ApiTrack>(userId, `/me/top/tracks?time_range=${range}`, 50, 50)))).flat()),
    playlists: async () => {
      const own = (await listSources(userId)).filter((s) => !FIXED[s.id]);
      return sampleEach(own, SAMPLE.playlists, SAMPLE.tracksPerPlaylist, async (p) => known(
        (await collect<{ item?: ApiTrack; track?: ApiTrack }>(userId, `/playlists/${p.id}/items`, 50, 50))
          .map((i) => i.item ?? i.track)));
    },
    albums: async () => {
      type Album = NonNullable<ApiTrack["album"]> & { tracks?: { items: ApiTrack[] } };
      const saved = await collect<{ album: Album }>(userId, "/me/albums", 50, 50);
      return sampleEach(saved, SAMPLE.albums, SAMPLE.tracksPerAlbum,
        async ({ album }) => known((album.tracks?.items ?? []).map((t) => ({ ...t, album }))));
    },
    artists: async () => {
      const [followed, top] = await Promise.all([
        // Un compte connecté avant l'ajout de cette autorisation répond 403 : on garde le reste.
        api<{ artists: { items: { name: string }[] } }>(userId, "/me/following?type=artist&limit=50")
          .then((r) => r.artists.items, (): { name: string }[] => []),
        api<Page<{ name: string }>>(userId, "/me/top/artists?limit=50").then((r) => r.items),
      ]);
      const names = [...new Set([...followed, ...top].map((a) => a.name))];
      // Spotify a retiré les titres phares d'un artiste de son API : Deezer prend le relais.
      return sampleEach(names, SAMPLE.artists, SAMPLE.tracksPerArtist, tracksByArtistName);
    },
  }, "Ton compte Spotify ne contient encore aucun titre.");
}

export async function loadSource(userId: string, source: string): Promise<{ name: string; tracks: Track[]; profile?: boolean }> {
  if (source === "profile") return accountProfile(userId);
  const fixed = FIXED[source];
  let name: string;
  let raw: (ApiTrack | null | undefined)[];
  if (fixed?.range) {
    name = fixed.name;
    raw = await collect<ApiTrack>(userId, `/me/top/tracks?time_range=${fixed.range}`, 50, 100);
  } else if (fixed) {
    name = fixed.name;
    raw = (await collect<{ track: ApiTrack }>(userId, "/me/tracks", 50, 500)).map((i) => i.track);
  } else {
    if (!/^[A-Za-z0-9]{10,40}$/.test(source)) throw new UserError("Playlist inconnue.");
    name = (await api<{ name: string }>(userId, `/playlists/${source}`)).name;
    raw = (await collect<{ item?: ApiTrack; track?: ApiTrack }>(userId, `/playlists/${source}/items`, 50, 500))
      .map((i) => i.item ?? i.track);
  }
  return { name, tracks: raw.map(fromApi).filter((t): t is Track => !!t) };
}
