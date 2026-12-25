/** Connexion Spotify, sessions et protections, sans navigateur. Prérequis : `npm run build`. */
import assert from "node:assert/strict";
import { io, type Socket } from "socket.io-client";
import type { Ack, RoomView } from "../shared/types";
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
  assert.match(login.headers.get("location")!, /scope=playlist-read-private\+user-library-read\+user-top-read/);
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
