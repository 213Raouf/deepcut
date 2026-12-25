import { TUNES, type Voice } from "./tunes";

/** Petit synthétiseur : rend les airs et les ambiances en WAV mono. */
const RATE = 22_050;
const SEMI: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const freq = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export function parse(notes: string): { midi: number | null; beats: number }[] {
  return notes.split(" ").map((n) => {
    const m = n.match(/^(?:r|([a-g])(#?)(\d))(?::([\d.]+))?$/);
    if (!m) throw new Error(`Note illisible : ${n}`);
    return { midi: m[1] ? SEMI[m[1]]! + (m[2] ? 1 : 0) + 12 * (Number(m[3]) + 1) : null, beats: Number(m[4] ?? 1) };
  });
}

const TAU = Math.PI * 2;
const TIMBRE: Record<Voice, (f: number, t: number, len: number) => number> = {
  piano: (f, t) => {
    let s = 0;
    for (let k = 1; k <= 6; k++) s += Math.sin(TAU * f * k * t) * Math.exp(-t * (1.6 + k * 1.1)) / k ** 1.3;
    return s * 0.75;
  },
  orgue: (f, t, len) => {
    const env = Math.min(1, t / 0.03) * Math.min(1, Math.max(0, len - t) / 0.08);
    return env * 0.42 * (Math.sin(TAU * f * t) + 0.6 * Math.sin(TAU * f * 2 * t) + 0.3 * Math.sin(TAU * f * 3 * t) + 0.5 * Math.sin(Math.PI * f * t));
  },
  boite: (f, t) => 0.7 * (Math.sin(TAU * f * 2 * t) * Math.exp(-t * 3) + 0.4 * Math.sin(TAU * f * 5.4 * t) * Math.exp(-t * 9)),
  cordes: (f, t, len) => {
    const env = Math.min(1, t / 0.07) * Math.min(1, Math.max(0, len + 0.05 - t) / 0.12);
    const vib = t + 0.0006 * Math.sin(TAU * 5.5 * t) * Math.min(1, t * 3);
    let s = 0;
    for (let k = 1; k <= 7; k++) s += (Math.sin(TAU * f * k * vib) + Math.sin(TAU * f * 1.004 * k * vib)) / k ** 1.5;
    return env * s * 0.27;
  },
  retro: (f, t, len) => {
    const env = Math.min(1, t / 0.004) * Math.exp(-t * 1.5) * Math.min(1, Math.max(0, len * 0.9 - t) / 0.02);
    let s = 0;
    for (let k = 1; k <= 9; k += 2) s += Math.sin(TAU * f * k * t) / k;
    return env * s * 0.6;
  },
};

function add(out: Float32Array, at: number, len: number, gain: number, wave: (t: number) => number) {
  const from = Math.round(at * RATE);
  const n = Math.round(len * RATE);
  // Ce qui dépasse la fin revient au début : la boucle s'enchaîne sans coupure.
  for (let i = 0; i < n; i++) out[(from + i) % out.length]! += wave(i / RATE) * gain;
}

function wav(out: Float32Array): ArrayBuffer {
  const wet = out.slice();
  for (const [ms, g] of [[113, 0.22], [197, 0.15], [311, 0.1]] as const) {
    const d = Math.round(ms * RATE / 1000);
    for (let i = 0; i < out.length; i++) wet[i]! += out[(i - d + out.length) % out.length]! * g;
  }
  let peak = 0.01;
  for (const v of wet) peak = Math.max(peak, Math.abs(v));
  const buf = new ArrayBuffer(44 + wet.length * 2);
  const v = new DataView(buf);
  const text = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  text(0, "RIFF"); v.setUint32(4, 36 + wet.length * 2, true); text(8, "WAVEfmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  text(36, "data"); v.setUint32(40, wet.length * 2, true);
  wet.forEach((x, i) => v.setInt16(44 + i * 2, (x / peak) * 27_000, true));
  return buf;
}

const memo = <T,>(make: (key: string) => T) => {
  const done = new Map<string, T>();
  return (key: string) => done.get(key) ?? (done.set(key, make(key)), done.get(key)!);
};

/** Un air complet, prêt à boucler. */
export const tuneWav = memo((id: string) => {
  const t = TUNES[Number(id.slice(3))]!;
  const beat = 60 / t.bpm;
  const notes = parse(t.notes);
  const total = notes.reduce((s, n) => s + n.beats, 0);
  const out = new Float32Array(Math.round((Math.ceil(total) + 2) * beat * RATE));
  let at = 0;
  for (const { midi, beats } of notes) {
    const len = beats * beat;
    if (midi !== null) {
      const ring = t.voice === "piano" || t.voice === "boite" ? Math.max(len, 1.1) : len + 0.05;
      add(out, at, ring, 0.8, (s) => TIMBRE[t.voice](freq(midi), s, len));
      add(out, at, ring, 0.22, (s) => TIMBRE[t.voice](freq(midi - 12), s, len));
    }
    at += len;
  }
  return wav(out);
});

/* ---------- Ambiances du swipe : une boucle rythmique par famille de style ---------- */

interface Groove { bpm: number; kick: string; snare: string; hat: string; bass: number[]; chord: number[][]; voice: Voice; swing?: number }
const GROOVES: Record<string, Groove> = {
  rap: { bpm: 84, kick: "x..x..x.x..x....", snare: "....x.......x...", hat: "x.x.x.xxx.x.x.xx", bass: [33, 33, 29, 28], chord: [[57, 60, 64], [57, 60, 64], [53, 57, 60], [52, 56, 59]], voice: "piano" },
  rai: { bpm: 104, kick: "x...x...x...x...", snare: "...x..x....x..x.", hat: "x.xxx.xxx.xxx.xx", bass: [38, 38, 39, 38], chord: [[62, 66, 69], [62, 66, 69], [63, 67, 70], [62, 66, 69]], voice: "retro" },
  pop: { bpm: 116, kick: "x...x...x...x...", snare: "....x.......x...", hat: "..x...x...x...x.", bass: [36, 43, 45, 41], chord: [[60, 64, 67], [59, 62, 67], [60, 64, 69], [60, 65, 69]], voice: "retro" },
  rock: { bpm: 132, kick: "x.....x.x.x.....", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x.", bass: [40, 43, 45, 38], chord: [[52, 59, 64], [55, 62, 67], [57, 64, 69], [50, 57, 62]], voice: "cordes" },
  electro: { bpm: 124, kick: "x...x...x...x...", snare: "....x.......x...", hat: "..x...x...x...xx", bass: [33, 33, 36, 31], chord: [[57, 60, 64, 67], [57, 60, 64, 67], [60, 64, 67, 71], [55, 59, 62, 65]], voice: "orgue" },
  afro: { bpm: 106, kick: "x...x...x...x...", snare: "...x..x....x..x.", hat: "x.xxx.x.x.xxx.x.", bass: [41, 38, 34, 36], chord: [[65, 69, 72], [62, 65, 69], [58, 62, 65], [60, 64, 67]], voice: "boite" },
  latin: { bpm: 94, kick: "x...x...x...x...", snare: "...x..x....x..x.", hat: "..x...x...x...x.", bass: [45, 41, 36, 43], chord: [[57, 60, 64], [57, 60, 65], [55, 60, 64], [55, 59, 62]], voice: "piano" },
  folk: { bpm: 92, kick: "x.......x.......", snare: "................", hat: "....x.......x...", bass: [38, 45, 43, 38], chord: [[62, 65, 69], [57, 60, 64], [55, 58, 62], [62, 65, 69]], voice: "piano" },
  reggae: { bpm: 78, kick: "........x.......", snare: "........x.......", hat: "x.x.x.x.x.x.x.x.", bass: [36, 41, 36, 43], chord: [[60, 64, 67], [60, 65, 69], [60, 64, 67], [59, 62, 67]], voice: "orgue" },
};
const FAMILY: Record<string, string> = {
  rnb: "rap", punjabi: "rai", chaabi: "rai", "classique arabe": "folk", kabyle: "folk", gnawa: "folk", chanson: "folk", kpop: "pop", citypop: "pop",
  bollywood: "rai", rumba: "afro", mbalax: "afro", zouk: "afro", kompa: "afro", funk: "latin", reggaeton: "latin", salsa: "latin", bossa: "latin",
  corridos: "latin", flamenco: "folk", fado: "folk", country: "folk", jazz: "folk", dancehall: "reggae",
};

export const grooveUrl = memo((style: string) => {
  const g = GROOVES[style] ?? GROOVES[FAMILY[style] ?? "pop"]!;
  const step = 60 / g.bpm / 4;
  const out = new Float32Array(Math.round(step * 64 * RATE));
  let seed = 1;
  const noise = () => ((seed = (seed * 16_807) % 2_147_483_647) / 1_073_741_824) - 1;
  for (let i = 0; i < 64; i++) {
    const at = i * step, s = i % 16, bar = i >> 4;
    if (g.kick[s] === "x") add(out, at, 0.35, 1, (t) => Math.sin(TAU * (45 * t + 9 * (1 - Math.exp(-t * 28)))) * Math.exp(-t * 9));
    if (g.snare[s] === "x") add(out, at, 0.18, 0.42, (t) => (noise() * 0.8 + Math.sin(TAU * 190 * t)) * Math.exp(-t * 22));
    if (g.hat[s] === "x") add(out, at, 0.05, 0.13, (t) => noise() * Math.exp(-t * 80));
    if (g.kick[s] === "x") add(out, at, step * 3, 0.55, (t) => Math.sin(TAU * freq(g.bass[bar]!) * t) * Math.min(1, t * 90) * Math.exp(-t * 3));
    if (g.voice === "orgue" ? s % 4 === 2 : s % 8 === 0 || s === 6) {
      for (const m of g.chord[bar]!) add(out, at, step * 5, 0.16, (t) => TIMBRE[g.voice](freq(m), t, step * 3));
    }
  }
  return URL.createObjectURL(new Blob([wav(out)], { type: "audio/wav" }));
});
