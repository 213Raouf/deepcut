import atlasJson from "../../shared/artists.json";
import scenesJson from "../../shared/scenes.json";
import { compact } from "../../shared/text";

/**
 * La carte des artistes : chacun a un vecteur, et deux vecteurs voisins désignent deux artistes
 * écoutés par les mêmes gens. Construite par scripts/crawl.ts puis scripts/build-model.ts.
 */
export interface Artist {
  id: string;
  name: string;
  fans: number;
  scenes: string[];
  style: string;
  /** Notoriété de 0 à 1, surtout relative à sa scène : une star du raï vaut une star de la pop. */
  fame: number;
  /** Confiance dans le pays, de 0 à 1. Vaut 1 quand il est connu, moins quand il est déduit. */
  sure: number;
}
/** Places pour les artistes absents de la carte, situés à la volée d'après leurs voisins. */
const GUESTS = 4000;
export interface AtlasFile { dims: number; vectors: string; artists: [string, string, number, string, string, number][] }

export class Atlas {
  readonly artists: Artist[];
  /** Les artistes de la carte viennent en premier ; au-delà, ce sont les ajouts de passage, jamais proposés d'office. */
  readonly size: number;
  private vectors: Float32Array;
  private byId = new Map<string, number>();
  private byName = new Map<string, number>();

  constructor(private file: AtlasFile) {
    const { dims, artists } = file;
    const bytes = Uint8Array.from(atob(file.vectors), (c) => c.charCodeAt(0));
    this.vectors = new Float32Array((artists.length + GUESTS) * dims);
    this.vectors.set(new Int8Array(bytes.buffer));
    for (let i = 0; i < artists.length; i++) {
      const v = this.vectors.subarray(i * dims, (i + 1) * dims);
      const norm = Math.hypot(...v) || 1;
      for (let d = 0; d < dims; d++) v[d]! /= norm;
    }
    const rank = (values: number[]) => {
      const sorted = [...values].sort((a, b) => a - b);
      return (x: number) => {
        let lo = 0, hi = sorted.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (sorted[mid]! < x) lo = mid + 1;
          else hi = mid;
        }
        return sorted.length > 1 ? lo / (sorted.length - 1) : 1;
      };
    };
    const world = rank(artists.map((a) => a[2]));
    const local = new Map<string, (x: number) => number>();
    for (const s of new Set(artists.map((a) => a[3].split("+")[0]!))) {
      local.set(s, rank(artists.filter((a) => a[3].split("+")[0] === s).map((a) => a[2])));
    }
    this.artists = artists.map(([id, name, fans, scene, style, sure], i) => {
      const scenes = scene.split("+");
      this.byId.set(id, i);
      const key = compact(name);
      const known = this.byName.get(key);
      if (known === undefined || artists[known]![2] < fans) this.byName.set(key, i);
      return { id, name, fans, scenes, style, sure: sure / 100, fame: 0.65 * local.get(scenes[0]!)!(fans) + 0.35 * world(fans) };
    });
    this.size = artists.length;
  }
  /** Situe un artiste inconnu au milieu de ses voisins connus. */
  place(id: string, name: string, fans: number, neighbours: readonly string[]): number | undefined {
    const known = this.byId.get(id);
    if (known !== undefined) return known;
    const near = neighbours.flatMap((n) => this.byId.get(n) ?? []).slice(0, 12);
    const i = this.artists.length, { dims } = this.file;
    if (near.length < 2 || i >= this.size + GUESTS) return undefined;
    const v = this.vectors.subarray(i * dims, (i + 1) * dims);
    for (const n of near) for (let d = 0; d < dims; d++) v[d]! += this.vectors[n * dims + d]!;
    const norm = Math.hypot(...v) || 1;
    for (let d = 0; d < dims; d++) v[d]! /= norm;
    const vote = (values: string[]) => {
      const n = new Map<string, number>();
      values.forEach((x) => n.set(x, (n.get(x) ?? 0) + 1));
      return [...n].sort((a, b) => b[1] - a[1])[0]![0];
    };
    const around = near.map((n) => this.artists[n]!);
    this.artists.push({
      id, name, fans, scenes: [vote(around.map((a) => a.scenes[0]!))], style: vote(around.map((a) => a.style)), sure: 0.5,
      fame: Math.min(...around.map((a) => a.fame)),
    });
    this.byId.set(id, i);
    if (!this.byName.has(compact(name))) this.byName.set(compact(name), i);
    return i;
  }
  /** Recherche par début de nom, puis par début de mot. */
  search(q: string, count: number): number[] {
    const key = compact(q);
    if (!key) return [];
    const out: { i: number; s: number }[] = [];
    this.artists.forEach((a, i) => {
      const n = compact(a.name);
      const s = n === key ? 3 : n.startsWith(key) ? 2 : key.length > 2 && a.name.split(/\s+/).some((w) => compact(w).startsWith(key)) ? 1 : 0;
      if (s) out.push({ i, s: s + a.fame });
    });
    return out.sort((a, b) => b.s - a.s).slice(0, count).map((x) => x.i);
  }
  index = (id: string) => this.byId.get(id);
  named = (name: string) => this.byName.get(compact(name));

  /** Proximité de -1 à 1. */
  sim(a: number, b: number): number {
    const { dims } = this.file, v = this.vectors;
    let s = 0;
    for (let d = 0, i = a * dims, j = b * dims; d < dims; d++) s += v[i + d]! * v[j + d]!;
    return s;
  }
  /** Artistes les plus proches, du plus proche au plus lointain. */
  around(a: number, count: number, keep: (i: number) => boolean = () => true): { i: number; s: number }[] {
    const all: { i: number; s: number }[] = [];
    for (let i = 0; i < this.size; i++) if (i !== a && keep(i)) all.push({ i, s: this.sim(a, i) });
    return all.sort((x, y) => y.s - x.s).slice(0, count);
  }
}

export const SCENES = (scenesJson as { id: string; label: string }[]).map(({ id, label }) => ({ id, label }));
export const sceneLabel = (id: string) => SCENES.find((s) => s.id === id)?.label ?? id;
/** Pays à afficher : en dessous de 60 % de certitude, il est faux une fois sur deux. */
export const shownScene = (a: Artist | undefined, scene: string) => (a && a.sure < 0.6 ? null : sceneLabel(scene));
export const atlas = new Atlas(atlasJson as unknown as AtlasFile);
