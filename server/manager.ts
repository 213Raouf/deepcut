import type { Server, Socket } from "socket.io";
import { z } from "zod";
import { ERR_NO_ROOM, type Ack, type ClientEvents, type MatchKind, type Phase, type RoundAudio, type ServerEvents } from "../shared/types";
import { neighbourTracks } from "./artists";
import { cache } from "./cache";
import { randomId } from "./crypto";
import { saveGame } from "./db";
import { formGroups, type Waiting } from "./engine/matchmaking";
import { Room, type RoomDeps, type RoomMatch, type RoomPlaylist, type RoomSnapshot } from "./engine/room";
import { affinity, commonArtists, commonGround, liked, MIN_LIKES, worldSeeds } from "./engine/taste";
import type { Track } from "./engine/track";
import { media } from "./media";
import { check, importLink, isPlayable, loadAudio } from "./providers";
import { UserError } from "./providers/http";
import { artistTracks } from "./providers/deezer";
import { sampleEach } from "./providers/profile";
import { loadSource } from "./providers/spotify";
import { tastes, tasteTracks } from "./taste";

type IO = Server<ClientEvents, ServerEvents>;
type Client = Socket<ClientEvents, ServerEvents, Record<string, never>, { sid: string; code?: string; playerId?: string }>;

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sans 0/O ni 1/I
const SNAPSHOT_TTL = 2 * 3600;
const EMPTY_ROOM_MS = 5 * 60_000;
const MAX_ROOMS = 2000;
/** Temps de découvrir ses adversaires avant le premier son. */
const MATCH_INTRO_MS = 5000;

type Queued = Waiting & { socket: Client; name: string };

const nameSchema = z.string().trim().min(1, "Choisis un pseudo.").max(20, "20 caractères maximum.");
const codeSchema = z.string().trim().toUpperCase().regex(/^[A-Z2-9]{6}$/, "Un code fait 6 caractères.");
const idSchema = z.string().min(1).max(64);
const settingsSchema = z.strictObject({
  mode: z.enum(["classic", "who"]),
  rule: z.enum(["balanced", "common", "niche"]),
  rounds: z.number().int().min(3).max(30),
  duration: z.number().int().min(5).max(30),
  answer: z.enum(["text", "choice"]),
  target: z.enum(["both", "artist", "title"]),
  suggestions: z.boolean(),
  youtube: z.boolean(),
}).partial();

/** Fenêtre glissante par session, pour freiner les abus sans gêner un joueur rapide. */
class Limiter {
  private hits = new Map<string, number[]>();
  allow(key: string, max: number, windowMs: number): boolean {
    const now = Date.now();
    const list = (this.hits.get(key) ?? []).filter((t) => t > now - windowMs);
    const ok = list.length < max;
    if (ok) list.push(now);
    this.hits.set(key, list);
    return ok;
  }
  sweep() {
    const old = Date.now() - 10 * 60_000;
    for (const [k, v] of this.hits) if ((v.at(-1) ?? 0) < old) this.hits.delete(k);
  }
}

export class RoomManager {
  private rooms = new Map<string, Room>();
  private loading = new Map<string, Promise<Room | null>>();
  private saves = new Map<string, NodeJS.Timeout>();
  private savedPhase = new Map<string, Phase>();
  private emptySince = new Map<string, number>();
  private limiter = new Limiter();
  private queue = new Map<string, Queued>();
  private deps: RoomDeps;

  constructor(private io: IO) {
    this.deps = {
      rng: Math.random,
      randomId: () => randomId(9),
      changed: (room) => this.publish(room),
      vocabulary: (room, v) => void this.io.to(room.code).emit("game:vocab", v),
      coverUrl: (url) => (url ? media.cover(url) : null),
      playable: async (p, youtube) => {
        // Un catalogue injoignable ne doit pas bloquer un morceau qui a déjà un extrait.
        await check(p.track, true).catch((e: Error) => console.warn("[deezer]", e.message));
        return isPlayable(p.track, youtube);
      },
      neighbours: (t, level) => neighbourTracks(t, level, Math.random),
      loadAudio: async (p, youtube): Promise<RoundAudio | null> => {
        const audio = await loadAudio(p.track, youtube);
        if (!audio) return null;
        return audio.kind === "preview"
          ? { kind: "preview", url: media.audio(audio.data) }
          : { kind: "youtube", videoId: audio.videoId, startSeconds: 45 };
      },
      finished: (room) => {
        const ranking = [...room.players].sort((a, b) => b.score - a.score);
        const sid = new Map(room.players.map((p) => [p.id, p.sid]));
        void saveGame({
          roomCode: room.code,
          settings: room.settings,
          players: ranking.map((p, i) => ({ userId: p.sid, name: p.name, score: p.score, rank: i + 1 })),
          rounds: room.history.map((r) => ({
            track: r.pick.track,
            owners: r.pick.owners.flatMap((o) => sid.get(o) ?? []),
            answers: Object.fromEntries(Object.entries(r.answers).flatMap(([id, a]) => {
              const s = sid.get(id);
              return s ? [[s, a]] : [];
            })),
          })),
        }).catch((e: Error) => console.error("[postgres] partie non enregistrée :", e.message));
      },
    };
    setInterval(() => this.sweep(), 60_000).unref();
    setInterval(() => this.matchTick(), 1000).unref();
  }

  private publish(room: Room) {
    for (const socket of this.io.sockets.adapter.rooms.get(room.code) ?? []) {
      const s = this.io.sockets.sockets.get(socket) as Client | undefined;
      const id = s?.data.playerId;
      if (s && id && room.players.some((p) => p.id === id)) s.emit("room:state", room.viewFor(id));
    }
    // Un changement de phase fixe des scores : il est écrit tout de suite, le reste est groupé.
    if (this.savedPhase.get(room.code) !== room.phase) return this.save(room);
    if (!this.saves.has(room.code)) this.saves.set(room.code, setTimeout(() => this.save(room), 300));
  }

  private save(room: Room) {
    clearTimeout(this.saves.get(room.code));
    this.saves.delete(room.code);
    if (this.rooms.get(room.code) !== room) return;
    this.savedPhase.set(room.code, room.phase);
    void cache.set(`room:${room.code}`, room.snapshot(), SNAPSHOT_TTL);
  }

  private sweep() {
    this.limiter.sweep();
    for (const [code, room] of this.rooms) {
      if (room.players.some((p) => p.connected)) {
        this.emptySince.delete(code);
        continue;
      }
      const since = this.emptySince.get(code) ?? Date.now();
      this.emptySince.set(code, since);
      if (Date.now() - since < EMPTY_ROOM_MS) continue;
      room.dispose();
      this.rooms.delete(code);
      this.emptySince.delete(code);
      this.savedPhase.delete(code);
      void cache.del(`room:${code}`);
    }
  }

  private create(match: RoomMatch | null = null): Room {
    if (this.rooms.size >= MAX_ROOMS) throw new UserError("Trop de salons ouverts, réessaie dans un instant.");
    let code: string;
    do {
      code = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => ALPHABET[b % 32]).join("");
    } while (this.rooms.has(code));
    const room = new Room(code, this.deps, match);
    this.rooms.set(code, room);
    return room;
  }

  /** Cherche le salon en mémoire, puis dans la sauvegarde laissée par un serveur redémarré. */
  private async find(code: string): Promise<Room | null> {
    const room = this.rooms.get(code);
    if (room) return room;
    let pending = this.loading.get(code);
    if (!pending) {
      pending = cache.get<RoomSnapshot>(`room:${code}`).then((s) => {
        if (!s) return null;
        const restored = Room.restore(s, this.deps);
        this.rooms.set(code, restored);
        // On laisse aux autres joueurs le temps de se reconnecter avant de relancer.
        setTimeout(() => restored.resume(), 2500);
        return restored;
      }).finally(() => this.loading.delete(code));
      this.loading.set(code, pending);
    }
    return pending;
  }

  private enter(socket: Client, room: Room, name?: string) {
    if (socket.data.code && socket.data.code !== room.code) this.leave(socket, true);
    const player = room.playerBySid(socket.data.sid);
    socket.data.code = room.code;
    if (player) socket.data.playerId = player.id;
    void socket.join(room.code);
    try {
      socket.data.playerId = room.join(socket.data.sid, name).id;
    } catch (e) {
      void socket.leave(room.code);
      socket.data.code = socket.data.playerId = undefined;
      throw e;
    }
    // `join` a publié l'état avant que l'identité du nouveau venu ne soit connue.
    socket.emit("room:state", room.viewFor(socket.data.playerId));
    if (!["lobby", "preparing", "finished"].includes(room.phase)) socket.emit("game:vocab", room.vocabulary());
  }

  private leave(socket: Client, forGood: boolean) {
    const { code, playerId } = socket.data;
    socket.data.code = socket.data.playerId = undefined;
    if (!code || !playerId) return;
    void socket.leave(code);
    const room = this.rooms.get(code);
    if (!room) return;
    const elsewhere = [...this.io.sockets.sockets.values()].some(
      (s) => s.id !== socket.id && s.data.code === code && s.data.playerId === playerId);
    if (forGood) room.remove(playerId);
    else if (!elsewhere) room.disconnect(playerId);
  }

  /* ---------- Parties rapides ---------- */

  private matchTick() {
    if (!this.queue.size) return;
    for (const group of formGroups([...this.queue.values()], Date.now())) void this.startMatch(group as Queued[]);
    for (const q of this.queue.values()) {
      const others = [...this.queue.values()].filter((x) => x !== q && x.kind === q.kind).length;
      q.socket.emit("match:status", { others });
    }
  }

  private async startMatch(group: Queued[]) {
    group.forEach((q) => this.queue.delete(q.sid));
    const match: RoomMatch = { kind: group[0]!.kind, others: {} };
    let room: Room;
    try {
      room = this.create(match);
    } catch (e) {
      group.forEach((q) => q.socket.emit("match:found", { code: "" }));
      return console.warn("[partie rapide]", (e as Error).message);
    }
    const members = group.map((q) => {
      this.enter(q.socket, room, q.name);
      return { q, id: q.socket.data.playerId! };
    });
    for (const a of members) {
      match.others[a.id] = Object.fromEntries(members.filter((b) => b !== a).map((b) => [b.id, {
        affinity: a.q.taste && b.q.taste ? Math.round(100 * affinity(a.q.taste, b.q.taste)) : 0,
        artists: a.q.taste && b.q.taste ? commonArtists(a.q.taste, b.q.taste).slice(0, 3) : [],
      }]));
    }
    group.forEach((q) => q.socket.emit("match:found", { code: room.code }));
    this.publish(room);
    const intro = new Promise((r) => setTimeout(r, MATCH_INTRO_MS));
    try {
      const add = (id: string, name: string, tracks: Track[]) =>
        room.players.some((p) => p.id === id) && tracks.length
        && room.addPlaylist(id, { id: randomId(9), provider: "deezer", name, tracks });
      if (match.kind === "world") {
        const tracks = await sampleEach(worldSeeds(12, Math.random), 12, 2, (a) => artistTracks(a.id));
        // Chacun reçoit sa copie : les morceaux sont complétés individuellement pendant la partie.
        members.forEach(({ id }) => add(id, "Mondial", tracks.map((t) => ({ ...t }))));
      } else {
        await Promise.all(members.map(async ({ q, id }) =>
          add(id, `Goûts de ${q.name}`, await tasteTracks(
            commonGround(q.taste!, group.filter((o) => o !== q).map((o) => o.taste!), Math.random).slice(0, 5), 4))));
      }
      await intro;
      if (this.rooms.get(room.code) === room) await room.launch();
    } catch (e) {
      console.warn("[partie rapide]", (e as Error).message);
      room.abort("Impossible de préparer cette partie. Relance une recherche.");
    }
  }

  private async addPlaylist(room: Room, playerId: string, load: () => Promise<Omit<RoomPlaylist, "id">>) {
    if (room.match) throw new UserError("Les sons d'une partie rapide sont choisis automatiquement.");
    room.canAddPlaylist(playerId);
    const data = await load();
    if (!data.tracks.length) throw new UserError("Cette playlist est vide.");
    const playlist: RoomPlaylist = { ...data, id: randomId(9) };
    const view = room.addPlaylist(playerId, playlist);
    void this.checkInBackground(room, playlist.tracks);
    return view;
  }

  /** Vérifie les morceaux pendant l'attente au lobby, pour un lancement immédiat. */
  private async checkInBackground(room: Room, tracks: Track[]) {
    const queue = tracks.filter((t) => !t.checked);
    if (!queue.length) return;
    let failures = 0;
    const tick = setInterval(() => room.tracksChecked(), 1000);
    const worker = async () => {
      for (let t = queue.shift(); t && failures < 5; t = queue.shift()) {
        if (!this.rooms.has(room.code)) return;
        await check(t, false).catch((e: Error) => {
          if (++failures === 5) console.warn("[deezer] vérification interrompue :", e.message);
        });
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    clearInterval(tick);
    room.tracksChecked();
  }

  attach(socket: Client) {
    const { sid } = socket.data;

    /** Exécute une action et renvoie soit son résultat, soit un message lisible. */
    const reply = async <T>(ack: unknown, fn: () => T | Promise<T>) => {
      const send = typeof ack === "function" ? (ack as (r: Ack<T>) => void) : () => {};
      try {
        send({ ok: true, data: ((await fn()) ?? null) as T });
      } catch (e) {
        if (e instanceof UserError) return send({ ok: false, error: e.message });
        if (e instanceof z.ZodError) return send({ ok: false, error: e.issues[0]?.message ?? "Requête invalide." });
        console.error("[salon]", e);
        send({ ok: false, error: "Le service de musique ne répond pas. Réessaie dans un instant." });
      }
    };
    const limit = (kind: string, max: number, windowMs: number) => {
      if (!this.limiter.allow(`${kind}:${sid}`, max, windowMs)) throw new UserError("Doucement ! Réessaie dans un instant.");
    };
    const here = (): { room: Room; id: string } => {
      const room = this.rooms.get(socket.data.code ?? "");
      if (!room || !socket.data.playerId) throw new UserError("Tu n'es plus dans ce salon.");
      return { room, id: socket.data.playerId };
    };

    socket.on("clock:sync", (ack) => typeof ack === "function" && ack(Date.now()));

    socket.on("room:create", (p, ack) => void reply(ack, () => {
      limit("create", 10, 10 * 60_000);
      const name = nameSchema.parse(p?.name);
      const room = this.create();
      this.enter(socket, room, name);
      return { code: room.code };
    }));

    socket.on("room:join", (p, ack) => void reply(ack, async () => {
      limit("join", 30, 60_000);
      const code = codeSchema.parse(p?.code);
      const name = p.name === undefined ? undefined : nameSchema.parse(p.name);
      const room = await this.find(code);
      if (!room) throw new UserError(ERR_NO_ROOM);
      this.enter(socket, room, name);
      return null;
    }));

    socket.on("room:leave", () => this.leave(socket, true));
    const unqueue = () => {
      if (this.queue.get(sid)?.socket === socket) this.queue.delete(sid);
    };
    socket.on("disconnect", () => {
      unqueue();
      this.leave(socket, false);
    });

    socket.on("match:join", (p, ack) => void reply(ack, async () => {
      limit("match", 20, 60_000);
      const { kind, name } = z.object({ kind: z.enum(["style", "world"]), name: nameSchema }).parse(p) as { kind: MatchKind; name: string };
      const taste = await tastes.taste(sid);
      if (kind === "style" && liked(taste).length < MIN_LIKES) {
        throw new UserError(`Aime d'abord ${MIN_LIKES} artistes pour qu'on te trouve des joueurs.`);
      }
      if (!socket.connected) return null;
      this.leave(socket, true);
      this.queue.set(sid, { sid, kind, name, socket, taste: liked(taste).length ? taste : null, since: Date.now() });
      return null;
    }));
    socket.on("match:solo", (ack) => void reply(ack, () => {
      const q = this.queue.get(sid);
      if (!q || q.socket !== socket) throw new UserError("La recherche est terminée.");
      void this.startMatch([q]);
      return null;
    }));
    socket.on("match:leave", unqueue);

    socket.on("taste:get", (ack) => void reply(ack, () => tastes.get(sid)));
    socket.on("taste:scenes", (p, ack) => void reply(ack, () =>
      tastes.setScenes(sid, z.array(z.string().max(8)).max(40).parse(p?.scenes))));
    socket.on("taste:deal", (ack) => void reply(ack, () => {
      limit("deal", 15, 60_000);
      return tastes.deal(sid);
    }));
    socket.on("taste:swipe", (p, ack) => void reply(ack, () => {
      limit("swipe", 30, 10_000);
      return tastes.swipe(sid, idSchema.parse(p?.id), z.boolean().nullable().parse(p?.liked));
    }));
    socket.on("taste:roots", (p, ack) => void reply(ack, () => {
      limit("tree", 40, 30_000);
      return tastes.roots(sid, z.boolean().parse(p?.more));
    }));
    socket.on("taste:pick", (p, ack) => void reply(ack, () => {
      limit("tree", 40, 30_000);
      return tastes.pick(sid, idSchema.parse(p?.id), z.boolean().parse(p?.on));
    }));
    socket.on("taste:search", (p, ack) => void reply(ack, () => {
      limit("search", 40, 30_000);
      return tastes.search(sid, z.string().trim().min(2, "Deux lettres au minimum.").max(60).parse(p?.q));
    }));
    socket.on("taste:undo", (ack) => void reply(ack, () => tastes.undo(sid)));
    socket.on("taste:reset", (ack) => void reply(ack, () => tastes.reset(sid)));

    socket.on("playlist:taste", (ack) => void reply(ack, () => {
      limit("import", 15, 60_000);
      const { room, id } = here();
      return this.addPlaylist(room, id, async () => ({
        provider: "deezer", name: "Mes artistes préférés", tracks: await tasteTracks(commonGround(await tastes.taste(sid), [], Math.random).slice(0, 20), 4),
      }));
    }));

    socket.on("room:settings", (p, ack) => void reply(ack, () => {
      const { room, id } = here();
      room.updateSettings(id, settingsSchema.parse(p));
      return null;
    }));

    socket.on("playlist:link", (p, ack) => void reply(ack, () => {
      limit("import", 15, 60_000);
      const { room, id } = here();
      const url = z.string().max(500, "Lien trop long.").parse(p?.url);
      return this.addPlaylist(room, id, () => importLink(url));
    }));

    socket.on("playlist:spotify", (p, ack) => void reply(ack, () => {
      limit("import", 15, 60_000);
      const { room, id } = here();
      const source = idSchema.parse(p?.source);
      return this.addPlaylist(room, id, async () => ({ provider: "spotify", ...(await loadSource(sid, source)) }));
    }));

    socket.on("playlist:section", (p, ack) => void reply(ack, () => {
      const { room, id } = here();
      const { id: list, section, on } = z.object({
        id: idSchema, section: z.enum(["favorites", "top", "artists", "albums", "playlists"]), on: z.boolean(),
      }).parse(p);
      room.toggleSection(id, list, section, on);
      return null;
    }));

    socket.on("playlist:remove", (p, ack) => void reply(ack, () => {
      const { room, id } = here();
      room.removePlaylist(id, idSchema.parse(p?.id));
      return null;
    }));

    socket.on("player:kick", (p, ack) => void reply(ack, () => {
      const { room, id } = here();
      const target = idSchema.parse(p?.id);
      room.kick(id, target);
      for (const s of this.io.sockets.sockets.values()) {
        if (s.data.code !== room.code || s.data.playerId !== target) continue;
        s.data.code = s.data.playerId = undefined;
        void s.leave(room.code);
        s.emit("room:kicked");
      }
      return null;
    }));

    socket.on("game:start", (ack) => void reply(ack, async () => {
      const { room, id } = here();
      await room.start(id);
      return null;
    }));
    socket.on("game:reset", (ack) => void reply(ack, () => {
      const { room, id } = here();
      room.reset(id);
      return null;
    }));
    socket.on("round:skip", (ack) => void reply(ack, () => {
      const { room, id } = here();
      room.skip(id);
      return null;
    }));
    socket.on("round:ready", (p) => {
      const room = this.rooms.get(socket.data.code ?? "");
      if (room && socket.data.playerId) room.markReady(socket.data.playerId, Number(p?.index));
    });

    const index = z.number().int().min(0).max(100);
    socket.on("guess:text", (p, ack) => void reply(ack, () => {
      limit("guess", 12, 5000);
      const { room, id } = here();
      return room.guessText(id, index.parse(p?.index), z.string().trim().min(1).max(80).parse(p?.text));
    }));
    socket.on("guess:choice", (p, ack) => void reply(ack, () => {
      const { room, id } = here();
      room.guessChoice(id, index.parse(p?.index), idSchema.parse(p?.id));
      return null;
    }));
    socket.on("guess:who", (p, ack) => void reply(ack, () => {
      const { room, id } = here();
      room.guessWho(id, index.parse(p?.index), idSchema.parse(p?.id));
      return null;
    }));
  }
}
