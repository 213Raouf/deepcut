"use client";
import { serverNow } from "./socket";

/** Lecteur unique : l'horloge de Web Audio permet un départ calé à la milliseconde. */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let analyser: AnalyserNode | null = null;
let current: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
let volume = 0.8;

function ensure(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: "interactive" });
    master = ctx.createGain();
    analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.78;
    const stored = Number(localStorage.getItem("deepcut:volume") ?? "0.8");
    volume = Number.isFinite(stored) ? stored : 0.8;
    master.gain.value = volume ** 2;
    // L'analyseur est branché avant le volume : l'onde reste visible même son coupé.
    analyser.connect(master).connect(ctx.destination);
  }
  return ctx;
}

/** À appeler dans un geste utilisateur, sinon le navigateur garde le son bloqué. */
export async function unlockAudio(): Promise<boolean> {
  const c = ensure();
  if (c.state !== "running") await Promise.race([c.resume(), new Promise((r) => setTimeout(r, 400))]);
  return isUnlocked();
}
export const isUnlocked = () => ctx?.state === "running";

export async function loadClip(url: string): Promise<AudioBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Extrait indisponible");
  return ensure().decodeAudioData(await res.arrayBuffer());
}

/** Lance l'extrait à l'instant serveur donné, ou le rejoint en cours de route. */
export function playAt(buffer: AudioBuffer, startsAt: number) {
  stopAudio();
  const c = ensure();
  const lead = (startsAt - serverNow()) / 1000 - (c.outputLatency || 0);
  const source = c.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const gain = c.createGain();
  source.connect(gain).connect(analyser!);
  if (lead >= 0) source.start(c.currentTime + lead);
  else source.start(0, -lead % buffer.duration);
  current = { source, gain };
}

export function stopAudio(fade = 0.25) {
  if (!current || !ctx) return;
  const { source, gain } = current;
  current = null;
  gain.gain.setTargetAtTime(0, ctx.currentTime, fade / 3);
  source.stop(ctx.currentTime + fade);
}

export const getVolume = () => volume;
export function setVolume(v: number) {
  volume = v;
  localStorage.setItem("deepcut:volume", String(v));
  if (ctx && master) master.gain.setTargetAtTime(v ** 2, ctx.currentTime, 0.02);
}
export const getAnalyser = () => (current ? analyser : null);
