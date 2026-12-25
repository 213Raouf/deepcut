"use client";
import { useEffect, useRef } from "react";
import { getAnalyser } from "@/lib/audio";
import { serverNow } from "@/lib/socket";

const BARS = 96;

/** Visualiseur circulaire : le spectre de l'extrait autour, le temps restant au centre. */
export function Ring({ startsAt, endsAt, synthetic }: { startsAt: number | null; endsAt: number | null; synthetic: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const caption = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = canvas.current!;
    const g = el.getContext("2d")!;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const levels = new Float32Array(BARS);
    let spectrum = new Uint8Array(0);
    let frame = 0;

    const draw = () => {
      // React détache les refs avant de nettoyer l'effet : une dernière image peut encore passer.
      if (!label.current || !caption.current) return;
      frame = requestAnimationFrame(draw);
      const dpr = Math.min(devicePixelRatio, 2);
      const size = el.clientWidth;
      if (el.width !== Math.round(size * dpr)) el.width = el.height = Math.round(size * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, size, size);
      const accent = getComputedStyle(el).color;
      const now = serverNow();
      const total = startsAt && endsAt ? endsAt - startsAt : 1;
      const left = endsAt ? Math.max(0, endsAt - now) : 0;
      const waiting = !startsAt || now < startsAt;

      const an = getAnalyser();
      if (an) {
        if (spectrum.length !== an.frequencyBinCount) spectrum = new Uint8Array(an.frequencyBinCount);
        an.getByteFrequencyData(spectrum);
      }
      const c = size / 2, inner = size * 0.355, reach = size * 0.125;
      for (let i = 0; i < BARS; i++) {
        // Spectre en miroir : graves en bas, aigus en haut, sans couture visible.
        const m = i < BARS / 2 ? i : BARS - 1 - i;
        let v = 0;
        if (!waiting && !calm) {
          if (synthetic) v = 0.3 + 0.22 * Math.sin(now / 210 + m * 0.7) + 0.16 * Math.sin(now / 90 + m * 1.9);
          else if (an) v = spectrum[Math.floor(1 + 100 * (m / (BARS / 2)) ** 1.7)]! / 255;
        }
        levels[i]! += (v - levels[i]!) * 0.35;
        const a = Math.PI / 2 + ((i + 0.5) / BARS) * Math.PI * 2;
        const len = 3 + levels[i]! ** 1.4 * reach;
        const passed = ((i + 0.5) / BARS + 0.5) % 1 > left / total;
        g.strokeStyle = accent;
        g.globalAlpha = waiting ? 0.25 : passed ? 0.22 : 1;
        g.lineWidth = Math.max(2, size * 0.0095);
        g.lineCap = "round";
        g.beginPath();
        g.moveTo(c + Math.cos(a) * inner, c + Math.sin(a) * inner);
        g.lineTo(c + Math.cos(a) * (inner + len), c + Math.sin(a) * (inner + len));
        g.stroke();
      }
      g.globalAlpha = 1;

      const text = !startsAt ? "" : waiting ? String(Math.ceil((startsAt - now) / 1000)) : String(Math.ceil(left / 1000));
      const sub = !startsAt ? "Chargement" : waiting ? "Prêts ?" : "secondes";
      if (label.current.textContent !== text) label.current.textContent = text;
      if (caption.current.textContent !== sub) caption.current.textContent = sub;
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [startsAt, endsAt, synthetic]);

  return (
    <div className="relative aspect-square w-full" role="timer">
      <canvas ref={canvas} className="size-full text-accent" />
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span ref={label} className="text-[clamp(3rem,13dvh,6.5rem)] font-extrabold leading-none tracking-tighter tabular-nums" />
        <span ref={caption} className="mt-1 text-sm font-medium text-muted" />
      </div>
    </div>
  );
}
