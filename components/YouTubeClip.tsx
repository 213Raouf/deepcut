"use client";
import { useEffect, useRef } from "react";
import { getVolume } from "@/lib/audio";
import { serverNow } from "@/lib/socket";

interface YTPlayer { playVideo(): void; seekTo(s: number, a: boolean): void; setVolume(v: number): void; destroy(): void }
interface YTApi {
  Player: new (el: HTMLElement, o: object) => YTPlayer;
}
declare global {
  interface Window { YT?: YTApi; onYouTubeIframeAPIReady?: () => void }
}

let api: Promise<YTApi> | null = null;
function loadApi(): Promise<YTApi> {
  return (api ??= new Promise((done) => {
    if (window.YT?.Player) return done(window.YT);
    window.onYouTubeIframeAPIReady = () => done(window.YT!);
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    document.head.append(s);
  }));
}

/** Lecteur YouTube, pour les sons absents des catalogues qui fournissent un extrait. */
export function YouTubeClip({ videoId, startSeconds, startsAt, onReady }: {
  videoId: string; startSeconds: number; startsAt: number | null; onReady: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const ready = useRef(onReady);
  ready.current = onReady;

  useEffect(() => {
    let gone = false;
    const mount = document.createElement("div");
    host.current!.append(mount);
    void loadApi().then((YT) => {
      if (gone) return;
      const p = new YT.Player(mount, {
        width: 240, height: 240, videoId,
        playerVars: { controls: 0, disablekb: 1, playsinline: 1, start: startSeconds, rel: 0 },
        events: {
          onReady: () => {
            player.current = p;
            p.setVolume(getVolume() * 100);
            ready.current();
          },
        },
      });
    });
    return () => {
      gone = true;
      player.current?.destroy();
      player.current = null;
      host.current?.replaceChildren();
    };
  }, [videoId, startSeconds]);

  useEffect(() => {
    if (!startsAt) return;
    const wait = startsAt - serverNow();
    const t = setTimeout(() => {
      if (wait < 0) player.current?.seekTo(startSeconds - wait / 1000, true);
      player.current?.playVideo();
    }, Math.max(0, wait));
    return () => clearTimeout(t);
  }, [startsAt, startSeconds]);

  return <div ref={host} aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 size-[240px] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-full" />;
}
