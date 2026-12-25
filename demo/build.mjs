/** Démo autonome : l'interface et le serveur de jeu réunis dans une seule page HTML. Usage : node demo/build.mjs */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import tailwind from "@tailwindcss/postcss";
import { build } from "esbuild";
import postcss from "postcss";

const root = resolve(import.meta.dirname, "..");
const shim = (n) => resolve(root, "demo/shims", n);
const SWAP = {
  "server/db": "db.ts", "server/crypto": "crypto.ts", "server/config": "config.ts", "server/media": "media.ts",
  "server/providers": "providers.ts", "server/providers/spotify": "providers.ts", "server/providers/deezer": "deezer.ts",
  "lib/socket": "socket.ts",
};
/** Phrases vraies en ligne mais fausses dans la démo. */
const TEXT = {
  // Personne ne peut rejoindre : tout se passe dans la page.
  "components/Lobby.tsx": [['<button className="btn-quiet"\n        onClick={() => (canShare', '<button hidden\n        onClick={() => (canShare']],
  "server/engine/room.ts": [['this.match?.kind === "world" ? []', "this.match ? []"]],
  "components/MatchIntro.tsx": [["On pioche dans les artistes que vous aimez.", "Dans la démo, on pioche dans des airs classiques."], ["On pioche dans la musique du monde entier.", "Dans la démo, on pioche dans des airs classiques."]],
  "components/QuickMatch.tsx": [["Des joueurs aux goûts proches, sur vos artistes.", "Des adversaires aux goûts proches des tiens."], ["Tout le monde joue ensemble, sur des artistes des quatre coins du monde.", "Tout le monde joue ensemble, peu importe les goûts."]],
};
const plugin = {
  name: "demo",
  setup(b) {
    b.onResolve({ filter: /^(\.|@\/)/ }, (a) => {
      const full = a.path.startsWith("@/") ? resolve(root, a.path.slice(2)) : resolve(dirname(a.importer), a.path);
      const hit = SWAP[full.slice(root.length + 1)];
      if (hit && !a.importer.includes("/demo/shims/")) return { path: shim(hit) };
      if (a.path.startsWith("@/")) return b.resolve(`./${a.path.slice(2)}`, { resolveDir: root, kind: a.kind });
    });
    b.onResolve({ filter: /^ioredis$/ }, () => ({ path: shim("empty.ts") }));
    b.onResolve({ filter: /^next\/(link|navigation)$/ }, () => ({ path: shim("router.tsx") }));
    b.onLoad({ filter: /\/(server|components)\/.*\.tsx?$/ }, (a) => {
      let s = readFileSync(a.path, "utf8").replaceAll(".unref()", "");
      for (const [from, to] of TEXT[a.path.slice(root.length + 1)] ?? []) {
        if (!s.includes(from)) throw new Error(`Texte introuvable dans ${a.path} : ${from}`);
        s = s.replace(from, to);
      }
      return { contents: s, loader: a.path.endsWith("x") ? "tsx" : "ts" };
    });
  },
};
const js = (await build({
  entryPoints: [resolve(root, "demo/main.tsx")], bundle: true, write: false, minify: true, format: "iife", target: "es2022",
  jsx: "automatic", charset: "utf8", define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin],
})).outputFiles[0].text.replaceAll("</script", "<\\/script");
const css = (await postcss([tailwind({ base: root, optimize: true })])
  .process(readFileSync(resolve(root, "app/globals.css"), "utf8"), { from: resolve(root, "app/globals.css") })).css;
const font = readFileSync(resolve(root, "node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2")).toString("base64");

mkdirSync(resolve(root, "demo/dist"), { recursive: true });
writeFileSync(resolve(root, "demo/dist/index.html"), `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><title>Deepcut, démo jouable</title>
<meta name="claude:search" content="Blind test musical jouable. On choisit ses pays, on swipe des artistes à gauche ou à droite pour créer son profil musical, puis on affronte des robots en partie rapide : 8 airs classiques à reconnaître parmi quatre réponses, points à la vitesse et classement final. Interface sombre, façon application mobile. Aussi : quiz musical, jeu de rapidité.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>@font-face{font-family:"Plus Jakarta Sans Variable";font-weight:200 800;font-display:swap;src:url(data:font/woff2;base64,${font}) format("woff2")}
${css}</style></head><body><div id="app"></div>
<script>try{localStorage.getItem("x")}catch{const m=new Map;Object.defineProperty(window,"localStorage",{value:{getItem:k=>m.get(k)??null,setItem:(k,v)=>void m.set(k,String(v)),removeItem:k=>void m.delete(k)}})}</script>
<script>${js}</script></body></html>`);
console.log(`demo/dist/index.html : ${Math.round((js.length + css.length + font.length) / 1024)} Ko`);
