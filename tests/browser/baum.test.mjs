// Browser-Abläufe der Baum-Ansicht (Sanduhr) gegen die lokale webtrees-Kopie (Testkonto wie in familie.test.mjs).
//   node --test tests/browser/baum.test.mjs                 (Chromium)
//   BROWSER=webkit node --test tests/browser/baum.test.mjs  (WebKit)
// Testdaten (Kennungen) kommen zur Laufzeit aus tests/smoke/baum.sh (nicht eingecheckt); fehlt die Datei, werden alle
// Tests mit Grund übersprungen. Keine echten Namen in dieser Datei.
//
// Grundgerüst: Start mit der eigenen Person in der Mitte, Klick auf einen Vorfahren wechselt Mitte und Adresse,
// Zurück zeigt die vorige Mitte.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright';

const BASE_URL = process.env.BASE_URL ?? 'https://privat__webtrees.test';
const KONTO = process.env.KONTO ?? 'test-patrick';
const PASSWORT = process.env.PASSWORT ?? 'schaufenster-test';
const BROWSER = process.env.BROWSER === 'webkit' ? webkit : chromium;
const url = (route) => `${BASE_URL}/index.php?route=${encodeURIComponent(route)}`;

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
const SKIP = !baum ? 'tests/smoke/baum.sh fehlt' : (!baum.ICH ? 'baum.sh ohne ICH' : false);
const { ICH } = baum ?? {};

let browser;
before(async () => { browser = await BROWSER.launch(); });
after(async () => { await browser?.close(); });

/** Meldet sich an und öffnet die Baum-Ansicht (`mitte` optional). */
async function seite({ breite = 1440, hoehe = 900, bewegung = false, mitte = null } = {}) {
    const context = await browser.newContext({
        viewport: { width: breite, height: hoehe },
        ignoreHTTPSErrors: true,
        reducedMotion: bewegung ? 'no-preference' : 'reduce',
    });
    // Die Ansicht nie ins (geteilte) Testkonto schreiben.
    await context.route('**/*api%2Fansicht*', (route) => route.fulfill({ status: 204, body: '' }));
    const page = await context.newPage();
    const fehler = [];
    page.on('pageerror', (e) => fehler.push(e.message));
    for (let i = 0; i < 3; i++) await page.goto(url('/schaufenster'));
    await page.fill('#username', KONTO);
    await page.fill('#password', PASSWORT);
    await Promise.all([page.waitForURL(/schaufenster/), page.click('button[type=submit]')]);
    await page.goto(url('/tree/tree1/schaufenster/baum') + (mitte ? `&mitte=${encodeURIComponent(mitte)}` : ''));
    await page.waitForSelector('#baum .kasten.mitte');

    return { page, context, fehler };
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

const mitteXref = (page) => page.$eval('#baum .kasten.mitte', (k) => k.dataset.xref);
const adressMitte = (page) => new URL(page.url()).searchParams.get('mitte');

test('Start: eigene Person in der Mitte, zentriert, Adresse mit mitte=', { skip: SKIP }, () => lauf({}, async (page) => {
    assert.equal(await mitteXref(page), ICH);
    assert.equal(adressMitte(page), ICH);
    assert.ok(await page.$('#baum .kasten[data-key="m.V"], #baum .kasten[data-key="m.M"]'), 'Eltern sichtbar');
    assert.ok(await page.$$eval('#baum .baum-linien path', (p) => p.length) > 0, 'Linien gezeichnet');
    // Die Mitte steht in der Mitte der Fläche (±2 px).
    const versatz = await page.evaluate(() => {
        const k = document.querySelector('#baum .kasten.mitte').getBoundingClientRect();
        const f = document.querySelector('#baum .baum-flaeche').getBoundingClientRect();
        return [k.left + k.width / 2 - (f.left + f.width / 2), k.top + k.height / 2 - (f.top + f.height / 2)];
    });
    assert.ok(Math.abs(versatz[0]) <= 2 && Math.abs(versatz[1]) <= 2, `Mitte zentriert (${versatz})`);
    assert.equal(await page.isHidden('#baum .heimweg'), true, '„Nach Hause“ ohne Wechsel verborgen');
}));

test('Klick auf einen Vorfahren macht ihn zur Mitte, Zurück zeigt die vorige Mitte', { skip: SKIP }, () => lauf({ bewegung: true }, async (page) => {
    const vater = await page.$eval('#baum button.kasten[data-key="m.V"], #baum button.kasten[data-key="m.M"]', (k) => k.dataset.xref);
    await page.click(`#baum button.kasten[data-xref="${vater}"]`);
    await page.waitForFunction((x) => document.querySelector('#baum .kasten.mitte')?.dataset.xref === x, vater);
    assert.equal(adressMitte(page), vater);
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.key), 'm', 'Fokus auf der neuen Mitte');
    assert.equal(await page.isVisible('#baum .heimweg'), true, '„Nach Hause“ nach dem Wechsel');
    const strasse = new URL(await page.getAttribute('#baum a.baum-strasse', 'href'));
    assert.equal(strasse.searchParams.get('start'), vater, '„In der Straße zeigen“ mit start=');

    await page.goBack();
    await page.waitForFunction((x) => document.querySelector('#baum .kasten.mitte')?.dataset.xref === x, ICH);
    assert.equal(adressMitte(page), ICH);
}));

test('Ziehen um mehr als 8 px verschiebt die Fläche, ohne die Mitte zu wechseln', { skip: SKIP }, () => lauf({}, async (page) => {
    const kasten = await page.$('#baum button.kasten[data-key="m.V"], #baum button.kasten[data-key="m.M"]');
    const r = await kasten.boundingBox();
    const vorher = await page.$eval('#baum .baum-ebene', (e) => e.style.transform);
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width / 2 + 40, r.y + r.height / 2 + 30, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    assert.equal(await mitteXref(page), ICH, 'Mitte unverändert');
    assert.notEqual(await page.$eval('#baum .baum-ebene', (e) => e.style.transform), vorher, 'Fläche verschoben');
}));
