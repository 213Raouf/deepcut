import type { ArtistCard, ArtistNode, TasteView } from "../shared/types";
import { compact } from "../shared/text";
import { locate } from "./artists";
import { loadTaste, storeTaste } from "./db";
import { atlas, shownScene } from "./engine/atlas";
import {
  emptyTaste, liked, MIN_LIKES, nextCandidate, SCENES, topStyles, treeBranch, treeRoots, type Candidate, type Taste, type Why,
} from "./engine/taste";
import type { Track } from "./engine/track";
import { media } from "./media";
import { artistClip, artistPicture, artistTracks, searchArtists } from "./providers/deezer";
import { UserError } from "./providers/http";
import { sampleEach } from "./providers/profile";

const MAX_SWIPES = 300;
const IDLE_MS = 30 * 60_000;

const ROOTS = 12;

interface Session {
  taste: Taste; pending: Candidate[]; used: number;
  /** Artistes déjà montrés dans l'arbre, et résultats de recherche qu'on peut choisir. */
  shown: Set<string>; found: Map<string, Candidate>;
  save?: NodeJS.Timeout;
}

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
      p = loadTaste(sid).then((t) => {
        // Les artistes hors carte sont situés à nouveau d'après leurs voisins.
        t?.swipes.forEach(({ artist: a }) => a.around && atlas.place(a.id, a.name, 0, a.around));
        return { taste: t ?? emptyTaste(), pending: [], used: 0, shown: new Set<string>(), found: new Map<string, Candidate>() };
      });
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
    s.shown.clear();
    return this.changed(sid, s);
  }

  /* ---------- L'arbre ---------- */

  private hidden = (s: Session) => new Set([...s.shown, ...s.taste.swipes.map((x) => x.artist.id)]);

  private async nodes(s: Session, list: Candidate[], from: string | null = null): Promise<ArtistNode[]> {
    const picked = new Set(liked(s.taste).map((a) => a.id));
    return Promise.all(list.map(async (c) => {
      const url = await artistPicture(c.id).catch(() => null);
      return { id: c.id, name: c.name, style: c.style, scene: this.country(c), picture: url && media.cover(url), from, picked: picked.has(c.id) };
    }));
  }

  /** La base : des artistes connus et très différents. `more` en ajoute sans répéter les précédents. */
  async roots(sid: string, more: boolean): Promise<ArtistNode[]> {
    const s = await this.session(sid);
    if (!more) s.shown.clear();
    const own = more ? [] : liked(s.taste).slice(-24);
    const fresh = treeRoots(s.taste, this.hidden(s), ROOTS, Math.random);
    fresh.forEach((c) => s.shown.add(c.id));
    return this.nodes(s, [...own, ...fresh]);
  }

  /** Choisit un artiste et ouvre ses branches, ou le retire. */
  async pick(sid: string, id: string, on: boolean): Promise<{ view: TasteView; branch: ArtistNode[] }> {
    const s = await this.session(sid);
    s.taste.swipes = s.taste.swipes.filter((x) => x.artist.id !== id);
    if (!on) return { view: this.changed(sid, s), branch: [] };
    if (s.taste.swipes.length >= MAX_SWIPES) throw new UserError("Ton profil est déjà très complet !");
    const a = atlas.artists[atlas.index(id) ?? -1];
    const artist = s.found.get(id) ?? (a && { id, name: a.name, scene: a.scenes.find((x) => s.taste.scenes.includes(x)) ?? a.scenes[0]!, style: a.style, near: [] });
    if (!artist) throw new UserError("Cet artiste n'est plus proposé. Recharge la page.");
    s.taste.swipes.push({ artist, liked: true });
    s.shown.add(id);
    const branch = treeBranch(s.taste, id, this.hidden(s), Math.random);
    branch.forEach((c) => s.shown.add(c.id));
    return { view: this.changed(sid, s), branch: await this.nodes(s, branch, id) };
  }

  /** Cherche dans la carte, puis chez Deezer pour les artistes plus confidentiels. */
  async search(sid: string, q: string): Promise<ArtistNode[]> {
    const s = await this.session(sid);
    const toCandidate = (i: number, around?: string[]): Candidate => {
      const a = atlas.artists[i]!;
      return { id: a.id, name: a.name, scene: a.scenes[0]!, style: a.style, near: [], ...(around && { around: around.slice(0, 12) }) };
    };
    const local = atlas.search(q, 5).filter((i) => i < atlas.size).map((i) => toCandidate(i));
    const exact = local.some((c) => compact(c.name) === compact(q));
    const remote = exact || local.length >= 5 ? [] : (await searchArtists(q).catch(() => [])).filter((a) => !local.some((c) => c.id === a.id));
    const placed = await Promise.all(remote.slice(0, 5 - local.length).map(async (a) => {
      const spot = await locate(a.id, a.name, a.fans).catch(() => null);
      return spot && toCandidate(spot.index, spot.around);
    }));
    const list = [...local, ...placed.filter((c) => c !== null)];
    if (s.found.size > 200) s.found.clear();
    list.forEach((c) => s.found.set(c.id, c));
    return this.nodes(s, list);
  }

  /** Ouvre une pile de cartes. Deux d'avance suffisent : au-delà, elles ignoreraient les derniers choix. */
  async deal(sid: string): Promise<ArtistCard[]> {
    const s = await this.session(sid);
    s.pending = [];
    const cards = await Promise.all([this.draw(s), this.draw(s), this.draw(s)]);
    return cards.filter((c) => c !== null);
  }

  async swipe(sid: string, id: string, like: boolean | null): Promise<{ view: TasteView; card: ArtistCard | null }> {
    const s = await this.session(sid);
    const artist = s.pending.find((c) => c.id === id);
    if (!artist) throw new UserError("Cette carte n'est plus valable. Recharge la page.");
    if (s.taste.swipes.length >= MAX_SWIPES) throw new UserError("Ton profil est déjà très complet !");
    s.pending = s.pending.filter((c) => c !== artist);
    s.taste.swipes.push({ artist, liked: like });
    const view = this.changed(sid, s);
    return { view, card: await this.draw(s) };
  }

  async undo(sid: string): Promise<TasteView> {
    const s = await this.session(sid);
    const last = s.taste.swipes.pop();
    if (last) {
      s.pending.unshift(last.artist);
    }
    return this.changed(sid, s);
  }

  private async draw(s: Session): Promise<ArtistCard | null> {
    const next = nextCandidate(s.taste, s.pending.map((c) => c.id), Math.random);
    if (!next) return null;
    s.pending.push(next.artist);
    const { id, name, style } = next.artist;
    const clip = await artistClip(id).catch(() => null);
    return {
      id, name, style, reason: this.reason(next.why, next.artist, s.taste), scene: this.country(next.artist),
      picture: clip?.picture ? media.cover(clip.picture) : null,
      clip: clip?.preview ? { title: clip.title, url: clip.preview } : null,
    };
  }

  private country = (c: Candidate) => shownScene(atlas.artists[atlas.index(c.id) ?? -1], c.scene);

  private reason(why: Why, c: Candidate, t: Taste): string {
    if (c.near.length) {
      const names = liked(t).filter((a) => c.near.includes(a.id)).slice(-2).map((a) => a.name);
      return `Proche de ${names.join(" et ")}`;
    }
    const country = this.country(c);
    return why === "explore" ? (country ? `Pour changer : ${country}` : "Pour changer") : country ?? "À découvrir";
  }
}

export const tastes = new TasteService();

/** Quelques titres phares de chacun de ces artistes. */
export const tasteTracks = (artists: Candidate[], perArtist: number): Promise<Track[]> =>
  sampleEach(artists, artists.length, perArtist, (a) => artistTracks(a.id));
