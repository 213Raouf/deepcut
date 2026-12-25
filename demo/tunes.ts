import type { Track } from "../server/engine/track";

/**
 * Airs du domaine public, écrits en notes : la démo n'embarque aucun enregistrement.
 * Écriture : note, altération, octave, puis durée en temps après « : » (1 par défaut) ; « r » est un silence.
 */
export type Voice = "piano" | "orgue" | "boite" | "cordes" | "retro";
interface Tune { title: string; artist: string; year?: number; fame: number; bpm: number; voice: Voice; notes: string }

export const TUNES: Tune[] = [
  { title: "Lettre à Élise", artist: "Beethoven", year: 1810, fame: 95, bpm: 140, voice: "piano",
    notes: "e5:.5 d#5:.5 e5:.5 d#5:.5 e5:.5 b4:.5 d5:.5 c5:.5 a4 r:.5 c4:.5 e4:.5 a4:.5 b4 r:.5 e4:.5 g#4:.5 b4:.5 c5 r:.5 e4:.5 e5:.5 d#5:.5 e5:.5 d#5:.5 e5:.5 b4:.5 d5:.5 c5:.5 a4 r:.5 c4:.5 e4:.5 a4:.5 b4 r:.5 e4:.5 c5:.5 b4:.5 a4:2" },
  { title: "Ode à la joie", artist: "Beethoven", year: 1824, fame: 92, bpm: 126, voice: "orgue",
    notes: "e4 e4 f4 g4 g4 f4 e4 d4 c4 c4 d4 e4 e4:1.5 d4:.5 d4:2 e4 e4 f4 g4 g4 f4 e4 d4 c4 c4 d4 e4 d4:1.5 c4:.5 c4:2" },
  { title: "Symphonie n° 5", artist: "Beethoven", year: 1808, fame: 90, bpm: 160, voice: "cordes",
    notes: "r:.5 g4:.5 g4:.5 g4:.5 d#4:3 r:.5 f4:.5 f4:.5 f4:.5 d4:4 r:.5 g4:.5 g4:.5 g4:.5 d#4:.5 g#4:.5 g#4:.5 g#4:.5 g4:.5 d#5:.5 d#5:.5 d#5:.5 c5:3" },
  { title: "Petite musique de nuit", artist: "Mozart", year: 1787, fame: 88, bpm: 136, voice: "cordes",
    notes: "g4 r:.5 d4:.5 g4 r:.5 d4:.5 g4:.5 d4:.5 g4:.5 b4:.5 d5 r c5 r:.5 a4:.5 c5 r:.5 a4:.5 c5:.5 a4:.5 f#4:.5 a4:.5 d4 r" },
  { title: "Marche turque", artist: "Mozart", year: 1783, fame: 84, bpm: 128, voice: "piano",
    notes: "b4:.25 a4:.25 g#4:.25 a4:.25 c5 d5:.25 c5:.25 b4:.25 c5:.25 e5 f5:.25 e5:.25 d#5:.25 e5:.25 b5:.25 a5:.25 g#5:.25 a5:.25 b5:.25 a5:.25 g#5:.25 a5:.25 c6 a5:.5 c6:.5 b5:.5 a5:.5 g5:.5 a5:.5 b5:.5 a5:.5 g5:.5 a5:.5 b5:.5 a5:.5 g5:.5 f#5:.5 e5" },
  { title: "Ah ! vous dirai-je, maman", artist: "Chanson enfantine", year: 1761, fame: 90, bpm: 120, voice: "boite",
    notes: "c5 c5 g5 g5 a5 a5 g5:2 f5 f5 e5 e5 d5 d5 c5:2 g5 g5 f5 f5 e5 e5 d5:2" },
  { title: "Au clair de la lune", artist: "Chanson enfantine", fame: 89, bpm: 132, voice: "boite",
    notes: "c5 c5 c5 d5 e5:2 d5:2 c5 e5 d5 d5 c5:4 d5 d5 d5 d5 a4:2 a4:2 d5 c5 b4 a4 g4:4" },
  { title: "Frère Jacques", artist: "Chanson enfantine", fame: 90, bpm: 126, voice: "retro",
    notes: "c5 d5 e5 c5 c5 d5 e5 c5 e5 f5 g5:2 e5 f5 g5:2 g5:.5 a5:.5 g5:.5 f5:.5 e5 c5 g5:.5 a5:.5 g5:.5 f5:.5 e5 c5 c5 g4 c5:2 c5 g4 c5:2" },
  { title: "Alouette", artist: "Chanson enfantine", fame: 74, bpm: 126, voice: "retro",
    notes: "f4:1.5 g4:.5 a4 a4 g4:.5 f4:.5 g4:.5 a4:.5 f4 c4 f4:1.5 g4:.5 a4 a4 g4:.5 f4:.5 g4:.5 a4:.5 f4:2" },
  { title: "Sur le pont d'Avignon", artist: "Chanson enfantine", fame: 78, bpm: 144, voice: "boite",
    notes: "f4 f4 f4:2 g4 g4 g4:2 a4 a#4 c5 f4 e4 f4 g4 c4 f4 f4 f4:2 g4 g4 g4:2 a4 a#4 c5 f4 g4 e4 f4:2" },
  { title: "La Marseillaise", artist: "Rouget de Lisle", year: 1792, fame: 96, bpm: 112, voice: "orgue",
    notes: "d4:.25 d4:.5 d4:.25 g4 g4 a4 a4 d5:1.5 b4:.5 g4:.5 r:.25 g4:.25 b4:.75 g4:.25 e4 c5:2 a4:.75 f#4:.25 g4:2 r" },
  { title: "Toréador", artist: "Bizet", year: 1875, fame: 82, bpm: 112, voice: "cordes",
    notes: "c5 d5:.75 c5:.25 a4 a4 a4:.75 g4:.25 a4:.75 a#4:.25 a4:2 a#4 g4:.75 c5:.25 a4:2 f4 d4:.75 g4:.25 c4:2" },
  { title: "Le Lac des cygnes", artist: "Tchaïkovski", year: 1877, fame: 85, bpm: 108, voice: "cordes",
    notes: "f#5:2 b4:.5 c#5:.5 d5:.5 e5:.5 f#5:1.5 d5:.5 f#5:1.5 d5:.5 f#5:1.5 b4:.5 d5:.5 b4:.5 g4:.5 d5:.5 b4:3 r" },
  { title: "Dans l'antre du roi de la montagne", artist: "Grieg", year: 1876, fame: 80, bpm: 150, voice: "retro",
    notes: "b3:.5 c#4:.5 d4:.5 e4:.5 f#4:.5 d4:.5 f#4 f4:.5 c#4:.5 f4 e4:.5 c4:.5 e4 b3:.5 c#4:.5 d4:.5 e4:.5 f#4:.5 d4:.5 f#4:.5 b4:.5 a4:.5 f#4:.5 d4:.5 f#4:.5 a4:2" },
  { title: "Au matin", artist: "Grieg", year: 1876, fame: 72, bpm: 138, voice: "orgue",
    notes: "b4 g#4 f#4 e4 f#4 g#4 b4 g#4 f#4 e4 f#4:.5 g#4:.5 f#4:.5 g#4:.5 b4 g#4 b4 c#5 g#4 c#5 b4 g#4 f#4 e4:3" },
  { title: "Le Printemps", artist: "Vivaldi", year: 1725, fame: 86, bpm: 108, voice: "cordes",
    notes: "e4:.5 g#4:.5 g#4:.5 g#4:.5 f#4:.25 e4:.25 b4:1.5 b4:.25 a4:.25 g#4:.5 g#4:.5 g#4:.5 f#4:.25 e4:.25 b4:1.5 b4:.25 a4:.25 g#4:.5 a4:.25 b4:.25 a4:.5 g#4:.5 f#4 r:.5" },
  { title: "Vive le vent", artist: "James Pierpont", year: 1857, fame: 93, bpm: 184, voice: "boite",
    notes: "e5 e5 e5:2 e5 e5 e5:2 e5 g5 c5:1.5 d5:.5 e5:4 f5 f5 f5:1.5 f5:.5 f5 e5 e5 e5:.5 e5:.5 e5 d5 d5 e5 d5:2 g5:2" },
  { title: "Douce nuit", artist: "Franz Gruber", year: 1818, fame: 88, bpm: 100, voice: "orgue",
    notes: "g4:1.5 a4:.5 g4 e4:3 g4:1.5 a4:.5 g4 e4:3 d5:2 d5 b4:3 c5:2 c5 g4:3" },
  { title: "Joyeux anniversaire", artist: "Mildred et Patty Hill", year: 1893, fame: 97, bpm: 126, voice: "retro",
    notes: "g4:.75 g4:.25 a4 g4 c5 b4:2 g4:.75 g4:.25 a4 g4 d5 c5:2 g4:.75 g4:.25 g5 e5 c5 b4 a4 r" },
  { title: "Guillaume Tell", artist: "Rossini", year: 1829, fame: 81, bpm: 140, voice: "retro",
    notes: "b4:.25 b4:.25 b4:.5 b4:.25 b4:.25 b4:.5 b4:.25 b4:.25 e5:.5 f#5:.5 g#5:.5 b4:.25 b4:.25 b4:.5 b4:.25 b4:.25 e5:.5 g#5:.25 g#5:.25 f#5:.5 d#5:.5 b4:.5 b4:.25 b4:.25 b4:.5 b4:.25 b4:.25 b4:.5 b4:.25 b4:.25 e5:.5 f#5:.5 g#5:.5 e5:.25 g#5:.25 b5:1.5 a5:.25 g#5:.25 f#5:.25 e5:.5 g#5:.5 e5:.5" },
  { title: "Le Beau Danube bleu", artist: "Johann Strauss II", year: 1866, fame: 83, bpm: 168, voice: "cordes",
    notes: "d4 d4 f#4 a4 a4 a5 a5 r f#5 f#5 r d4 d4 f#4 a4 a4 a5 a5 r g5 g5 r c#4 c#4 e4 b4 b4 b5 b5 r g5 g5" },
  { title: "La donna è mobile", artist: "Verdi", year: 1851, fame: 82, bpm: 176, voice: "retro",
    notes: "f5 f5 f5 g#5:1.5 g5:.5 d#5 d#5 d#5 d#5 g5:1.5 f5:.5 c#5 f5 d#5 c#5 c#5:1.5 c5:.5 a#4 d#5 c#5 a#4 a#4:1.5 g#4:.5 g#4" },
  { title: "Chœur des fiançailles", artist: "Wagner", year: 1850, fame: 79, bpm: 92, voice: "orgue",
    notes: "f4 a#4:.75 a#4:.25 a#4:2 f4 c5:.75 a4:.25 a#4:2 f4 a#4:.75 d5:.25 d5 c5:.5 a#4:.5 a4 a#4:.75 c5:.25 c5:2" },
  { title: "Greensleeves", artist: "Traditionnel anglais", year: 1580, fame: 70, bpm: 104, voice: "piano",
    notes: "a4:.5 c5 d5:.5 e5:.75 f5:.25 e5:.5 d5 b4:.5 g4:.75 a4:.25 b4:.5 c5 a4:.5 a4:.75 g#4:.25 a4:.5 b4 g#4:.5 e4" },
  { title: "Ce n'est qu'un au revoir", artist: "Traditionnel écossais", year: 1788, fame: 81, bpm: 112, voice: "piano",
    notes: "c4 f4:1.5 f4:.5 f4 a4 g4:1.5 f4:.5 g4 a4 f4:1.5 f4:.5 a4 c5 d5:3 d5 c5:1.5 a4:.5 a4 f4 g4:1.5 f4:.5 g4 a4 f4:1.5 d4:.5 d4 c4 f4:3" },
  { title: "Berceuse", artist: "Brahms", year: 1868, fame: 83, bpm: 92, voice: "boite",
    notes: "e5:.5 e5:.5 g5:2 e5:.5 e5:.5 g5:2 e5:.5 g5:.5 c6 b5 a5 a5 g5 d5:.5 e5:.5 f5 d5 d5:.5 e5:.5 f5:2" },
  { title: "The Entertainer", artist: "Scott Joplin", year: 1902, fame: 84, bpm: 88, voice: "piano",
    notes: "d5:.25 d#5:.25 e5:.25 c6:.5 e5:.25 c6:.5 e5:.25 c6:1.25 c6:.25 d6:.25 d#6:.25 e6:.25 c6:.25 d6:.25 e6:.5 b5:.25 d6:.5 c6:1" },
];

const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Illustration dessinée sur place, à la place des photos et pochettes de Deezer. */
export function picture(seed: string, letter = ""): string {
  const h = hue(seed), k = h % 5;
  const rings = Array.from({ length: 9 }, (_, i) =>
    `<circle cx="${180 + k * 60}" cy="${230 + k * 18}" r="${60 + i * 52}" fill="none" stroke="hsl(${(h + i * 9) % 360} 85% ${72 - i * 5}%)" stroke-width="${26 - i * 2}" opacity=".5"/>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="750"><rect width="600" height="750" fill="hsl(${h} 62% 34%)"/>${rings}`
    + `<text x="300" y="400" text-anchor="middle" font-family="sans-serif" font-weight="800" font-size="300" fill="hsl(${h} 90% 92%)">${esc(letter)}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export const TRACKS: Track[] = TUNES.map((t, i) => ({
  id: `air${i}`, title: t.title, artists: [t.artist], year: t.year, popularity: t.fame,
  coverUrl: picture(t.title), previewUrl: `air${i}`, links: {}, checked: true,
}));
