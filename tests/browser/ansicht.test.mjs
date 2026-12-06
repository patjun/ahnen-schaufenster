// Browser-Abläufe des Ansicht-Menüs gegen die lokale webtrees-Kopie (Testkonto wie im Stil-Schnappschuss).
//   node --test tests/browser/ansicht.test.mjs
// Setzt das Testkonto am Ende wieder auf Kontrast „aus“ und Schrift 100.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE_URL = process.env.BASE_URL ?? 'https://privat__webtrees.test';
const KONTO = process.env.KONTO ?? 'test-patrick';
const PASSWORT = process.env.PASSWORT ?? 'schaufenster-test';
const url = (route) => `${BASE_URL}/index.php?route=${encodeURIComponent(route)}`;

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser.close(); });

async function seite({ breite = 1440, hoehe = 900 } = {}) {
    const context = await browser.newContext({ viewport: { width: breite, height: hoehe }, ignoreHTTPSErrors: true, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const fehler = [];
    page.on('pageerror', (e) => fehler.push(e.message));
    for (let i = 0; i < 3; i++) await page.goto(url('/schaufenster'));
    await page.fill('#username', KONTO);
    await page.fill('#password', PASSWORT);
    await Promise.all([page.waitForURL(/schaufenster/), page.click('button[type=submit]')]);
    await page.waitForSelector('.kopf .ansicht-knopf');
    // Ausgangslage: Kontrast aus, Schrift 100 (falls ein früherer Lauf abgebrochen ist).
    await page.evaluate(async () => {
        const t = document.getElementById('ansicht-menue');
        const body = new URLSearchParams({ kontrast: 'aus', schrift: '100', _csrf: document.documentElement.dataset.csrf });
        await fetch(t.dataset.api, { method: 'POST', body });
    });
    await page.reload();
    await page.waitForSelector('.kopf .ansicht-knopf');
    await page.waitForSelector('.station[data-index="0"] .karte');
    return { page, context, fehler };
}

const html = (page, name) => page.evaluate((n) => document.documentElement.getAttribute(n), name);

async function zuruecksetzen(page) {
    if (await page.getAttribute('.kopf .ansicht-knopf', 'aria-expanded') !== 'true') {
        await page.click('.kopf .ansicht-knopf');
    }
    await page.check('.kopf .ansicht input[type=radio][value="100"]');
    if (await page.isChecked('.kopf .ansicht input[role=switch]')) {
        await page.uncheck('.kopf .ansicht input[role=switch]');
    }
    await page.waitForLoadState('networkidle');
}

test('Menü: Kontrast und Schrift umschalten, bleibt nach Neuladen (Konto)', async () => {
    const { page, context, fehler } = await seite();
    const knopf = page.locator('.kopf .ansicht-knopf');
    assert.equal(await knopf.getAttribute('aria-expanded'), 'false');
    await knopf.click();
    assert.equal(await knopf.getAttribute('aria-expanded'), 'true');

    await page.check('.kopf .ansicht input[role=switch]');
    await page.check('.kopf .ansicht input[type=radio][value="200"]');
    assert.equal(await html(page, 'data-kontrast'), 'an');
    assert.equal(await html(page, 'data-kontrast-aktiv'), '');
    assert.equal(await html(page, 'data-schmal'), '', '200 % bei 1440 px → schmale Ansicht');
    await page.waitForLoadState('networkidle');

    await page.reload();
    await page.waitForSelector('.kopf .ansicht-knopf');
    assert.equal(await html(page, 'data-kontrast'), 'an');
    assert.equal(await html(page, 'data-schrift'), '200');
    await page.click('.kopf .ansicht-knopf');
    assert.ok(await page.isChecked('.kopf .ansicht input[role=switch]'));
    assert.ok(await page.isChecked('.kopf .ansicht input[type=radio][value="200"]'));

    // Kontrastmodus: Bedienelemente nicht durchscheinend.
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.gabel-linie')).opacity), '1');

    await zuruecksetzen(page);
    assert.equal(await html(page, 'data-kontrast-aktiv'), null);
    assert.deepEqual(fehler, []);
    await context.close();
});

const stil = (page, sel) => page.evaluate((s) => {
    const c = getComputedStyle(document.querySelector(s));
    return { schrift: c.fontSize, farbe: c.color, rand: c.borderTopColor };
}, sel);

test('„Ansicht“ sieht aus wie „Abmelden“ und sitzt direkt daneben', async () => {
    const { page, context } = await seite();
    assert.deepEqual(await stil(page, '.kopf .ansicht-knopf'), await stil(page, '.kopf form.abmelden button'));
    const a = await page.locator('.kopf .ansicht-knopf').boundingBox();
    const b = await page.locator('.kopf form.abmelden button').boundingBox();
    assert.ok(b.x - (a.x + a.width) <= 12, `Abstand ${b.x - (a.x + a.width)} px`);
    await context.close();
});

test('Escape schließt das Menü und gibt den Fokus an „Ansicht“ zurück', async () => {
    const { page, context } = await seite();
    await page.click('.kopf .ansicht-knopf');
    await page.focus('.kopf .ansicht input[type=radio][value="125"]');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.kopf .ansicht-panel').isHidden(), true);
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('ansicht-knopf')), true);
    await context.close();
});

test('Lebensweg: Menü in der Werkzeugleiste, Escape schließt nur das Menü, Karte färbt um', async () => {
    const { page, context, fehler } = await seite();
    const karten = page.locator('.station:not(.station-start) .karte:visible');
    let mitKarte = false;
    for (let i = 0; i < await karten.count() && !mitKarte; i++) {
        await karten.nth(i).click();
        await page.waitForSelector('.leben .leben-karte.leaflet-container, .leben .leben-raster.ohne-karte', { timeout: 15000 });
        mitKarte = await page.locator('.leben .leben-karte.leaflet-container').count() > 0;
        if (!mitKarte) await page.click('.leben-schliessen');
    }
    assert.ok(mitKarte, 'Lebensweg mit Karte gefunden');
    await page.waitForSelector('.leben .leaflet-overlay-pane path', { state: 'attached' });

    const ids = await page.evaluate(() => [...document.querySelectorAll('.ansicht [id]')].map((e) => e.id));
    assert.equal(new Set(ids).size, ids.length, 'keine doppelten ids zwischen den Menükopien');

    await page.click('.leben-leiste .ansicht-knopf');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.leben').count(), 1, 'Lebensweg bleibt offen');
    assert.equal(await page.locator('.leben-leiste .ansicht-panel').isHidden(), true);

    const strich = () => page.evaluate(() => [...document.querySelectorAll('.leben .leaflet-overlay-pane path')].map((p) => p.getAttribute('stroke')));
    const vorher = await strich();
    await page.click('.leben-leiste .ansicht-knopf');
    await page.check('.leben-leiste .ansicht input[role=switch]');
    await page.waitForTimeout(200);
    const nachher = await strich();
    assert.ok(nachher.includes('#ffff00'), 'Linie gelb im Kontrastmodus');
    assert.ok(nachher.includes('#000000'), 'schwarzer Saum im Kontrastmodus');
    assert.notDeepEqual(nachher, vorher);

    // Beide Menükopien zeigen denselben Stand.
    assert.ok(await page.locator('.kopf .ansicht input[role=switch]').isChecked());
    await page.uncheck('.leben-leiste .ansicht input[role=switch]');
    await page.waitForLoadState('networkidle');
    assert.deepEqual(fehler, []);
    await context.close();
});

test('Speichern bei abgelaufener Anmeldung: Ansicht gilt für die Seite, Hinweis mit Link', async () => {
    const { page, context } = await seite();
    // Wie nach Ablauf der Sitzung: der Token der Seite passt nicht mehr zur Sitzung (webtrees leitet dann um).
    await page.evaluate(() => { document.documentElement.dataset.csrf = 'abgelaufen'; });
    await page.click('.kopf .ansicht-knopf');
    await page.check('.kopf .ansicht input[type=radio][value="125"]');
    assert.equal(await html(page, 'data-schrift'), '125');
    const meldung = page.locator('.kopf .ansicht-meldung');
    await meldung.waitFor({ state: 'visible' });
    assert.match(await meldung.textContent(), /abgelaufen/);
    assert.match(await meldung.locator('a').getAttribute('href'), /abgelaufen=1/);
    await context.close();

    const { page: neu, context: c2 } = await seite();
    await zuruecksetzen(neu);
    await c2.close();
});

test('Schmale Ansicht: „Ansicht“ und „Abmelden“ in eigener Zeile, Menü ganz sichtbar', async () => {
    const { page, context } = await seite({ breite: 390, hoehe: 844 });
    await page.click('.kopf .ansicht-knopf');
    const panel = await page.locator('.kopf .ansicht-panel').boundingBox();
    assert.ok(panel.x >= 0 && panel.x + panel.width <= 390, 'Menü waagerecht im Bild');
    assert.ok(panel.y + panel.height <= 844, 'Menü senkrecht im Bild');
    const wegweiser = await page.locator('.wegweiser').boundingBox();
    const knopf = await page.locator('.kopf .ansicht-knopf').boundingBox();
    assert.ok(knopf.y + knopf.height <= wegweiser.y + 1, 'Knopfzeile über dem Wegweiser');
    await context.close();
});
