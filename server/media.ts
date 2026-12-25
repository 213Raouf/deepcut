import type { ServerResponse } from "node:http";
import { randomId } from "./crypto";
import { http } from "./providers/http";

/**
 * Sert extraits et pochettes derrière des adresses opaques : l'URL d'origine permettrait de
 * retrouver le morceau pendant la manche. Rien n'est écrit sur disque.
 */
const AUDIO_TTL = 5 * 60_000;
const COVER_TTL = 60 * 60_000;

class Media {
  private audios = new Map<string, { data: Buffer; expires: number }>();
  private covers = new Map<string, { url: string; expires: number }>();
  private coverIds = new Map<string, string>();

  constructor() {
    setInterval(() => {
      const now = Date.now();
      for (const [k, v] of this.audios) if (v.expires < now) this.audios.delete(k);
      for (const [k, v] of this.covers) {
        if (v.expires >= now) continue;
        this.covers.delete(k);
        this.coverIds.delete(v.url);
      }
    }, 60_000).unref();
  }

  audio(data: Buffer): string {
    const id = randomId(18);
    this.audios.set(id, { data, expires: Date.now() + AUDIO_TTL });
    return `/api/audio/${id}`;
  }

  cover(url: string): string {
    let id = this.coverIds.get(url);
    if (!id) {
      id = randomId(18);
      this.coverIds.set(url, id);
    }
    this.covers.set(id, { url, expires: Date.now() + COVER_TTL });
    return `/api/cover/${id}`;
  }

  sendAudio(id: string, res: ServerResponse) {
    const hit = this.audios.get(id);
    if (!hit) return void res.writeHead(404).end();
    hit.expires = Date.now() + AUDIO_TTL;
    res.writeHead(200, {
      "Content-Type": "audio/mpeg", "Content-Length": hit.data.length, "Cache-Control": "private, no-store",
    }).end(hit.data);
  }

  async sendCover(id: string, res: ServerResponse) {
    const hit = this.covers.get(id);
    if (!hit) return void res.writeHead(404).end();
    const upstream = await http(hit.url).catch(() => null);
    const type = upstream?.headers.get("content-type") ?? "";
    if (!upstream?.ok || !/^image\/(jpeg|png|webp)/.test(type)) return void res.writeHead(502).end();
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "private, max-age=3600" })
      .end(Buffer.from(await upstream.arrayBuffer()));
  }
}

export const media = new Media();
