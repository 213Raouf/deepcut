import type { ArtistCard, TasteView } from "../shared/types";
import { loadTaste, storeTaste } from "./db";
import {
  emptyTaste, liked, MIN_LIKES, nextCandidate, SCENES, sceneLabel, topStyles, type Candidate, type Taste, type Why,
} from "./engine/taste";
import type { Track } from "./engine/track";
import { media } from "./media";
import { artistClip, artistTracks, relatedArtists } from "./providers/deezer";
import { UserError } from "./providers/http";
import { sampleEach } from "./providers/profile";

const MAX_SWIPES = 300;
const IDLE_MS = 30 * 60_000;

interface Session { taste: Taste; pending: Candidate[]; used: number; save?: NodeJS.Timeout }

/** Profils musicaux : cartes à swiper, apprentissage, sauvegarde. */
class TasteService {
  private sessions = new Map<string, Promise<Session>>();

  constructor() {
    setInterval(() => void this.sweep(), 5 * 60_000).unref();
  }

  private async sweep() {
    for (const [sid, p] of this.sessions) {
      const s = await p.catch(() => null);
      if (!s || (!s.save && Date.now() - s.used > IDLE_MS)) this.sessions.delete(sid);
    }
  }

  private async session(sid: string): Promise<Session> {
    let p = this.sessions.get(sid);
    if (!p) {
      p = loadTaste(sid).then((t) => ({ taste: t ?? emptyTaste(), pending: [], used: 0 }));
      this.sessions.set(sid, p);
      p.catch(() => this.sessions.delete(sid));
    }
    const s = await p;
    s.used = Date.now();
    return s;
  }

  private changed(sid: string, s: Session): TasteView {
    clearTimeout(s.save);
    s.save = setTimeout(() => {
      s.save = undefined;
      void storeTaste(sid, s.taste).catch((e: Error) => console.error("[goûts]", e.message));
    }, 400);
    return this.view(s.taste);
  }

  private view(t: Taste): TasteView {
    const likes = liked(t);
    return {
      scenes: t.scenes, allScenes: SCENES.map(({ id, label }) => ({ id, label })),
      likes: likes.map(({ id, name }) => ({ id, name })), swipes: t.swipes.length,
      styles: topStyles(t).slice(0, 5), ready: likes.length >= MIN_LIKES, minLikes: MIN_LIKES,
    };
  }

  taste = async (sid: string) => (await this.session(sid)).taste;
  get = async (sid: string) => this.view(await this.taste(sid));

  async setScenes(sid: string, scenes: string[]) {
    const s = await this.session(sid);
    s.taste.scenes = scenes.filter((id) => SCENES.some((x) => x.id === id));
    return this.changed(sid, s);
  }

  async reset(sid: string) {
    const s = await this.session(sid);
    s.taste = emptyTaste();
    s.pending = [];
    return this.changed(sid, s);
  }

  /** Ouvre une pile de cartes. Deux d'avance suffisent : au-delà, elles ignoreraient les derniers choix. */
  async deal(sid: string): Promise<ArtistCard[]> {
    const s = await this.session(sid);
    s.pending = [];
    const cards = await Promise.all([this.draw(s), this.draw(s), this.draw(s)]);
    return cards.filter((c) => c !== null);
  }

  async swipe(sid: string, id: string, like: boolean): Promise<{ view: TasteView; card: ArtistCard | null }> {
    const s = await this.session(sid);
    const artist = s.pending.find((c) => c.id === id);
    if (!artist) throw new UserError("Cette carte n'est plus valable. Recharge la page.");
    if (s.taste.swipes.length >= MAX_SWIPES) throw new UserError("Ton profil est déjà très complet !");
    s.pending = s.pending.filter((c) => c !== artist);
    s.taste.swipes.push({ artist, liked: like });
    if (like) {
      const related = await relatedArtists(id).catch(() => []);
      if (s.taste.swipes.some((x) => x.liked && x.artist.id === id)) s.taste.related[id] = related;
    }
    const view = this.changed(sid, s);
    return { view, card: await this.draw(s) };
  }

  async undo(sid: string): Promise<TasteView> {
    const s = await this.session(sid);
    const last = s.taste.swipes.pop();
    if (last) {
      delete s.taste.related[last.artist.id];
      s.pending.unshift(last.artist);
    }
    return this.changed(sid, s);
  }

  private async draw(s: Session): Promise<ArtistCard | null> {
    const next = nextCandidate(s.taste, s.pending.map((c) => c.id), Math.random);
    if (!next) return null;
    s.pending.push(next.artist);
    const { id, name, style, scene } = next.artist;
    const clip = await artistClip(id).catch(() => null);
    return {
      id, name, style, reason: this.reason(next.why, next.artist, s.taste), scene: sceneLabel(scene),
      picture: clip?.picture ? media.cover(clip.picture) : null,
      clip: clip?.preview ? { title: clip.title, url: clip.preview } : null,
    };
  }

  private reason(why: Why, c: Candidate, t: Taste): string {
    if (c.near.length) {
      const names = liked(t).filter((a) => c.near.includes(a.id)).slice(-2).map((a) => a.name);
      return `Proche de ${names.join(" et ")}`;
    }
    return why === "explore" ? `Pour changer : ${sceneLabel(c.scene)}` : sceneLabel(c.scene);
  }
}

export const tastes = new TasteService();

/** Morceaux tirés des artistes aimés ; ceux de `first` passent en priorité. */
export async function tasteTracks(t: Taste, artists: number, perArtist: number, first = new Set<string>()): Promise<Track[]> {
  const likes = liked(t);
  const priority = likes.filter((a) => first.has(a.id)).slice(0, artists);
  const rest = likes.filter((a) => !priority.includes(a));
  const load = (a: Candidate) => artistTracks(a.id);
  const [a, b] = await Promise.all([
    sampleEach(priority, artists, perArtist, load), sampleEach(rest, artists - priority.length, perArtist, load),
  ]);
  return [...a, ...b];
}
