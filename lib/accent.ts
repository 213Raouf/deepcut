"use client";

/** Extrait de la pochette une teinte vive et lisible sur fond sombre. */
export async function accentFrom(src: string): Promise<string | null> {
  const img = new Image();
  img.src = src;
  try {
    await img.decode();
  } catch {
    return null;
  }
  const size = 36;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, size, size);
  const { data } = g.getImageData(0, 0, size, size);

  const bins = Array.from({ length: 24 }, () => ({ weight: 0, x: 0, y: 0, s: 0 }));
  for (let i = 0; i < data.length; i += 4) {
    const [r, gr, b] = [data[i]! / 255, data[i + 1]! / 255, data[i + 2]! / 255];
    const max = Math.max(r, gr, b), min = Math.min(r, gr, b), d = max - min;
    const l = (max + min) / 2;
    if (d < 0.08 || l < 0.08 || l > 0.95) continue;
    const s = d / (1 - Math.abs(2 * l - 1));
    const h = 60 * (max === r ? ((gr - b) / d + 6) % 6 : max === gr ? (b - r) / d + 2 : (r - gr) / d + 4);
    const bin = bins[Math.floor(h / 15) % 24]!;
    const w = s * d;
    bin.weight += w;
    bin.x += Math.cos((h * Math.PI) / 180) * w;
    bin.y += Math.sin((h * Math.PI) / 180) * w;
    bin.s += s * w;
  }
  const best = bins.reduce((a, b) => (b.weight > a.weight ? b : a));
  if (best.weight < 1) return "hsl(40 12% 82%)"; // pochette en noir et blanc
  const hue = (Math.atan2(best.y, best.x) * 180) / Math.PI;
  const sat = Math.min(88, Math.max(48, (best.s / best.weight) * 100));
  return `hsl(${Math.round((hue + 360) % 360)} ${Math.round(sat)}% 70%)`;
}

export const setAccent = (color: string | null) => {
  if (color) document.documentElement.style.setProperty("--accent", color);
  else document.documentElement.style.removeProperty("--accent");
};
