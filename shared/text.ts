/** Normalisation et comparaison tolérante de titres et d'artistes. */

const NOISE_WORDS = new Set(["and", "et", "the"]);

/** Met en minuscules, retire accents et ponctuation. Conserve les alphabets non latins. */
export function fold(input: string): string {
  const base = input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/œ/g, "oe").replace(/æ/g, "ae").replace(/ß/g, "ss").replace(/ø/g, "o").replace(/ł/g, "l")
    .replace(/\$/g, "s")
    .replace(/['’`´]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  const kept = base.split(" ").filter((w) => !NOISE_WORDS.has(w)).join(" ");
  return kept || base || input.trim().toLowerCase();
}

export const compact = (s: string) => fold(s).replace(/ /g, "");

const FEAT = /\b(?:feat|ft|featuring)\b\.?/i;
const VERSION =
  /\b(?:remaster(?:ed|is[ée])?|remix|live|instrumental|acoustic|acoustique|sped\s?up|slowed|reverb|demo|edit|version|mix|bonus|mono|stereo|deluxe)\b/i;

/** Titre sans invités, parenthèses ni mention de version : ce que le joueur doit trouver. */
export function coreTitle(title: string): string {
  let t = title.replace(/[([{][^)\]}]*[)\]}]/g, " ");
  const feat = t.search(FEAT);
  if (feat > 0) t = t.slice(0, feat);
  t = t.replace(/\s+[-–—]\s+(.*)$/u, (all, tail: string) => (VERSION.test(tail) ? "" : all));
  t = t.replace(/\s+/g, " ").trim();
  return t || title.trim();
}

/** Étiquette de version, pour ne pas confondre un live ou un remix avec l'original. */
export function versionTag(title: string): string {
  const m = fold(title).match(
    /\b(remix|live|instrumental|acoustic|acoustique|sped up|slowed|demo)\b/g,
  );
  const core = fold(coreTitle(title));
  return m ? [...new Set(m)].filter((w) => !core.split(" ").includes(w)).sort().join("+") : "";
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j]! + 1,
        cur[j - 1]! + 1,
        prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[b.length]!;
}

export function similarity(a: string, b: string): number {
  const x = compact(a), y = compact(b);
  const max = Math.max(x.length, y.length);
  return max === 0 ? 1 : 1 - levenshtein(x, y) / max;
}

const tolerance = (len: number) => (len <= 3 ? 0 : len <= 7 ? 1 : len <= 12 ? 2 : 3);
const digits = (s: string) => s.replace(/\D+/g, " ").trim();

function nearlyEqual(a: string, b: string): boolean {
  if (a === b) return true;
  // « Part 1 » et « Part 2 » ne sont pas une faute de frappe.
  if (digits(a) !== digits(b)) return false;
  const tol = tolerance(b.length);
  return Math.abs(a.length - b.length) <= tol && levenshtein(a, b) <= tol;
}

export type MatchLevel = "hit" | "close" | "miss";

/** Cherche l'une des cibles dans la proposition, y compris au milieu d'une phrase. */
export function matchGuess(guess: string, targets: string[]): MatchLevel {
  const words = fold(guess).split(" ").filter(Boolean);
  if (!words.length) return "miss";
  const whole = words.join("");
  let close = false;

  for (const target of targets) {
    const t = compact(target);
    if (!t) continue;
    if (nearlyEqual(whole, t)) return "hit";
    const tol = tolerance(t.length);
    for (let i = 0; i < words.length; i++) {
      let window = "";
      for (let j = i; j < words.length; j++) {
        window += words[j];
        if (window.length > t.length + tol) break;
        if (nearlyEqual(window, t)) return "hit";
      }
    }
    if (t.length >= 4 && 1 - levenshtein(whole, t) / Math.max(whole.length, t.length) >= 0.65) {
      close = true;
    }
  }
  return close ? "close" : "miss";
}

export const titleTargets = (title: string) => [...new Set([coreTitle(title), title])];

/** Déduit artiste et titre d'une vidéo (« Artiste - Titre (Clip officiel) »). */
export function parseVideoTitle(raw: string, channel: string): { title: string; artists: string[] } {
  const clean = raw
    .replace(
      /[([][^)\]]*\b(?:official|officiel|oficial|clip|video|vid[ée]o|audio|lyrics?|paroles|visuali[sz]er|hd|hq|4k|mv|prod)\b[^)\]]*[)\]]/gi,
      " ",
    )
    .replace(/\s*\|\s*.*$/, "")
    .replace(/\s+/g, " ")
    .trim() || raw.trim();
  const topic = channel.match(/^(.*) - Topic$/);
  if (topic) return { title: clean, artists: [topic[1]!] };
  const parts = clean.split(/\s+[-–—]\s+/);
  if (parts.length >= 2) {
    // « Titre - Artiste » : l'ordre est inversé quand la chaîne est celle du côté droit.
    const right = splitArtists(parts.at(-1)!);
    const owner = compact(channel.replace(/VEVO$/i, ""));
    if (right.some((a) => compact(a) === owner) && compact(parts[0]!) !== owner) {
      return { title: parts.slice(0, -1).join(" - "), artists: right };
    }
    const [artist, ...rest] = parts;
    return {
      title: rest.join(" - ").replace(/^["“«]\s*|\s*["”»]$/g, ""),
      artists: splitArtists(artist!),
    };
  }
  const name = channel.replace(/\s*(?:VEVO|Official|Officiel|TV)$/i, "").trim();
  return { title: clean, artists: [name || channel] };
}

export function splitArtists(s: string): string[] {
  const list = s.split(/\s*(?:,|\bfeat\.?|\bft\.?|\bfeaturing\b| x | × )\s*/i).map((a) => a.trim());
  return list.filter(Boolean);
}
