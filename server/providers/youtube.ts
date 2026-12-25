import { config } from "../config";
import type { Track } from "../engine/track";
import { parseVideoTitle } from "../../shared/text";
import { getJson, http, UserError } from "./http";

function toTrack(id: string, rawTitle: string, channel: string): Track {
  return {
    id: `yt:${id}`,
    youtubeId: id,
    ...parseVideoTitle(rawTitle, channel),
    coverUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    links: { youtube: `https://www.youtube.com/watch?v=${id}` },
  };
}

const decodeXml = (s: string) =>
  s.replace(/&(?:lt|gt|quot|apos|#39|amp);/g, (e) =>
    ({ "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&#39;": "'", "&amp;": "&" })[e]!);

/** Flux public d'une playlist : sans clé, mais limité par YouTube à 15 vidéos. */
export function parseFeed(xml: string): { name: string; tracks: Track[] } {
  const pick = (s: string, tag: string) => decodeXml(s.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1] ?? "");
  const [head = "", ...entries] = xml.split("<entry>");
  return {
    name: pick(head, "title") || "Playlist YouTube",
    tracks: entries.map((e) => toTrack(pick(e, "yt:videoId"), pick(e, "title"), pick(e, "name")))
      .filter((t) => t.youtubeId),
  };
}

export async function youtubePlaylist(id: string): Promise<{ name: string; tracks: Track[] }> {
  if (!config.youtubeKey) {
    const res = await http(`${config.hosts.youtube}/feeds/videos.xml?playlist_id=${id}`);
    if (res.status === 404) throw new UserError("Playlist YouTube introuvable ou privée.");
    if (!res.ok) throw new Error(`Flux YouTube HTTP ${res.status}`);
    return parseFeed(await res.text());
  }
  interface Item { snippet: { title: string; videoOwnerChannelTitle?: string; resourceId: { videoId: string } } }
  const url = (path: string, q: Record<string, string>) =>
    `${config.hosts.youtubeApi}/${path}?${new URLSearchParams({ ...q, key: config.youtubeKey! })}`;
  const head = await getJson<{ items: { snippet: { title: string } }[] }>(url("playlists", { part: "snippet", id }));
  if (!head.items[0]) throw new UserError("Playlist YouTube introuvable ou privée.");
  const tracks: Track[] = [];
  let pageToken = "";
  do {
    const page = await getJson<{ items: Item[]; nextPageToken?: string }>(
      url("playlistItems", { part: "snippet", playlistId: id, maxResults: "50", ...(pageToken && { pageToken }) }));
    for (const { snippet: s } of page.items) {
      // Les vidéos supprimées ou privées n'ont plus de chaîne propriétaire.
      if (s.videoOwnerChannelTitle) tracks.push(toTrack(s.resourceId.videoId, s.title, s.videoOwnerChannelTitle));
    }
    pageToken = page.nextPageToken ?? "";
  } while (pageToken && tracks.length < 500);
  return { name: head.items[0].snippet.title, tracks };
}
