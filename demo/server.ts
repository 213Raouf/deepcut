import type { Server } from "socket.io";
import type { ClientEvents, MatchKind, RoomView, ServerEvents } from "../shared/types";
import { affinity } from "../server/engine/taste";
import { RoomManager } from "../server/manager";
import { tastes } from "../server/taste";
import { tuneOf } from "./shims/media";
import { TRACKS } from "./tunes";

/** Remplace Socket.IO : le vrai serveur de jeu tourne dans la page et parle à des sockets locaux. */
type Fn = (...a: any[]) => void;
const copy = (args: unknown[]) => args.map((a) => (typeof a === "function" || a === undefined ? a : JSON.parse(JSON.stringify(a))));
const hub = { sockets: new Map<string, Remote>(), rooms: new Map<string, Set<string>>() };

class Emitter {
  private handlers = new Map<string, Set<Fn>>();
  on(e: string, f: Fn) {
    if (!this.handlers.has(e)) this.handlers.set(e, new Set());
    this.handlers.get(e)!.add(f);
    return this;
  }
  off(e: string, f: Fn) {
    this.handlers.get(e)?.delete(f);
    return this;
  }
  fire(e: string, args: unknown[]) {
    const a = copy(args);
    setTimeout(() => [...(this.handlers.get(e) ?? [])].forEach((f) => f(...a)), 0);
  }
}
/** Côté serveur. */
class Remote extends Emitter {
  connected = true;
  data: Record<string, unknown>;
  constructor(readonly id: string, private local: Local) {
    super();
    this.data = { sid: id };
  }
  emit(e: string, ...a: unknown[]) {
    this.local.fire(e, a);
  }
  join(code: string) {
    if (!hub.rooms.has(code)) hub.rooms.set(code, new Set());
    hub.rooms.get(code)!.add(this.id);
  }
  leave(code: string) {
    hub.rooms.get(code)?.delete(this.id);
  }
}
/** Côté joueur : la même surface que le client Socket.IO utilisée par l'interface. */
export class Local extends Emitter {
  connected = true;
  private remote: Remote;
  constructor(sid: string) {
    super();
    this.remote = new Remote(sid, this);
    hub.sockets.set(sid, this.remote);
    manager.attach(this.remote as never);
  }
  emit(e: string, ...a: unknown[]) {
    this.remote.fire(e, a);
  }
  ask = <T,>(e: string, ...a: unknown[]) => new Promise<{ ok: true; data: T } | { ok: false; error: string }>((done) => this.emit(e, ...a, done));
}

const manager = new RoomManager({
  sockets: { adapter: { rooms: hub.rooms }, sockets: hub.sockets },
  to: (code: string) => ({ emit: (e: string, ...a: unknown[]) => hub.rooms.get(code)?.forEach((id) => hub.sockets.get(id)?.emit(e, ...a)) }),
} as unknown as Server<ClientEvents, ServerEvents>);

/* ---------- Robots ---------- */

interface Persona { name: string; scenes: string[]; likes: string[]; skill: number; speed: number }
const PERSONAS: Persona[] = [
  { name: "Yanis (robot)", scenes: ["fr", "dz", "be"], likes: ["rap", "rai"], skill: 0.7, speed: 3500 },
  { name: "Inès (robot)", scenes: ["dz", "ma", "tn", "fr"], likes: ["rai", "chaabi", "folk", "kabyle", "rap"], skill: 0.8, speed: 5000 },
  { name: "Léa (robot)", scenes: ["fr", "ca", "qc", "uk"], likes: ["pop", "chanson", "rnb"], skill: 0.65, speed: 4500 },
  { name: "Tom (robot)", scenes: ["uk", "us", "fr", "de"], likes: ["rock", "electro"], skill: 0.75, speed: 4000 },
  { name: "Awa (robot)", scenes: ["sn", "ci", "cd", "ng", "ht"], likes: ["afro", "rumba", "mbalax", "zouk", "reggae", "dancehall", "rap"], skill: 0.7, speed: 3800 },
  { name: "Sofia (robot)", scenes: ["es", "la", "br", "cv"], likes: ["pop", "reggaeton", "salsa", "bossa", "flamenco", "fado"], skill: 0.6, speed: 3200 },
  { name: "Hana (robot)", scenes: ["kr", "jp", "in", "us"], likes: ["kpop", "pop", "citypop", "bollywood", "punjabi", "rnb"], skill: 0.7, speed: 4200 },
];

class Bot {
  private link: Local;
  private seen = "";
  constructor(readonly sid: string, readonly who: Persona) {
    this.link = new Local(sid);
    this.link.on("room:state", (v: RoomView) => this.play(v));
  }
  async learn() {
    await this.link.ask("taste:scenes", { scenes: this.who.scenes });
    const deck = await this.link.ask<{ id: string; style: string }[]>("taste:deal");
    const cards = deck.ok ? deck.data : [];
    for (let i = 0; i < 16 && cards.length; i++) {
      const c = cards.shift()!;
      const r = await this.link.ask<{ card: { id: string; style: string } | null }>("taste:swipe", { id: c.id, liked: this.who.likes.includes(c.style) });
      if (r.ok && r.data.card) cards.push(r.data.card);
    }
  }
  queue = (kind: MatchKind) => this.link.emit("match:join", { kind, name: this.who.name }, () => {});
  unqueue = () => this.link.emit("match:leave");

  private play(v: RoomView) {
    const r = v.round;
    if (!r?.audio || r.audio.kind !== "preview") return;
    const key = `${v.code}:${r.index}:${v.phase}`;
    if (key === this.seen) return;
    if (v.phase === "loading") {
      this.seen = key;
      this.link.emit("round:ready", { index: r.index });
    }
    if (v.phase !== "playing" || !r.choices || !r.startsAt) return;
    this.seen = key;
    const title = TRACKS.find((t) => t.id === tuneOf((r.audio as { url: string }).url))?.title;
    const right = r.choices.find((c) => c.title === title);
    const wrong = r.choices.filter((c) => c !== right);
    const pick = right && Math.random() < this.who.skill ? right : wrong[Math.floor(Math.random() * wrong.length)];
    const wait = r.startsAt - Date.now() + 900 + this.who.speed * (0.4 + Math.random() * 1.3);
    setTimeout(() => pick && this.link.emit("guess:choice", { index: r.index, id: pick.id }, () => {}), wait);
  }
}

const bots = PERSONAS.map((p, i) => new Bot(`robot${i}`, p));
const learned = Promise.all(bots.map((b) => b.learn()));

export const me = new Local("moi");
let arrivals: number[] = [];
const emit = me.emit.bind(me);
me.emit = (e: string, ...a: unknown[]) => {
  emit(e, ...a);
  if (e === "match:join" || e === "match:leave" || e === "match:solo") {
    arrivals.forEach(clearTimeout);
    arrivals = [];
    bots.forEach((b) => b.unqueue());
  }
  if (e === "match:join") void invite((a[0] as { kind: MatchKind }).kind);
};

/** Trois robots arrivent l'un après l'autre ; en « Mon style », les plus proches du joueur d'abord. */
async function invite(kind: MatchKind) {
  const mine: number[] = [];
  arrivals = mine;
  await learned;
  if (arrivals !== mine) return;
  const taste = await tastes.taste("moi");
  const scored = await Promise.all(bots.map(async (b) => ({
    b, s: kind === "style" ? affinity(taste, await tastes.taste(b.sid)) : Math.random(),
  })));
  if (arrivals !== mine) return;
  // En « Mon style », sans robot assez proche, un seul se présente : à plusieurs, ils joueraient entre eux.
  scored.sort((x, y) => y.s - x.s).slice(0, 3).filter((x, i) => kind === "world" || !i || x.s >= 0.4)
    .forEach(({ b }, i) => mine.push(window.setTimeout(() => b.queue(kind), 1500 + i * 1700)));
}
