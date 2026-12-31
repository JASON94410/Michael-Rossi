// Contrôles lancés à chaque proposition de changement.
// Aucun message n'est envoyé : l'envoi du formulaire est simulé.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { chromium } from "playwright";

const RACINE = resolve(import.meta.dirname, "../..");
const SITE = "https://www.michaelrossi.fr";
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".xml": "application/xml",
  ".txt": "text/plain",
};

// Toutes les pages du site, y compris celles des futurs sous-dossiers.
const pages = readdirSync(RACINE, { recursive: true })
  .map((f) => f.split(sep).join("/"))
  .filter((f) => f.endsWith(".html") && !f.split("/").some((d) => d.startsWith(".") || d === "node_modules"));

let serveur, base, navigateur;

before(async () => {
  serveur = createServer((req, res) => {
    let chemin = join(RACINE, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (existsSync(chemin) && statSync(chemin).isDirectory()) chemin = join(chemin, "index.html");
    if (!chemin.startsWith(RACINE) || !existsSync(chemin)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "content-type": TYPES[extname(chemin)] ?? "application/octet-stream" });
    res.end(readFileSync(chemin));
  });
  await new Promise((ok) => serveur.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${serveur.address().port}/`;
  navigateur = await chromium.launch();
});

after(async () => {
  await navigateur?.close();
  serveur?.close();
});

async function ouvrir(chemin, taille = { width: 1280, height: 800 }) {
  const page = await navigateur.newPage({ viewport: taille });
  const erreurs = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("response", (r) => {
    if (r.url().startsWith(base) && r.status() >= 400 && !r.url().endsWith("/favicon.ico")) {
      erreurs.push(`Fichier introuvable : ${r.url().replace(base, "/")}`);
    }
  });
  // Rien ne sort vers Internet pendant les tests.
  await page.route((u) => !u.href.startsWith(base), (r) => r.abort());
  await page.goto(base + chemin, { waitUntil: "load" });
  return { page, erreurs };
}

for (const chemin of pages) {
  test(`${chemin} : page correcte`, async () => {
    const { page, erreurs } = await ouvrir(chemin);
    const infos = await page.evaluate(() => {
      const ids = [...document.querySelectorAll("[id]")].map((e) => e.id);
      return {
        langue: document.documentElement.lang,
        titre: document.title.trim(),
        description: document.querySelector('meta[name="description"]')?.content.trim() ?? "",
        h1: document.querySelectorAll("h1").length,
        doublons: ids.filter((id, i) => ids.indexOf(id) !== i),
        sansAlt: [...document.images].filter((i) => !i.hasAttribute("alt")).map((i) => i.src),
        jsonLd: [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent),
        liens: [...document.querySelectorAll("a[href]")].map((a) => a.href),
      };
    });

    assert.deepEqual(erreurs, [], "La page provoque des erreurs");
    assert.equal(infos.langue, "fr", "La langue de la page doit être fr");
    assert.ok(infos.titre, "Il manque le titre de la page");
    assert.ok(infos.description, "Il manque la description de la page");
    assert.equal(infos.h1, 1, "Il faut un seul grand titre (h1)");
    assert.deepEqual(infos.doublons, [], "Des identifiants (id) sont en double");
    assert.deepEqual(infos.sansAlt, [], "Des images n'ont pas de texte alternatif");
    for (const bloc of infos.jsonLd) assert.doesNotThrow(() => JSON.parse(bloc), "Données pour Google illisibles");

    for (const lien of new Set(infos.liens.filter((l) => l.startsWith(base)))) {
      const url = new URL(lien);
      let cible = join(RACINE, decodeURIComponent(url.pathname));
      if (existsSync(cible) && statSync(cible).isDirectory()) cible = join(cible, "index.html");
      assert.ok(existsSync(cible), `Lien cassé : ${url.pathname}`);
      if (url.hash.length > 1 && cible.endsWith(".html")) {
        const id = decodeURIComponent(url.hash.slice(1));
        assert.ok(readFileSync(cible, "utf8").includes(`id="${id}"`), `Lien vers une partie absente : ${url.pathname}${url.hash}`);
      }
    }
    await page.close();
  });

  test(`${chemin} : pas de débordement sur téléphone`, async () => {
    const { page } = await ouvrir(chemin, { width: 375, height: 812 });
    const trop = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(trop <= 1, `La page dépasse de ${trop} pixels en largeur`);
    await page.close();
  });
}

test("Le menu du téléphone s'ouvre et se ferme", async () => {
  const { page } = await ouvrir("index.html", { width: 375, height: 812 });
  const ouvert = () => page.locator("#navLinks").evaluate((e) => e.classList.contains("open"));
  await page.click("#hamburger");
  assert.equal(await ouvert(), true, "Le menu ne s'ouvre pas");
  await page.locator("#navLinks a").first().click();
  assert.equal(await ouvert(), false, "Le menu ne se ferme pas");
  await page.close();
});

test("Le formulaire part vers Formspree et affiche la confirmation (envoi simulé)", async () => {
  const { page } = await ouvrir("index.html");
  let envoi = null;
  await page.route("https://formspree.io/**", (r) => {
    envoi = r.request();
    return r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: '{"ok":true}' });
  });
  await page.fill('#contactForm [name="prenom"]', "Test");
  await page.fill('#contactForm [name="nom"]', "Automatique");
  await page.fill('#contactForm [name="email"]', "test@example.com");
  await page.selectOption('#contactForm [name="objet"]', { index: 1 });
  await page.click("#contactForm .btn-submit");
  await page.locator("#success-message.show").waitFor({ state: "visible", timeout: 5000 });
  assert.equal(envoi?.url(), "https://formspree.io/f/mgobqojn", "Le formulaire n'est plus relié au bon compte");
  await page.close();
});

test("Google peut lire le site", () => {
  const accueil = readFileSync(join(RACINE, "index.html"), "utf8");
  assert.ok(accueil.includes(`<link rel="canonical" href="${SITE}/">`), "L'adresse officielle a disparu de l'accueil");
  assert.doesNotMatch(accueil, /<meta[^>]+noindex/i, "L'accueil est caché de Google");
  assert.doesNotMatch(readFileSync(join(RACINE, "robots.txt"), "utf8"), /^Disallow:\s*\/\s*$/im, "robots.txt bloque tout le site");

  const plan = readFileSync(join(RACINE, "sitemap.xml"), "utf8");
  const adresses = [...plan.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  assert.ok(adresses.includes(`${SITE}/`), "L'accueil manque dans sitemap.xml");
  for (const adresse of adresses) {
    assert.ok(adresse.startsWith(`${SITE}/`), `Mauvaise adresse dans sitemap.xml : ${adresse}`);
    let cible = join(RACINE, decodeURIComponent(new URL(adresse).pathname));
    if (existsSync(cible) && statSync(cible).isDirectory()) cible = join(cible, "index.html");
    assert.ok(existsSync(cible), `Page absente citée dans sitemap.xml : ${adresse}`);
  }
});

test("Les pages légales restent accessibles", () => {
  const accueil = readFileSync(join(RACINE, "index.html"), "utf8");
  for (const page of ["mentions-legales.html", "confidentialite.html"]) {
    assert.ok(existsSync(join(RACINE, page)), `${page} a disparu`);
    assert.ok(accueil.includes(page), `L'accueil n'a plus de lien vers ${page}`);
  }
});
