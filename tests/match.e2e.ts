/** Profil musical, swipe et parties rapides, dans de vrais navigateurs. Prérequis : `npm run build`. */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { startMock } from "./mock-upstream";
import { TestApp } from "./test-app";

const { chromium } = createRequire(import.meta.url)("playwright");
const SHOTS = "tests/.artifacts/shots";
mkdirSync(SHOTS, { recursive: true });
const mock = await startMock();
const app = new TestApp(3113, mock.env);
const step = (s: string) => console.log(`✓ ${s}`);
await app.boot();
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const problems: string[] = [];
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

async function player(name: string, options: object) {
  const context = await browser.newContext({ locale: "fr-FR", ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (e: Error) => problems.push(`${name} : ${e.message}`));
  page.on("console", (m: { type(): string; text(): string }) => {
    if (m.type() === "error" && !/WebSocket|ERR_CONNECTION|Failed to load resource/.test(m.text())) problems.push(`${name} : ${m.text()}`);
  });
  const shot = (n: string) => page.screenshot({ path: `${SHOTS}/${n}.png` });
  return { name, page, shot };
}
type Player = Awaited<ReturnType<typeof player>>;
const card = (p: Player) => p.page.locator("article[aria-hidden=false] h2").innerText() as Promise<string>;
const nextCard = (p: Player, before: string) =>
  p.page.waitForFunction((b: string) => {
    const h = document.querySelector("article[aria-hidden=false] h2");
    return h && h.textContent !== b;
  }, before);
async function swipe(p: Player, how: () => Promise<unknown>) {
  const before = await card(p);
  await how();
  await nextCard(p, before);
  await p.page.waitForTimeout(350);
}
async function profile(p: Player, scenes: string[], tree = false) {
  await p.page.goto(`${app.url}/profil`);
  for (const s of scenes) await p.page.click(`button:text-is("${s}")`);
  await p.page.click("text=Continuer");
  await p.page.waitForSelector("text=Choisis tes artistes");
  await p.page.waitForSelector("main ul > li:nth-child(12)");
  if (tree) return;
  await p.page.click("text=Je préfère swiper");
  await p.page.waitForSelector("article[aria-hidden=false] h2");
}
const wide = (p: Player) => p.page.evaluate(() => document.documentElement.scrollWidth - innerWidth) as Promise<number>;

try {
  const ines = await player("Inès", PHONE);
  const noe = await player("Noé", { viewport: { width: 1360, height: 860 } });

  // Les deux profils se construisent en parallèle.
  const noeReady = (async () => {
    await noe.page.goto(`${app.url}/jouer`);
    await noe.page.waitForSelector("text=Crée d'abord ton profil");
    await profile(noe, ["France", "Algérie", "Canada"], true);
    const nodes = noe.page.locator("main ul > li");
    assert.equal(await nodes.count(), 12);
    const root = await nodes.nth(2).locator("span.font-bold").innerText();
    await nodes.nth(2).locator("button").click();
    await noe.page.waitForFunction(() => document.querySelectorAll("main ul > li").length === 16);
    assert.equal(await noe.page.locator("li", { hasText: `Via ${root}` }).count(), 4, "quatre branches sous l'artiste choisi");
    // Un artiste confidentiel, absent de la carte, se cherche et se choisit aussi.
    await noe.page.fill("[aria-label='Chercher un artiste']", "yung marbre");
    await noe.page.click("li button:has-text('Yung Marbre')");
    await noe.page.waitForSelector("li:first-child button[aria-pressed=true]:has-text('Yung Marbre')");
    await noe.page.waitForSelector("text=Via Yung Marbre");
    for (let i = 0; i < 3; i++) {
      const before = await nodes.count();
      await noe.page.locator("li button[aria-pressed=false]").nth(i * 5).click();
      await noe.page.waitForFunction((n: number) => document.querySelectorAll("main ul > li").length > n, before);
    }
    await noe.page.waitForTimeout(700);
    const round = await nodes.first().locator("button > span").first().evaluate((e: HTMLElement) => e.offsetWidth - e.offsetHeight);
    assert.ok(Math.abs(round) <= 1, "les photos sont rondes");
    await noe.shot("24-arbre");
    step("arbre : base variée, branches, recherche d'un artiste confidentiel");
    await noe.page.click("text=Terminer");
  })();
  noeReady.catch(() => {});

  await ines.page.goto(app.url);
  await ines.page.waitForSelector("text=Crée ton profil musical");
  assert.ok((await wide(ines)) <= 0, "l'accueil tient dans un téléphone");
  await ines.page.goto(`${app.url}/profil`);
  await ines.page.waitForSelector("text=Tu viens d'où");
  assert.ok((await wide(ines)) <= 0, "le choix des pays tient dans un téléphone");
  await ines.shot("20-origines-mobile");
  await profile(ines, ["France", "Algérie", "Canada"]);
  await ines.page.waitForFunction(() => {
    const a = document.querySelector("audio");
    return a && !a.paused && a.currentTime > 0;
  });
  step("première carte affichée, extrait en lecture");
  await ines.page.waitForTimeout(700);
  await ines.shot("21-swipe-mobile");

  // Vrai geste : la carte suit le doigt, puis part.
  const box = (await ines.page.locator("article[aria-hidden=false]").boundingBox())!;
  const drag = async (dx: number, release = true) => {
    await ines.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await ines.page.mouse.down();
    await ines.page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2, { steps: 8 });
    if (release) await ines.page.mouse.up();
  };
  const kept = await card(ines);
  await drag(40);
  await ines.page.waitForTimeout(500);
  assert.equal(await card(ines), kept, "un petit geste ne juge pas la carte");
  await drag(170, false);
  await ines.page.waitForTimeout(150);
  await ines.shot("22-geste-mobile");
  await swipe(ines, () => ines.page.mouse.up());
  await ines.page.waitForSelector("text=1/5 artistes aimés");
  const second = await card(ines);
  await swipe(ines, () => drag(-170));
  assert.ok(await ines.page.isVisible("text=1/5 artistes aimés"), "un refus ne compte pas");
  await ines.page.click("[aria-label='Revenir à la carte précédente']");
  await ines.page.waitForFunction((n: string) => document.querySelector("article[aria-hidden=false] h2")?.textContent === n, second);
  step("gestes gauche et droite, retour en arrière");

  let near = false;
  for (let i = 0; i < 9; i++) {
    if (i === 4) await swipe(ines, () => ines.page.click("text=Je ne sais pas"));
    await swipe(ines, () => ines.page.click("[aria-label=\"J'aime\"]"));
    near ||= await ines.page.locator("article[aria-hidden=false] >> text=/^Proche de/").count() > 0;
  }
  assert.ok(near, "des artistes proches de ceux aimés sont proposés");
  await ines.page.click("text=Terminer");
  await ines.page.waitForSelector("text=10 artistes aimés");
  await ines.shot("23-profil-mobile");
  await ines.page.reload();
  await ines.page.waitForSelector("text=10 artistes aimés");
  step("profil enregistré, propositions adaptées");

  await noeReady;

  const search = async (p: Player, mode: string) => {
    await p.page.goto(`${app.url}/jouer`);
    await p.page.fill("#name", p.name);
    if (mode === "Mon style") await p.page.waitForSelector("button:has-text('Pour toi')");
    await p.page.click(`button:has-text('${mode}')`);
    await p.page.waitForSelector("text=/On cherche|en vue/");
  };
  await search(ines, "Mon style");
  await search(noe, "Mon style");
  await ines.page.waitForSelector("text=1 joueur en vue");
  await ines.shot("25-recherche-mobile");
  await Promise.all([ines, noe].map((p) => p.page.waitForSelector("text=Adversaire trouvé", { timeout: 40_000 })));
  assert.match(await ines.page.locator("body").innerText(), /\d+ % comme toi/);
  await ines.page.waitForTimeout(600);
  await ines.shot("26-adversaire-mobile");
  const late = await player("Zoé", {});
  // En parallèle : les deux files d'attente sont indépendantes.
  const world = (async () => {
    const pair = [await player("Léo", PHONE), await player("Ana", {})];
    for (const p of pair) await search(p, "Mondial");
    await Promise.all(pair.map((p) => p.page.waitForSelector("text=/Son 1/", { timeout: 40_000 })));
    step("partie mondiale lancée, même sans profil");
  })();
  world.catch(() => {});
  const url = noe.page.url();
  step("joueurs mis en relation selon leurs goûts");

  for (let round = 1; round <= 8; round++) {
    for (const p of [ines, noe]) {
      await p.page.waitForSelector(`text=/Son ${round}/`, { timeout: 20_000 });
      await p.page.waitForFunction(() => document.querySelector("[role=timer]")?.textContent?.includes("secondes"), null, { timeout: 15_000 });
    }
    await ines.page.locator("div.grid > button[aria-pressed]").nth(round % 4).click();
    await noe.page.locator("div.grid > button[aria-pressed]").nth((round + 1) % 4).click();
    if (round === 1) {
      await late.page.goto(url);
      const input = late.page.locator("[aria-label='Ton pseudo']");
      await late.page.waitForSelector("[aria-label='Ton pseudo'], :text('déjà lancée')");
      if (await input.isVisible()) {
        await input.fill("Zoé");
        await late.page.click("text=Entrer");
      }
      await late.page.waitForSelector("text=déjà lancée");
      await noe.shot("27-partie");
    }
    await noe.page.waitForFunction(() => !document.querySelector("div.grid > button[aria-pressed]"), null, { timeout: 15_000 });
  }
  await ines.page.waitForSelector("text=Nouvelle partie rapide", { timeout: 20_000 });
  await noe.page.waitForSelector("text=Nouvelle partie rapide");
  await ines.page.waitForTimeout(1200);
  await ines.page.screenshot({ path: `${SHOTS}/28-classement-mobile.png`, fullPage: true });
  step("huit sons joués, classement affiché, partie fermée aux retardataires");

  await world;

  for (const p of [ines, noe, late]) assert.ok((await wide(p)) <= 0, `${p.name} : débordement horizontal`);
  assert.deepEqual(problems, []);
  step("aucune erreur navigateur");
} catch (e) {
  console.error("problèmes navigateur :", problems);
  for (const [i, c] of browser.contexts().entries()) await c.pages()[0]?.screenshot({ path: `${SHOTS}/echec-match-${i}.png` });
  throw e;
} finally {
  await browser.close();
  app.stop();
  mock.server.close();
}
process.exit(0);
