/** Connexion Spotify, sessions et protections, sans navigateur. Prérequis : `npm run build`. */
import assert from "node:assert/strict";
import { io, type Socket } from "socket.io-client";
import type { Ack, ArtistCard, RoomView, TasteView } from "../shared/types";
import { startMock } from "./mock-upstream";
import { TestApp } from "./test-app";

const mock = await startMock();
const app = new TestApp(3112, { ...mock.env, SPOTIFY_CLIENT_ID: "id", SPOTIFY_CLIENT_SECRET: "secret" });
const step = (s: string) => console.log(`✓ ${s}`);

/** Client minimal qui conserve ses cookies. */
class Client {
  jar = new Map<string, string>();
  socket!: Socket;
  view: RoomView | null = null;
  kicked = false;
  async get(path: string, init: RequestInit = {}) {
    const res = await fetch(path.startsWith("http") ? path : app.url + path, {
      redirect: "manual", ...init, headers: { cookie: this.cookie, ...init.headers },
    });
    for (const c of res.headers.getSetCookie()) {
      const [k, v] = c.split(";")[0]!.split(/=(.*)/s);
      this.jar.set(k!, v!);
    }
    return res;
  }
  get cookie() {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  async open(headers = {}) {
    this.socket = io(app.url, { transports: ["websocket"], forceNew: true, reconnection: false, extraHeaders: { cookie: this.cookie, ...headers } });
    this.socket.on("room:state", (v: RoomView) => (this.view = v));
    this.socket.on("room:kicked", () => (this.kicked = true));
    await new Promise<void>((ok, ko) => {
      this.socket.once("connect", ok);
      this.socket.once("connect_error", ko);
    });
    return this;
  }
  ask = <T = null>(event: string, ...args: unknown[]): Promise<Ack<T>> => this.socket.timeout(8000).emitWithAck(event, ...args);
}
const until = async (what: string, test: () => boolean) => {
  for (let i = 0; i < 100; i++) {
    if (test()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Jamais arrivé : ${what}`);
};
const refused = async (p: Promise<Ack<unknown>>, text: RegExp) => {
  const r = await p;
  assert.ok(!r.ok && text.test(r.error), `refus attendu ${text}, reçu ${JSON.stringify(r)}`);
};

try {
  await app.boot();
  const noe = new Client();
  await assert.rejects(new Client().open(), /session/);
  await noe.get("/api/session");
  await assert.rejects(noe.open({ origin: "https://pirate.example" }));
  step("connexion refusée sans session ou depuis un autre site");

  // Parcours OAuth complet.
  await noe.open();
  const made = await noe.ask<{ code: string }>("room:create", { name: "Noé" });
  assert.ok(made.ok);
  const code = made.data.code;
  const bad = await noe.get("/api/spotify/callback?code=x&state=faux");
  assert.match(bad.headers.get("location")!, /spotify=refus/);
  const login = await noe.get(`/api/spotify/login?next=/r/${code}`);
  assert.match(login.headers.get("location")!, /scope=playlist-read-private\+user-library-read\+user-top-read\+user-follow-read/);
  const consent = await noe.get(login.headers.get("location")!);
  const back = await noe.get(consent.headers.get("location")!);
  assert.equal(back.headers.get("location"), `/r/${code}?spotify=ok`);
  assert.equal((await (await noe.get("/api/session")).json()).spotify.name, "Noé Spotify");
  step("OAuth Spotify : état vérifié, retour dans le salon");

  const evil = await noe.get("/api/spotify/login?next=//pirate.example");
  const evilBack = await noe.get((await noe.get(evil.headers.get("location")!)).headers.get("location")!);
  assert.equal(evilBack.headers.get("location"), "/?spotify=ok");
  step("redirection externe neutralisée");

  const { sources } = await (await noe.get("/api/spotify/sources")).json();
  assert.deepEqual(sources.map((s: { name: string }) => s.name),
    ["Titres likés", "Top du mois", "Top des 6 derniers mois", "Top de l'année", "Privée"]);
  for (const source of ["maPlaylistPrivee01", "liked", "top_short"]) {
    const r = await noe.ask<{ trackCount: number }>("playlist:spotify", { source });
    assert.ok(r.ok && r.data.trackCount >= 5, JSON.stringify(r));
  }
  await refused(noe.ask("playlist:spotify", { source: "liked" }), /3 playlists maximum/);
  step("playlist privée, titres likés et top importés, jeton renouvelé");

  // Comptes importés en entier.
  type Src = { id: string; name: string; trackCount: number; sections: { id: string; count: number; on: boolean }[] | null };
  const add = async (event: string, payload: object) => {
    for (const l of noe.view!.players[0]!.playlists) await noe.ask("playlist:remove", { id: l.id });
    const r = await noe.ask<Src>(event, payload);
    assert.ok(r.ok, JSON.stringify(r));
    return r.data;
  };
  const counts = (s: Src) => Object.fromEntries(s.sections!.map((x) => [x.id, x.count]));
  const link = (url: string) => add("playlist:link", { url });

  const spotify = await add("playlist:spotify", { source: "profile" });
  assert.deepEqual(Object.keys(counts(spotify)), ["favorites", "top", "artists", "albums", "playlists"]);
  const deezer = await link("https://www.deezer.com/fr/profile/777");
  assert.equal(deezer.name, "Compte de Inès D.");
  // Le titre présent dans les favoris et les plus écoutés ne compte qu'une fois, côté favoris.
  assert.deepEqual(counts(deezer), { favorites: 3, top: 1, artists: 1, albums: 1, playlists: 6 });
  step("comptes Spotify et Deezer explorés par section, sans doublon");

  const flip = (section: string, on: boolean) => noe.ask("playlist:section", { id: deezer.id, section, on });
  for (const s of ["top", "artists", "albums", "playlists"]) assert.ok((await flip(s, false)).ok);
  await until("sections coupées", () => noe.view?.pool.total === 3);
  await refused(flip("favorites", false), /au moins une source/);
  assert.ok((await flip("artists", true)).ok);
  await until("section rétablie", () => noe.view?.pool.total === 4);
  step("sections activables, jamais toutes coupées");

  const fm = await link("https://www.last.fm/user/malik_fm");
  assert.deepEqual(counts(fm), { favorites: 1, top: 2, artists: 3 });
  await refused(noe.ask("playlist:link", { url: "https://www.last.fm/user/personne" }), /n'existe pas/);
  await refused(noe.ask("playlist:link", { url: "https://www.deezer.com/profile/778" }), /vide ou privé/);
  await refused(noe.ask("playlist:link", { url: "https://www.deezer.com/profile/404" }), /n'existe pas/);
  await refused(noe.ask("playlist:link", { url: "https://open.spotify.com/user/noe" }), /Connecte ton compte/);
  step("Last.fm, profils privés, inexistants ou non partageables");

  // Droits et validation.
  const ines = new Client();
  await ines.get("/api/session");
  await ines.open();
  await refused(ines.ask("room:join", { code: "ZZZZZZ", name: "Inès" }), /Aucun salon/);
  await refused(ines.ask("room:join", { code }), /pseudo/);
  await refused(ines.ask("game:start"), /plus dans ce salon/);
  assert.ok((await ines.ask("room:join", { code: code.toLowerCase(), name: "Inès" })).ok);
  await until("deux joueurs", () => noe.view?.players.length === 2);
  await refused(ines.ask("game:start"), /hôte/);
  await refused(ines.ask("room:settings", { rounds: 5 }), /hôte/);
  assert.ok(!(await noe.ask("room:settings", { rounds: 9999 })).ok);
  assert.ok(!(await noe.ask("room:settings", { inconnu: 1 })).ok);
  await refused(noe.ask("room:settings", null), /./);
  await refused(noe.ask("room:settings", { mode: "who" }).then(() => noe.ask("game:start")), /deux joueurs/);
  assert.ok(!JSON.stringify(ines.view).includes(noe.cookie.match(/deepcut_sid=([^.]+)/)![1]!), "session d'autrui non exposée");
  step("droits de l'hôte et validation des entrées");

  const id = noe.view!.players.find((p) => p.name === "Inès")!.id;
  assert.ok((await noe.ask("player:kick", { id })).ok);
  await until("exclusion", () => ines.kicked && noe.view?.players.length === 1);
  step("exclusion d'un joueur");

  // Partie solo : réponses hors délai et passage de l'hôte.
  await noe.ask("room:settings", { mode: "classic", rounds: 3, answer: "choice", rule: "niche" });
  assert.ok((await noe.ask("game:start")).ok);
  await until("chargement", () => noe.view?.phase === "loading" && !!noe.view.round);
  assert.equal(noe.view!.round!.choices!.length, 4);
  await refused(noe.ask("guess:choice", { index: 0, id: noe.view!.round!.choices![0]!.id }), /terminée/);
  assert.ok(!JSON.stringify(noe.view!.round).includes("http"), "aucune adresse d'origine pendant la manche");
  await noe.ask("game:reset");
  await until("retour au lobby", () => noe.view?.phase === "lobby");
  step("réponse avant le départ refusée, partie annulable");

  // Profil musical et partie rapide.
  await refused(noe.ask("match:join", { kind: "style", name: "Noé" }), /Aime d'abord 5 artistes/);
  const seen = await noe.ask<TasteView>("taste:scenes", { scenes: ["dz", "inconnue"] });
  assert.ok(seen.ok && seen.data.scenes.join() === "dz", "scènes inconnues ignorées");
  const deck = await noe.ask<ArtistCard[]>("taste:deal");
  assert.ok(deck.ok && deck.data.length === 3 && deck.data.every((c) => c.clip && c.picture?.startsWith("/api/cover/")), JSON.stringify(deck));
  await refused(noe.ask("taste:swipe", { id: "jamais-propose", liked: true }), /plus valable/);
  const stack = [...deck.data];
  for (let i = 0; i < 6; i++) {
    const r = await noe.ask<{ view: TasteView; card: ArtistCard }>("taste:swipe", { id: stack.shift()!.id, liked: true });
    assert.ok(r.ok);
    stack.push(r.data.card);
  }
  await new Promise((r) => setTimeout(r, 800));
  await app.crash();
  await app.boot();
  await noe.open();
  const kept = await noe.ask<TasteView>("taste:get");
  assert.ok(kept.ok && kept.data.likes.length === (mock.env.REDIS_URL || mock.env.DATABASE_URL ? 6 : 0), JSON.stringify(kept));
  step("profil musical : cartes imposées par le serveur, conservées après un redémarrage");

  if (kept.data.ready) {
    let found = "";
    noe.socket.on("match:found", (p: { code: string }) => (found = p.code));
    await refused(noe.ask("match:solo"), /terminée/);
    assert.ok((await noe.ask("match:join", { kind: "style", name: "Noé" })).ok);
    assert.ok((await noe.ask("match:solo")).ok);
    await until("partie rapide", () => !!found && noe.view?.code === found);
    assert.equal(noe.view!.match?.kind, "style");
    assert.ok(!noe.view!.players.some((p) => p.isHost), "pas d'hôte");
    await refused(noe.ask("game:start"), /hôte/);
    await refused(noe.ask("room:settings", { mode: "classic", rounds: 3, answer: "choice", rule: "niche" }), /hôte/);
    await refused(noe.ask("playlist:link", { url: "https://www.deezer.com/fr/playlist/555" }), /automatiquement/);
    await ines.open();
    await ines.ask("taste:scenes", { scenes: ["ma"] });
    await ines.ask("room:join", { code: found, name: "Inès" });
    await until("Inès dans le salon", () => ines.view?.code === found);
    assert.ok(!JSON.stringify([noe.view, ines.view]).includes("scenes"), "les origines ne sont jamais envoyées aux autres");
    step("partie rapide sans hôte, réglages verrouillés, origines privées");
  }
  const cleared = await noe.ask<TasteView>("taste:reset");
  assert.ok(cleared.ok && !cleared.data.likes.length && !cleared.data.scenes.length);
  step("profil musical effacé à la demande");

  assert.equal((await noe.get("/api/spotify/disconnect", { method: "POST" })).status, 200);
  assert.equal((await (await noe.get("/api/session")).json()).spotify.connected, false);
  step("compte Spotify déconnecté");
  noe.socket.close();
  ines.socket.close();
} finally {
  app.stop();
  mock.server.close();
}
process.exit(0);
