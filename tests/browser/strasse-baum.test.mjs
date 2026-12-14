// Browser-Abläufe der Verknüpfung Straße ↔ Baum auf der Straße (0.5.0) gegen die lokale webtrees-Kopie (Testkonto wie in
// familie.test.mjs):
//   node --test tests/browser/strasse-baum.test.mjs                 (Chromium)
//   BROWSER=webkit node --test tests/browser/strasse-baum.test.mjs  (WebKit)
// Testdaten (Kennungen) kommen zur Laufzeit aus tests/smoke/baum.sh (nicht eingecheckt); fehlt die Datei, werden alle
// Tests mit Grund übersprungen. Keine echten Namen in dieser Datei.
//
// Geprüft: der Kopf-Link „Im Baum zeigen“ (Mitte = Hauptperson der Straße), ?start= (sichtbar: „Nach Hause“ sofort und zurück zu dir, Adresse ohne start; unbekannt: Meldung, eigene Familie),
// der Verweis „Im Baum zeigen“ an sichtbaren Fenstern (Geschwister des Kartenknopfs, echter Link, links und rechts, nicht
// an „nicht sichtbar“, nur an Personen, die im Baum vorkommen) und der Knopf „Im Baum zeigen“ im Lebensweg der Straße
// (ebenfalls nur dort). Ziel ist `…/baum?person=<XREF>`: der Baum klappt den Pfad auf, hebt die Person hervor und zeigt sie.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright';

const BASE_URL = process.env.BASE_URL ?? 'https://privat__webtrees.test';
const KONTO = process.env.KONTO ?? 'test-patrick';
const PASSWORT = process.env.PASSWORT ?? 'schaufenster-test';
const BROWSER = process.env.BROWSER === 'webkit' ? webkit : chromium;
const url = (route) => `${BASE_URL}/index.php?route=${encodeURIComponent(route)}`;
const MELDUNG = 'Diese Person ist für dich nicht sichtbar. Du siehst deine eigene Familie.';

function liesBaum() {
    let text;
    try {
        text = readFileSync(new URL('../smoke/baum.sh', import.meta.url), 'utf8');
    } catch {
        return null;
    }
    const werte = {};
    for (const zeile of text.split('\n')) {
        const treffer = zeile.match(/^([A-Z_0-9]+)=(?:"([^"]*)"|'([^']*)'|([^\s#]*))/);
        if (treffer) {
            werte[treffer[1]] = treffer[2] ?? treffer[3] ?? treffer[4];
        }
    }

    return werte;
}

const baum = liesBaum();
const FEHLT = ['ICH', 'PARTNERIN', 'NICHT_ERREICHBAR'].filter((k) => !baum?.[k]);
const SKIP = !baum ? 'tests/smoke/baum.sh fehlt' : (FEHLT.length ? `baum.sh ohne ${FEHLT.join(', ')}` : false);
const { ICH, PARTNERIN, NICHT_ERREICHBAR } = baum ?? {};

let browser;
before(async () => { browser = await BROWSER.launch(); });
after(async () => { await browser?.close(); });

/** Meldet sich an und öffnet die Straße, mit `start` (optional) als ?start=. */
async function seite({ breite = 1440, hoehe = 900, start = null, konto = KONTO, mitFamilie = true } = {}) {
    const context = await browser.newContext({
        viewport: { width: breite, height: hoehe },
        ignoreHTTPSErrors: true,
        reducedMotion: 'reduce',
    });
    // Die Ansicht nie ins (geteilte) Testkonto schreiben.
    await context.route('**/*api%2Fansicht*', (route) => route.fulfill({ status: 204, body: '' }));
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const fehler = [];
    // „ResizeObserver loop completed …“ meldet WebKit bei zeitlich knappen Größenänderungen (descendants.js, map.js); das ist
    // nach Spezifikation harmlos und kein Fehler der Seite.
    page.on('pageerror', (e) => { if (!/^ResizeObserver loop/.test(e.message)) fehler.push(e.message); });
    for (let i = 0; i < 3; i++) await page.goto(url('/schaufenster'));
    await page.fill('#username', konto);
    await page.fill('#password', PASSWORT);
    await Promise.all([page.waitForURL(/schaufenster/), page.click('button[type=submit]')]);
    if (start) {
        await page.goto(`${url('/tree/tree1/schaufenster')}&start=${encodeURIComponent(start)}`);
    }
    await page.waitForSelector('.station-start .fenster-start');
    if (mitFamilie) {
        // (Die Ersatz-Startperson eines Kontos ohne Personenverknüpfung kann ohne Nachkommen sein: dann gibt es keine Familienseite.)
        await page.waitForSelector('section.familie[data-index="0"]', { state: 'attached' });
    }
    await page.waitForSelector('.station[data-index="0"]:not(.station-laden)');

    return { page, context, fehler };
}

/** Auf der Baum-Seite: `xref` ist als Ziel hervorgehoben und liegt ganz in der Baumfläche. */
async function zielImBaum(page, xref) {
    const ziel = await page.waitForSelector(`#baum .baum-ebene > .baum-kaesten > .kasten.ziel[data-xref="${xref}"]`);
    assert.equal(await page.$$eval('#baum .kasten.ziel', (k) => k.length), 1, 'genau ein Ziel');
    const imBild = await ziel.evaluate((e) => {
        const k = e.getBoundingClientRect();
        const f = document.querySelector('#baum .baum-flaeche').getBoundingClientRect();
        return k.left >= f.left && k.right <= f.right && k.top >= f.top && k.bottom <= f.bottom;
    });
    assert.equal(imBild, true, 'Ziel im Bild');
    assert.equal(await page.textContent('#baum .baum-meldung'), '', 'kein Hinweis');
}

async function lauf(optionen, ablauf) {
    const { page, context, fehler } = await seite(optionen);
    try {
        await ablauf(page, context);
        assert.deepEqual(fehler, [], 'Konsole ohne Seitenfehler');
    } finally {
        await context.close();
    }
}

const startXref = (page) => page.$eval('.station-start', (s) => s.dataset.startXref);

test('Nach Hause nach ?start=: Straße beginnt bei der Person, „Nach Hause“ sofort sichtbar und führt zu dir, Adresse ohne start', { skip: SKIP }, () => lauf({ start: PARTNERIN }, async (page) => {
    assert.equal(await startXref(page), PARTNERIN, 'Startfenster der angefragten Person');
    assert.equal(await page.isVisible('button.heimweg'), true, '„Nach Hause“ von Anfang an sichtbar');
    assert.equal(await page.locator('.strasse-meldung').count(), 0, 'sichtbare Person: keine Meldung');
    assert.equal(new URL(page.url()).searchParams.has('start'), false, 'start aus der Adresse genommen');
    assert.ok(new URL(page.url()).searchParams.get('route'), 'route= bleibt (rewrite_urls=0)');

    await page.click('button.heimweg');
    await page.waitForFunction((x) => document.querySelector('.station-start')?.dataset.startXref === x, ICH);
    assert.equal(await page.isHidden('button.heimweg'), true, 'bei dir angekommen: „Nach Hause“ verschwindet');

    // Neuladen zeigt (ohne start in der Adresse) die eigene Familie.
    await page.reload();
    await page.waitForSelector('.station-start .fenster-start');
    assert.equal(await startXref(page), ICH, 'nichts wird gemerkt');
}));

test('Kopf der Straße: „Im Baum zeigen“ öffnet den Baum mit der Hauptperson der Straße als Mitte', { skip: SKIP }, () => lauf({ start: PARTNERIN }, async (page) => {
    const link = page.locator('.kopf .strasse-baum');
    assert.match(await link.getAttribute('href'), new RegExp(`mitte=${PARTNERIN}`), 'nach ?start=: Mitte im Link');
    await page.click('.heimweg');
    await page.waitForFunction(() => !/mitte=/.test(document.querySelector('.kopf .strasse-baum').href));
    await Promise.all([page.waitForURL(/schaufenster(%2F|\/)baum/), link.click()]);
    await page.waitForSelector('#baum .kasten.mitte');
    assert.equal(await page.$eval('#baum .kasten.mitte', (k) => k.dataset.xref), ICH, 'nach „Nach Hause“: du in der Mitte');

    await page.goto(url('/tree/tree1/schaufenster') + `&start=${PARTNERIN}`);
    await Promise.all([page.waitForURL(/mitte=/), page.click('.kopf .strasse-baum')]);
    await page.waitForSelector('#baum .kasten.mitte');
    assert.equal(await page.$eval('#baum .kasten.mitte', (k) => k.dataset.xref), PARTNERIN, 'Baum mit der Hauptperson als Mitte');
}));

test('?start= unbekannt: eigene Familie mit Meldung, kein „Nach Hause“', { skip: SKIP }, () => lauf({ start: 'I999999999' }, async (page) => {
    assert.equal(await startXref(page), ICH);
    assert.equal(await page.textContent('.strasse-meldung'), MELDUNG);
    assert.equal(await page.getAttribute('.strasse-meldung', 'role'), 'status');
    assert.equal(await page.isHidden('button.heimweg'), true);
    assert.equal(new URL(page.url()).searchParams.has('start'), false, 'start auch hier aus der Adresse genommen');
}));

test('Im Baum zeigen: Link neben dem Kartenknopf, an sichtbaren Fenstern links und rechts', { skip: SKIP }, () => lauf({}, async (page, context) => {
    const felder = page.locator('.station-start .karte-feld');
    assert.ok(await felder.count() >= 1, 'Startfenster trägt den Verweis');
    const knopf = felder.first().locator('> button.karte');
    const xref = await knopf.getAttribute('data-xref');
    const link = felder.first().locator('> a.im-baum');
    assert.equal(await link.textContent(), 'Im Baum zeigen');
    // Geschwister des Kartenknopfs, nicht darin; echter Link mit Adresse der Baum-Seite und person=.
    assert.equal(await page.locator('button a').count(), 0, 'kein Link im Knopf');
    assert.equal(await page.locator('a button').count(), 0, 'kein Knopf im Link');
    const ziel = new URL(await link.getAttribute('href'), page.url());
    assert.match(decodeURIComponent(ziel.href), /\/schaufenster\/baum/);
    assert.equal(ziel.searchParams.get('person'), xref);
    assert.equal(ziel.searchParams.has('mitte'), false, 'kein mitte= mehr');

    // Rechte Seite (Elternfenster) und linke Seite (Familie) haben ihn auch.
    assert.ok(await page.locator('.station[data-index="0"] .karte-feld > a.im-baum').count() >= 1, 'Elternfenster');
    assert.ok(await page.locator('section.familie .karte-feld > a.im-baum').count() >= 1, 'Familie links');
    // Kleine Geschwisterkarten: kein Verweis. (Verborgene Karten: eigener Test mit test-pfad, hier gäbe es keine.)
    assert.equal(await page.locator('.karte-klein').locator('xpath=ancestor::*[contains(@class,"karte-feld")]').count(), 0, 'Geschwisterkarten ohne Verweis');

    // Mittelklick öffnet den Baum in einem neuen Tab; die Straße bleibt. (Playwright-WebKit kennt den Mittelklick nicht.)
    if (BROWSER === chromium) {
        const neu = context.waitForEvent('page');
        await link.click({ button: 'middle' });
        const tab = await neu;
        await tab.waitForLoadState('domcontentloaded');
        assert.equal(new URL(tab.url()).searchParams.get('person'), xref, 'neuer Tab mit person=');
        await tab.close();
    }

    // Normaler Klick: dein Baum, diese Person hervorgehoben und im Bild.
    await Promise.all([page.waitForURL(/schaufenster%2Fbaum|schaufenster\/baum/), link.click()]);
    assert.equal(new URL(page.url()).searchParams.get('person'), xref, 'Adresse mit person=');
    await zielImBaum(page, xref);
}));

test('Lebensweg der Straße: „Im Baum zeigen“ schließt ihn und öffnet den Baum bei dieser Person', { skip: SKIP }, () => lauf({}, async (page) => {
    const karte = page.locator('.station[data-index="0"] .karte-feld > button.karte').first();
    const xref = await karte.getAttribute('data-xref');
    await karte.click();
    await page.waitForSelector('.leben .leben-raster');
    const knopf = page.locator('.leben .im-baum-zeigen');
    assert.equal(await knopf.isVisible(), true, 'Knopf im Lebensweg der Straße');
    assert.equal(await knopf.textContent(), 'Im Baum zeigen');

    await Promise.all([page.waitForURL(/schaufenster%2Fbaum|schaufenster\/baum/), knopf.click()]);
    assert.equal(new URL(page.url()).searchParams.get('person'), xref, 'Adresse mit person=');
    await zielImBaum(page, xref);
    assert.equal(await page.$eval('#baum .kasten.mitte', (k) => k.dataset.xref), ICH, 'Mitte bleibt du');
}));

test('Nicht im Baum (Geschwister eines Vorfahren): kein Verweis am Startfenster, kein Knopf im Lebensweg, Nachbarn im Baum behalten ihn', { skip: SKIP }, () => lauf({ start: NICHT_ERREICHBAR, mitFamilie: false }, async (page) => {
    assert.equal(await startXref(page), NICHT_ERREICHBAR, 'Straße beginnt bei der nicht erreichbaren Person');
    // Das Startfenster trägt die Person selbst: ohne imBaum kein Verweis, auch wenn die Baum-Adresse bekannt ist.
    assert.equal(await page.locator('.station-start .karte-feld > a.im-baum').count(), 0, 'kein Verweis am Startfenster');
    assert.ok(await page.locator('.station-start button.karte').count() >= 1, 'die Karte selbst ist da (nicht verborgen)');
    // Ihre Eltern sind Vorfahren von dir und im Baum: sie tragen den Verweis weiterhin.
    assert.ok(await page.locator('.station[data-index="0"] .karte-feld > a.im-baum').count() >= 1, 'Eltern im Baum haben den Verweis');

    // Lebensweg der nicht erreichbaren Person: geladen (Raster da), aber ohne den Knopf. (Der Lebensweg der erreichbaren Person
    // in „Lebensweg der Straße“ zeigt ihn: das Fehlen hier liegt also an imBaum, nicht an einem kaputten Knopf.)
    await page.locator('.station-start button.karte').first().click();
    await page.waitForSelector('.leben .leben-raster');
    assert.equal(await page.locator('.leben .im-baum-zeigen').isVisible(), false, 'kein Knopf „Im Baum zeigen“');
    assert.equal(await page.locator('.leben .im-baum-zeigen').count(), 1, 'Knopf ist angelegt (Baum-Adresse bekannt), aber verborgen');
}));

test('Verborgene Karten (test-pfad): „nicht sichtbar“ ohne Verweis „Im Baum zeigen“, sichtbare daneben mit', { skip: SKIP }, () => lauf({ konto: 'test-pfad' }, async (page) => {
    // Die zweite Ehe des Vaters (Stiefmutter) ist für test-pfad verborgen: im Elternfenster zur nächsten Ehe blättern.
    await page.click('.station[data-index="0"] button[aria-label="Nächste Ehe"]');
    // Nicht vacuous: es gibt mindestens eine verborgene Karte, und ihre Nachbarin ist sichtbar und trägt den Verweis.
    const leer = page.locator('.station[data-index="0"] .karte-leer');
    await leer.first().waitFor();
    assert.ok(await leer.count() >= 1, 'mindestens eine verborgene Karte');
    assert.match(await leer.first().textContent(), /nicht sichtbar/);
    assert.equal(await page.locator('.karte-leer a.im-baum').count(), 0, 'kein Link in einer verborgenen Karte');
    assert.equal(await page.locator('.karte-leer ~ a.im-baum, .karte-leer + a.im-baum').count(), 0, 'kein Link als Geschwister einer verborgenen Karte');
    assert.equal(await page.locator('.karte-feld > .karte-leer').count(), 0, 'verborgene Karte steht nie in einem Feld mit Verweis');
    assert.equal(await page.locator('.fenster-verborgen a.im-baum').count(), 0, 'kein Link an einem verborgenen Fenster');
    assert.equal(await page.locator('.karte-leer button').count(), 0, 'verborgene Karte ist kein Knopf');
    assert.ok(await page.locator('.station[data-index="0"] .karte-feld > a.im-baum').count() >= 1, 'die sichtbare Person im selben Fenster hat ihn');
}));

test('Konto ohne Personenverknüpfung, ?start= mit sichtbarer Person: Straße beginnt dort, ohne Verwandtschaftszeile, ohne Absturz', { skip: SKIP }, () => lauf({ konto: 'test-ohne-person', start: PARTNERIN }, async (page) => {
    assert.equal(await startXref(page), PARTNERIN);
    assert.equal(await page.locator('.strasse-meldung').count(), 0, 'sichtbar: keine Meldung');
    assert.equal(await page.locator('.beziehung').count(), 0, 'keine Verwandtschaftszeile');
    assert.equal(await page.locator('.direkt-zeichen').count(), 0, 'keine direkte Linie');
    assert.equal(await page.isVisible('button.heimweg'), true, '„Nach Hause“ führt zur Ersatz-Startperson');
    assert.ok(await page.locator('.station-start .karte-feld > a.im-baum').count() >= 1, '„Im Baum zeigen“ geht auch ohne Betrachter');
    await page.click('button.heimweg');
    await page.waitForFunction((x) => document.querySelector('.station-start')?.dataset.startXref !== x, PARTNERIN);
    assert.equal(await page.locator('.beziehung').count(), 0, 'auch zu Hause keine Verwandtschaftszeile');
}));

test('Konto ohne Personenverknüpfung, ?start= unbekannt: Ersatz-Startperson mit Meldung, ohne Verwandtschaftszeile', { skip: SKIP }, () => lauf({ konto: 'test-ohne-person', start: 'I999999999', mitFamilie: false }, async (page) => {
    assert.equal(await page.textContent('.strasse-meldung'), MELDUNG);
    assert.equal(await page.locator('.beziehung').count(), 0, 'keine Verwandtschaftszeile');
    assert.equal(await page.isHidden('button.heimweg'), true, 'schon bei der Ersatz-Startperson');
    assert.equal(new URL(page.url()).searchParams.has('start'), false);
}));
