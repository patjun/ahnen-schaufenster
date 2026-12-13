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

test('Ziehen, das auf einem Porträt beginnt, verschiebt die Fläche (kein natives Bild-Ziehen)', { skip: SKIP }, () => lauf({}, async (page) => {
    const bild = await page.$('#baum button.kasten[data-key="m"] .portraet img');
    const r = await bild.boundingBox();
    await page.evaluate(() => {
        window.__abbruch = 0;
        window.__bildZiehen = 0;
        const f = document.querySelector('#baum .baum-flaeche');
        f.addEventListener('pointercancel', () => { window.__abbruch++; });
        // Nach dem Handler der Fläche: zählt nur ein Ziehen, das nicht verhindert wurde.
        document.addEventListener('dragstart', (e) => { if (!e.defaultPrevented) window.__bildZiehen++; });
    });
    const vorher = await page.$eval('#baum .baum-ebene', (e) => e.style.transform);
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width / 2 + 60, r.y + r.height / 2 + 40, { steps: 8 });
    const waehrend = await page.$eval('#baum .baum-ebene', (e) => e.style.transform);
    await page.mouse.up();
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => window.__bildZiehen), 0, 'kein natives Ziehen des Bildes');
    assert.equal(await page.evaluate(() => window.__abbruch), 0, 'kein pointercancel durch Bild-Ziehen');
    assert.notEqual(waehrend, vorher, 'Fläche folgt dem Zeiger');
    assert.equal(await mitteXref(page), ICH, 'Mitte unverändert');
}));

test('Zweiter Klick während des Gleitens: kein alter Geist bleibt stehen', { skip: SKIP }, () => lauf({ bewegung: true }, async (page) => {
    const erster = await page.$eval('#baum button.kasten[data-key="m.V"], #baum button.kasten[data-key="m.M"]', (k) => k.dataset.xref);
    await page.click(`#baum button.kasten[data-xref="${erster}"]`);
    await page.waitForFunction((x) => document.querySelector('.baum-ebene > .baum-kaesten .kasten.mitte')?.dataset.xref === x, erster);
    await page.waitForTimeout(700);
    // Vorbereitung: Baum des zweiten Ziels vorab holen und danach sofort ausliefern, damit die zweite Antwort sicher
    // ins laufende Gleiten fällt.
    const zweiter = await page.$eval('.baum-ebene > .baum-kaesten button.kasten[data-key="m.V"], .baum-ebene > .baum-kaesten button.kasten[data-key="m.M"]', (k) => k.dataset.xref);
    await page.goBack();
    await page.waitForFunction((x) => document.querySelector('.baum-ebene > .baum-kaesten .kasten.mitte')?.dataset.xref === x, ICH);
    await page.waitForTimeout(700);

    // Jetzt: erster Klick (normale Antwort), sobald der Geist steht sofort der zweite (vorab geholte Antwort).
    const api = await page.$eval('#baum', (b) => b.dataset.api);
    const zweitAntwort = await page.evaluate(async ([a, x]) => (await fetch(a.replace('XREF-PLATZHALTER', x))).text(), [api, zweiter]);
    await page.route((u) => decodeURIComponent(u.href).includes(`/api/baum/${zweiter}`), (route) => route.fulfill({ status: 200, contentType: 'application/json', body: zweitAntwort }));
    await page.click(`#baum button.kasten[data-xref="${erster}"]`);
    await page.waitForSelector('#baum .baum-geist', { state: 'attached' });
    await page.$eval(`.baum-ebene > .baum-kaesten button.kasten[data-xref="${zweiter}"]`, (k) => k.click());
    await page.waitForFunction((x) => document.querySelector('.baum-ebene > .baum-kaesten .kasten.mitte')?.dataset.xref === x, zweiter);
    assert.equal(await page.$$eval('#baum .baum-geist', (g) => g.length), 1, 'genau ein Geist während des zweiten Gleitens');
    assert.equal(await page.$$eval('#baum .baum-geist .baum-geist', (g) => g.length), 0, 'kein verschachtelter alter Geist');
    await page.waitForTimeout(900);
    assert.equal(await page.$$eval('#baum .baum-geist', (g) => g.length), 0, 'nach dem Gleiten kein Geist mehr');
    assert.equal(adressMitte(page), zweiter);
}));
