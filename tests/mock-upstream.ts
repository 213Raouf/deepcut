import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";

/**
 * Catalogue musical simulé : imite les réponses de Deezer, Spotify et YouTube avec des
 * artistes fictifs et des extraits synthétiques. Sert aux tests et à `npm run dev:mock`.
 */
interface Fake { id: number; title: string; artist: string; album: string; year: number; rank: number; hue: number; isrc: string }

const CATALOG: Fake[] = ([
  ["Néon Citerne", "Kaskad Noir", "Béton Doux", 2017, 41_000],
  ["Rideau de Fer", "Kaskad Noir", "Béton Doux", 2017, 88_000],
  ["Parking Sud", "Kaskad Noir", "Niveau -3", 2019, 152_000],
  ["Cassette Bleue", "Mina Volt", "Rembobine", 2016, 230_000],
  ["Orage Sec", "Mina Volt", "Rembobine", 2016, 310_000],
  ["Trois Heures", "Mina Volt", "Insomnie", 2021, 455_000],
  ["Plafond Bas", "Oslo Tapes", "Room Tone", 2018, 22_000],
  ["Tape Hiss", "Oslo Tapes", "Room Tone", 2018, 9_000],
  ["Slow Elevator", "Oslo Tapes", "Lobby Music", 2020, 64_000],
  ["Grand Boulevard", "Les Satellites", "Orbite", 2012, 820_000],
  ["Dernier Métro", "Les Satellites", "Orbite", 2012, 910_000],
  ["Sucre Glace", "Les Satellites", "Aphélie", 2015, 760_000],
  ["Coupe Franche", "Yung Marbre", "Carrare", 2018, 120_000],
  ["Poussière d'Or", "Yung Marbre", "Carrare", 2018, 175_000],
  ["Baskets Neuves", "Yung Marbre", "Première Pression", 2015, 540_000],
  ["Night Ferry", "Harbor Kid", "Low Tide", 2014, 260_000],
  ["Salt & Static", "Harbor Kid", "Low Tide", 2014, 98_000],
  ["Lighthouse", "Harbor Kid", "Signals", 2022, 610_000],
  ["Vernis", "Dalva", "Laque", 2023, 380_000],
  ["Contre-Jour", "Dalva", "Laque", 2023, 47_000],
] as const).map(([title, artist, album, year, rank], i) => ({
  id: 1000 + i, title, artist, album, year, rank, hue: (i * 47) % 360, isrc: `FAKE0000${1000 + i}`,
}));

export { CATALOG as CATALOG_FOR_TESTS };

/** Absents de « Deezer », comme beaucoup de sons underground. */
const RARE = [
  { title: "Demo Cave 04", artist: "Kaskad Noir", spotifyPreview: true },
  { title: "Loop Sans Nom", artist: "Oslo Tapes", spotifyPreview: false },
];

const SEED_IDS = (JSON.parse(readFileSync("shared/scenes.json", "utf8")) as { artists: { id: string }[] }[])
  .flatMap((s) => s.artists.map((a) => a.id));

const pick = (...i: number[]) => i.map((n) => CATALOG[n]!);
export const MOCK_LINKS = {
  spotify: "https://open.spotify.com/playlist/mockUnderground0000001",
  deezer: "https://www.deezer.com/fr/playlist/555",
  youtube: "https://www.youtube.com/playlist?list=PLmockplaylist0001",
  deezerProfile: "https://www.deezer.com/fr/profile/777",
  lastfm: "https://www.last.fm/user/malik_fm",
};
const SPOTIFY_TRACKS = pick(0, 1, 2, 6, 7, 8, 12, 13, 14, 15);
const DEEZER_TRACKS = pick(3, 4, 5, 9, 10, 11, 14, 16, 17, 18);
const YOUTUBE_TRACKS = pick(2, 5, 9, 15, 19);

const DIR = "tests/.artifacts/audio";
/** Une petite boucle différente par morceau, produite une seule fois. */
function clip(i: number): Buffer {
  const file = `${DIR}/${i}.mp3`;
  if (!existsSync(file)) {
    mkdirSync(DIR, { recursive: true });
    const root = 110 * 2 ** (((i * 5) % 12) / 12), bpm = 78 + ((i * 11) % 60), beat = 60 / bpm;
    const env = (div: number) => `exp(-6*mod(t\\,${(beat / div).toFixed(4)}))`;
    const expr = [
      `0.35*sin(2*PI*${root.toFixed(2)}*t)*${env(1)}`,
      `0.18*sin(2*PI*${(root * 2 ** ([3, 4, 7][i % 3]! / 12) * 2).toFixed(2)}*t)*${env(2)}`,
      `0.12*sin(2*PI*${(root * 3).toFixed(2)}*t)*${env(4)}`,
      `0.5*sin(2*PI*55*t)*exp(-14*mod(t\\,${beat.toFixed(4)}))`,
    ].join("+");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `aevalsrc=${expr}:s=44100:d=30`,
      "-metadata", `title=FUITE ${CATALOG[i]?.title ?? "rare"}`, "-b:a", "96k", file]);
  }
  return readFileSync(file);
}

export async function startMock(port = 0): Promise<{ server: Server; base: string; env: Record<string, string> }> {
  let base = "";
  let tokens = 0;
  const preview = (i: number) => `${base}/audio/${i}`;
  const cover = (t: Fake) => `${base}/cover/${t.hue}`;
  const deezer = (t: Fake) => ({
    id: t.id, title: t.title, isrc: t.isrc, duration: 180 + (t.id % 40), rank: t.rank, preview: preview(t.id - 1000),
    link: `https://www.deezer.com/track/${t.id}`, release_date: `${t.year}-03-01`,
    artist: { name: t.artist }, album: { title: t.album, cover_xl: cover(t) },
  });

  const server = createServer((req, res) => {
    const url = new URL(req.url!, base);
    const path = url.pathname;
    const send = (body: unknown, type = "application/json") => {
      res.writeHead(200, { "Content-Type": type });
      res.end(Buffer.isBuffer(body) ? body : typeof body === "string" ? body : JSON.stringify(body));
    };
    let m: RegExpMatchArray | null;

    if ((m = path.match(/^\/audio\/(\d+)$/))) return send(clip(Number(m[1])), "audio/mpeg");
    if ((m = path.match(/^\/cover\/(\d+)$/))) return send(coverPng(Number(m[1])), "image/png");

    if (path === "/deezer/search/artist") {
      const q = url.searchParams.get("q")!;
      return send({ data: /marbre/i.test(q) ? [{ id: 8_000_001, name: "Yung Marbre", nb_fan: 312 }] : [] });
    }
    // Un artiste confidentiel, absent de la carte mais proche de deux qui y sont.
    if (path === "/deezer/artist/8000001/related") return send({ data: SEED_IDS.slice(0, 4).map((id) => ({ id: Number(id), name: id })) });
    if ((m = path.match(/^\/deezer\/artist\/(\d+)$/))) return send({ id: Number(m[1]), name: "Artiste", picture_big: cover(CATALOG[Number(m[1]) % 18]!) });
    if (path === "/deezer/search") {
      const q = url.searchParams.get("q")!.toLowerCase();
      const only = q.match(/^artist:"([^"]+)"$/)?.[1];
      if (only) return send({ data: CATALOG.filter((t) => t.artist.toLowerCase() === only).map(deezer) });
      return send({ data: CATALOG.filter((t) => q.includes(t.title.toLowerCase())).map(deezer) });
    }
    if ((m = path.match(/^\/deezer\/track\/(?:isrc:)?(\w+)$/))) {
      const t = CATALOG.find((x) => String(x.id) === m![1] || x.isrc === m![1]);
      return send(t ? deezer(t) : { error: { code: 800, message: "no data" } });
    }
    // Profil public 777 ; 778 est privé.
    if (path === "/deezer/user/777") return send({ name: "Inès D." });
    if (path === "/deezer/user/778") return send({ name: "Secret" });
    if (path.startsWith("/deezer/user/778/")) return send({ error: { code: 200, message: "An active access token must be used" } });
    if (path === "/deezer/user/777/tracks") return send({ data: pick(3, 4, 9).map(deezer) });
    if (path === "/deezer/user/777/charts/tracks") return send({ data: pick(4, 10).map(deezer) });
    if (path === "/deezer/user/777/artists") return send({ data: [{ id: 1 }] });
    if (path === "/deezer/artist/1/top") return send({ data: pick(15, 16, 17).map(deezer) });
    if (path === "/deezer/user/777/albums") return send({ data: [{ id: 2, title: "Laque", cover_xl: cover(CATALOG[18]!) }, { id: 3, title: "Retiré", available: false }] });
    if (path === "/deezer/album/2/tracks") return send({ data: pick(18, 19).map(deezer).map(({ album: _, ...t }) => t) });
    if (path === "/deezer/user/777/playlists") return send({ data: [{ id: 555 }, { id: 556, is_loved_track: true }] });
    // Artistes réels du catalogue de départ : titres et voisins fictifs, mais stables.
    if ((m = path.match(/^\/deezer\/artist\/(\d+)\/(top|related)$/))) {
      const at = SEED_IDS.indexOf(m[1]!), n = at < 0 ? Number(m[1]) % 18 : at % 18;
      if (m[2] === "related") {
        return send({ data: Array.from({ length: 8 }, (_, i) => ({ id: 9_000_000 + Number(m![1]) % 1000 * 10 + i, name: `Voisin ${i + 1} de ${m![1]}` })) });
      }
      return send({ data: pick(n, n + 1, n + 2).map((t) => ({ ...deezer(t), contributors: [{ id: Number(m![1]), name: t.artist, picture_xl: cover(t) }] })) });
    }
    if (path === "/deezer/user/404") return send({ error: { code: 800, message: "no data" } });

    if (path === "/lastfm/2.0/") {
      const line = (t: Fake) => ({ name: t.title, artist: { name: t.artist }, duration: "0", url: "https://www.last.fm/music/x" });
      const method = url.searchParams.get("method");
      if (url.searchParams.get("user") !== "malik_fm") {
        return void res.writeHead(404, { "Content-Type": "application/json" }).end('{"error":6,"message":"User not found"}');
      }
      if (method === "user.getInfo") return send({ user: { name: "malik_fm" } });
      if (method === "user.getLovedTracks") return send({ lovedtracks: { track: line(CATALOG[7]!) } });
      if (method === "user.getTopTracks") return send({ toptracks: { track: pick(6, 7, 8).map(line) } });
      if (method === "user.getTopArtists") return send({ topartists: { artist: [{ name: "Yung Marbre" }] } });
    }

    if (path === "/deezer/playlist/555") return send({ title: "Nuits blanches" });
    if (path === "/deezer/playlist/555/tracks") return send({ data: DEEZER_TRACKS.map(deezer) });
    if (path.startsWith("/deezer/playlist/")) return send({ error: { code: 800, message: "no data" } });

    if (path === "/spotify/embed/playlist/mockUnderground0000001") {
      const trackList = [
        ...SPOTIFY_TRACKS.map((t) => ({ title: t.title, subtitle: t.artist, duration: (180 + (t.id % 40)) * 1000, url: preview(t.id - 1000), id: `sp${t.id}` })),
        ...RARE.map((r, i) => ({ title: r.title, subtitle: r.artist, duration: 90_000, url: r.spotifyPreview ? preview(40 + i) : undefined, id: `rare${i}` })),
      ].map((t) => ({ uri: `spotify:track:${t.id}`, title: t.title, subtitle: t.subtitle, duration: t.duration, entityType: "track", audioPreview: t.url ? { url: t.url } : null }));
      const data = { props: { pageProps: { state: { data: { entity: { name: "Underground 15-18", trackList } } } } } };
      return send(`<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script></html>`, "text/html");
    }
    if (path === "/spotify/oembed") return send({ thumbnail_url: `${base}/cover/200` });

    if (path === "/youtube/feeds/videos.xml" && url.searchParams.get("playlist_id") === "PLmockplaylist0001") {
      const entry = (id: string, title: string, name: string) =>
        `<entry><yt:videoId>${id}</yt:videoId><title>${title.replace(/&/g, "&amp;")}</title><author><name>${name}</name></author></entry>`;
      return send(`<feed><title>Clips du bahut</title>${YOUTUBE_TRACKS.map((t) =>
        entry(`vid${t.id}`, `${t.artist} - ${t.title} (Clip Officiel)`, `${t.artist}`)).join("")}</feed>`, "text/xml");
    }
    // OAuth et Web API Spotify (format en vigueur depuis février 2026 : /items et champ « item »).
    if (path === "/accounts/authorize") {
      const back = new URL(url.searchParams.get("redirect_uri")!);
      back.search = new URLSearchParams({ code: "code-ok", state: url.searchParams.get("state")! }).toString();
      return void res.writeHead(302, { Location: back.href }).end();
    }
    if (path === "/accounts/api/token") {
      tokens++;
      // Premier jeton presque expiré : oblige l'app à le renouveler.
      return send({ access_token: `acces-${tokens}`, refresh_token: "renouvellement", expires_in: tokens === 1 ? 5 : 3600 });
    }
    if (path.startsWith("/spapi/")) {
      if (!req.headers.authorization?.startsWith("Bearer acces-")) return void res.writeHead(401).end();
      const api = (t: Fake) => ({
        id: `sp${t.id}`, type: "track", name: t.title, duration_ms: 180_000, artists: [{ name: t.artist }],
        album: { name: t.album, release_date: `${t.year}-01-01`, images: [{ url: cover(t) }] }, external_ids: { isrc: t.isrc },
      });
      const page = (items: unknown[]) => send({ items, next: null, total: items.length });
      if (path === "/spapi/me") return send({ id: "noe", display_name: "Noé Spotify" });
      if (path === "/spapi/me/playlists") return page([
        { id: "maPlaylistPrivee01", name: "Privée", owner: { id: "noe" }, items: { total: 10 } },
        { id: "playlistDunAutre01", name: "Suivie", owner: { id: "autre" }, items: { total: 10 } },
      ]);
      if (path === "/spapi/playlists/maPlaylistPrivee01") return send({ name: "Privée" });
      if (path === "/spapi/playlists/maPlaylistPrivee01/items") return page([...SPOTIFY_TRACKS.map((t) => ({ item: api(t) })), { item: null }]);
      if (path === "/spapi/me/following") return send({ artists: { items: [{ name: "Harbor Kid" }], next: null } });
      if (path === "/spapi/me/top/artists") return page([{ name: "Harbor Kid" }, { name: "Mina Volt" }]);
      if (path === "/spapi/me/albums") return page([{ album: { ...api(CATALOG[18]!).album, tracks: { items: pick(18, 19).map(api) } } }]);
      if (path === "/spapi/me/tracks") return page(pick(3, 4, 5, 9, 10).map((t) => ({ track: api(t) })));
      if (path === "/spapi/me/top/tracks") return page(YOUTUBE_TRACKS.map(api));
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return {
    server, base,
    env: {
      DEEZER_API_BASE: `${base}/deezer`, SPOTIFY_OPEN_BASE: `${base}/spotify`, YOUTUBE_BASE: `${base}/youtube`,
      SPOTIFY_ACCOUNTS_BASE: `${base}/accounts`, SPOTIFY_API_BASE: `${base}/spapi`, LASTFM_BASE: `${base}/lastfm`, LASTFM_API_KEY: "cle",
      REDIS_URL: process.env.TEST_REDIS_URL ?? "", REDIS_PREFIX: `test-${randomUUID()}:`, DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
      SPOTIFY_CLIENT_ID: "", SPOTIFY_CLIENT_SECRET: "", YOUTUBE_API_KEY: "",
    },
  };
}

const pngs = new Map<number, Buffer>();
/** Pochette abstraite : dégradé radial dans la teinte du morceau. */
function coverPng(hue: number): Buffer {
  let png = pngs.get(hue);
  if (!png) {
    const c = (h: number, l: number) => {
      const f = (n: number) => {
        const k = (n + h / 30) % 12;
        return Math.round(255 * (l - 0.7 * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
      };
      return `0x${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    };
    png = execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i",
      `gradients=s=600x600:c0=${c(hue, 0.62)}:c1=${c((hue + 40) % 360, 0.18)}:x0=${120 + hue}:y0=80:x1=520:y1=560:type=circular:nb_colors=2`,
      "-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "pipe:1"], { maxBuffer: 1e7 });
    pngs.set(hue, png);
  }
  return png;
}
