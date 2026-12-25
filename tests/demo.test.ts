import { describe, expect, it } from "vitest";
import { parse, tuneWav } from "../demo/synth";
import { TRACKS, TUNES } from "../demo/tunes";

describe("airs de la démo", () => {
  it("se lisent tous, sur une tessiture et une durée raisonnables", () => {
    for (const t of TUNES) {
      const notes = parse(t.notes);
      const seconds = notes.reduce((s, n) => s + n.beats, 0) * 60 / t.bpm;
      const pitched = notes.flatMap((n) => n.midi ?? []);
      expect(seconds, t.title).toBeGreaterThan(4.5);
      expect(Math.min(...pitched), t.title).toBeGreaterThanOrEqual(59);
      expect(Math.max(...pitched), t.title).toBeLessThanOrEqual(88);
    }
    expect(new Set(TRACKS.map((t) => t.title)).size).toBe(TRACKS.length);
  });
  it("produisent un son audible, sans saturation", () => {
    for (const id of ["air0", "air1", "air2", "air5", "air7"]) {
      const s = new Int16Array(tuneWav(id), 44);
      const peak = s.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      expect(peak).toBeGreaterThan(20_000);
      expect(peak).toBeLessThan(32_000);
    }
  });
});
