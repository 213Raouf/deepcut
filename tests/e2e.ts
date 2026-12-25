/**
 * Partie complète dans de vrais navigateurs, sur le build de production et le catalogue simulé.
 * Prérequis : `npm run build`, et Playwright accessible (npm i -D playwright).
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { CATALOG_FOR_TESTS, MOCK_LINKS, startMock } from "./mock-upstream";
import { stripTags } from "../server/providers";
import { TestApp } from "./test-app";

const { chromium } = createRequire(import.meta.url)("playwright");
const SHOTS = "tests/.artifacts/shots";
mkdirSync(SHOTS, { recursive: true });
const mock = await startMock();
const app = new TestApp(3111, mock.env);
const URL_ = app.url;
const step = (s: string) => console.log(`✓ ${s}`);

// Empreinte de chaque extrait : permet au test de « reconnaître » le morceau comme un joueur.
const byHash = new Map<string, { title: string; artist: string }>();
for (const [i, t] of CATALOG_FOR_TESTS.entries()) {
  const clip = Buffer.from(await (await fetch(`${mock.base}/audio/${i}`)).arrayBuffer());
  byHash.set(createHash("md5").update(stripTags(clip)).digest("hex"), t);
}

await app.boot();
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const problems: string[] = [];
async function player(options: object) {
  const context = await browser.newContext({ locale: "fr-FR", ...options });
  const page = await context.newPage();
  page.on("pageerror", (e: Error) => problems.push(`pageerror ${e.message}`));
  page.on("console", (m: { type(): string; text(): string }) => {
    if (m.type() === "error" && !/WebSocket|ERR_CONNECTION|Failed to load resource/.test(m.text())) problems.push(m.text());
  });
  const heard: string[] = [];
  page.on("response", async (r: { url(): string; body(): Promise<Buffer> }) => {
    if (!r.url().includes("/api/audio/")) return;
    const body = await r.body().catch(() => null);
    if (body) heard.push(createHash("md5").update(body).digest("hex"));
  });
  return { page, heard, shot: (n: string) => page.screenshot({ path: `${SHOTS}/${n}.png` }) };
}

try {
  const host = await player({ viewport: { width: 1360, height: 860 } });
  const guest = await player({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  await host.page.goto(URL_);
  await host.page.waitForTimeout(2800);
  await host.shot("01-accueil");
  await host.page.fill("#name", "Noé");
  await host.page.click("text=Créer un salon");
  await host.page.waitForURL(/\/r\/[A-Z2-9]{6}$/);
  const code = host.page.url().slice(-6);
  await host.page.waitForSelector("text=Code du salon");
  step(`salon ${code} créé`);

  await guest.page.goto(URL_);
  await guest.page.waitForTimeout(500);
  await guest.shot("02-accueil-mobile");
  await guest.page.goto(`${URL_}/r/${code}`);
  await guest.page.fill("[aria-label='Ton pseudo']", "Inès");
  await guest.page.click("text=Entrer");
  await host.page.waitForSelector("text=Inès");
  step("invitée entrée par lien, sans compte");

  const add = async (p: typeof host, link: string) => {
    await p.page.fill("[aria-label='Lien de playlist']", link);
    await p.page.click("button:has-text('Ajouter')");
  };
  await add(host, "https://example.com/rien");
  await host.page.waitForSelector("text=Lien non reconnu");
  await add(host, MOCK_LINKS.spotify);
  await host.page.waitForSelector("text=Underground 15-18");
  await add(guest, MOCK_LINKS.deezer);
  await host.page.waitForSelector("text=Nuits blanches");
  await add(guest, MOCK_LINKS.youtube);
  await host.page.waitForSelector("text=Clips du bahut");
  // 12 + 10 + 5 titres, moins 4 doublons entre plateformes.
  await host.page.waitForSelector("text=/22 morceaux.*dont 3 en commun/");
  step("trois plateformes fusionnées et dédoublonnées");
  await host.page.click("button:has-text('Qui écoute ça ?')");
  await host.page.click("button:text-is('5')");
  await host.page.waitForTimeout(1500);
  await host.shot("03-lobby");
  await guest.page.screenshot({ path: `${SHOTS}/04-lobby-mobile.png`, fullPage: true });
  assert.equal(await guest.page.locator("button:has-text('Lancer')").count(), 0, "seul l'hôte lance");
  // Le salon masque ce qui dépasse : on mesure les éléments eux-mêmes, sur un petit téléphone.
  await guest.page.setViewportSize({ width: 360, height: 740 });
  const cut = await guest.page.evaluate(() => [...document.querySelectorAll("section, button, input")]
    .filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.outerHTML.slice(0, 120)));
  assert.deepEqual(cut, [], "rien n'est coupé à droite");
  await guest.page.setViewportSize({ width: 390, height: 844 });

  await host.page.click("text=Options avancées");
  await host.page.click("text=Sons rares via YouTube");
  await host.page.click("button:has-text('Lancer la partie')");

  for (let round = 1; round <= 5; round++) {
    await host.page.waitForSelector(`text=/Son ${round}/`, { timeout: 20_000 });
    await host.page.waitForFunction(() => /^\d+$/.test(document.querySelector("[role=timer] span")?.textContent ?? "") &&
      document.querySelector("[role=timer]")?.textContent?.includes("secondes"), null, { timeout: 15_000 });
    const html = (await host.page.content()) + (await guest.page.content());
    const known = byHash.get(host.heard.at(-1)!);
    assert.equal(host.heard.at(-1), guest.heard.at(-1), "les deux joueurs entendent le même extrait");
    assert.ok(!html.includes("/cover/"), "aucune pochette avant la révélation");

    if (round === 1) {
      await host.page.waitForTimeout(900);
      const input = host.page.locator("[aria-label='Ta réponse']");
      await input.fill("zzz qqq");
      await input.press("Enter");
      await host.page.waitForSelector("text=ce n'est pas ça");
      await input.pressSequentially(known ? known.artist.slice(0, 4) : "Kask", { delay: 30 });
      await host.page.waitForSelector("[role=option]");
      await host.shot("05-manche");
      await input.fill("");
      await guest.shot("06-manche-mobile");
    }
    if (known) {
      // Faute de frappe volontaire dans l'artiste.
      const typo = known.artist.slice(0, -2) + known.artist.slice(-1);
      await host.page.fill("[aria-label='Ta réponse']", typo);
      await host.page.press("[aria-label='Ta réponse']", "Enter");
      await host.page.waitForSelector("[placeholder=\"Il manque le titre\"]");
      if (round === 1) {
        await guest.page.waitForSelector("text=Sur la piste");
        assert.ok(!(await guest.page.content()).includes(known.title), "la réponse ne fuit pas chez l'autre joueur");
      }
      await host.page.fill("[aria-label='Ta réponse']", known.title);
      await host.page.press("[aria-label='Ta réponse']", "Enter");
      await host.page.waitForSelector("text=Tout trouvé");
      if (round % 2) {
        await guest.page.fill("[aria-label='Ta réponse']", `${known.artist} ${known.title}`);
        await guest.page.press("[aria-label='Ta réponse']", "Enter");
        await guest.page.waitForSelector("text=Tout trouvé");
      }
    }
    await host.page.locator("fieldset button", { hasText: "Inès" }).click();
    await guest.page.locator("fieldset button", { hasText: "Moi" }).click();
    if (!known || round % 2 === 0) await host.page.click("text=Passer ce son");
    await host.page.waitForSelector("text=Apporté par");
    await guest.page.waitForSelector("text=Apporté par");
    if (round === 1) {
      await host.page.waitForTimeout(1300);
      await host.shot("07-revelation");
      await guest.page.screenshot({ path: `${SHOTS}/08-revelation-mobile.png`, fullPage: true });
    }
    step(`manche ${round} : ${known ? `${known.artist}, ${known.title}` : "son rare"}`);

    if (round === 2) {
      await guest.page.reload();
      await guest.page.waitForSelector("text=/Son \\d/");
      step("rechargement en pleine partie : place et score conservés");
    }
    if (round === 3 && mock.env.REDIS_URL) {
      const before = await host.page.locator("[aria-label=Classement]").innerText();
      await app.crash();
      await app.boot();
      await host.page.waitForSelector("text=/Son 4/", { timeout: 25_000 });
      const score = before.match(/\d[\d\u202f\u00a0 ]{2,}/)![0].trim();
      assert.ok((await host.page.locator("[aria-label=Classement]").innerText()).includes(score), "scores repris");
      step("serveur tué puis relancé : la partie reprend avec ses scores");
    } else await host.page.click("text=Manche suivante");
  }

  await host.page.waitForSelector("text=Les sons de la partie");
  await host.page.waitForTimeout(1200);
  await host.page.screenshot({ path: `${SHOTS}/09-resume.png`, fullPage: true });
  await guest.page.screenshot({ path: `${SHOTS}/10-resume-mobile.png`, fullPage: true });
  step("résumé affiché");

  await host.page.click("text=Rejouer avec ce salon");
  await add(guest, MOCK_LINKS.deezerProfile);
  await host.page.waitForSelector("text=Compte de Inès D.");
  const albums = guest.page.locator("button[aria-pressed]", { hasText: "Albums" });
  await albums.click();
  await guest.page.waitForSelector("button[aria-pressed=false]:has-text('Albums')");
  assert.ok(await host.page.locator("button", { hasText: "Artistes suivis" }).isDisabled(), "les sources d'autrui ne se modifient pas");
  await guest.page.screenshot({ path: `${SHOTS}/13-compte-mobile.png`, fullPage: true });
  await host.shot("14-compte");
  step("compte complet importé, section coupée");
  await host.page.click("text=Options avancées");
  await host.page.click("button:text-is('QCM')");
  await host.page.click("button:has-text('Lancer la partie')");
  await host.page.waitForFunction(() => document.querySelector("[role=timer]")?.textContent?.includes("secondes"), null, { timeout: 20_000 });
  await host.page.locator("div.grid > button[aria-pressed]").first().click();
  await host.page.waitForTimeout(300);
  await host.shot("11-qcm");
  step("revanche en QCM");

  for (const p of [host, guest]) {
    const wide = await p.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `débordement horizontal de ${wide}px`);
  }
  assert.deepEqual(problems, [], "aucune erreur dans la console");
  step("aucune erreur navigateur");
} catch (e) {
  console.error("problèmes navigateur :", problems);
  for (const [i, c] of browser.contexts().entries()) await c.pages()[0]?.screenshot({ path: `${SHOTS}/echec-${i}.png` });
  throw e;
} finally {
  await browser.close();
  app.stop();
  mock.server.close();
}
process.exit(0);
