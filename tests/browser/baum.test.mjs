// Browser-Abläufe der Baum-Ansicht (Sanduhr) gegen die lokale webtrees-Kopie (Testkonto wie in familie.test.mjs).
//   node --test tests/browser/baum.test.mjs                 (Chromium)
//   BROWSER=webkit node --test tests/browser/baum.test.mjs  (WebKit)
// Testdaten (Kennungen) kommen zur Laufzeit aus tests/smoke/baum.sh (nicht eingecheckt); fehlt die Datei, werden alle
// Tests mit Grund übersprungen. Keine echten Namen in dieser Datei.
//
// Grundgerüst: Start mit der eigenen Person in der Mitte, Klick auf einen Vorfahren wechselt Mitte und Adresse,
// Zurück zeigt die vorige Mitte. Dazu die Bedienelemente an der Mitte: Ehe-Umschalter (echte Daten), Elternfamilien-
// Umschalter und Hinweise an den Kästchen (erfundene Daten aus tests/fixtures/baum-beispiel.json per route.fulfill),
// Lebensweg im Baum.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright';
import { tabFolge } from '../../resources/js/baum-modell.js';

const BASE_URL = process.env.BASE_URL ?? 'https://privat__webtrees.test';
const KONTO = process.env.KONTO ?? 'test-patrick';
const PASSWORT = process.env.PASSWORT ?? 'schaufenster-test';
const BROWSER = process.env.BROWSER === 'webkit' ? webkit : chromium;
const url = (route) => `${BASE_URL}/index.php?route=${encodeURIComponent(route)}`;
const MELDUNG = 'Diese Person ist für dich nicht sichtbar. Du siehst deine eigene Familie.';
const NETZFEHLER = 'Laden fehlgeschlagen – erneut versuchen';
// Playwright-WebKit fokussiert Knöpfe mit Tab nicht (macOS-Voreinstellung „Tastaturnavigation“ aus); mit Alt+Tab schon.
const TAB = process.env.BROWSER === 'webkit' ? 'Alt+Tab' : 'Tab';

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

/** Meldet sich an (Testkonto `konto`) und öffnet die Baum-Ansicht (`mitte` optional). */
async function seite({ breite = 1440, hoehe = 900, bewegung = false, mitte = null, konto = KONTO } = {}) {
    const context = await browser.newContext({
        viewport: { width: breite, height: hoehe },
        ignoreHTTPSErrors: true,
        reducedMotion: bewegung ? 'no-preference' : 'reduce',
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

// ── Umschalter, Hinweise, Lebensweg ──────────────────────────────────────────

const apiBaum = (u) => decodeURIComponent(u.href ?? u).includes('/api/baum/');
const adresseOhneBaum = (page) => page.url();
const verlaufsLaenge = (page) => page.evaluate(() => history.length);
const mitteIst = (x) => document.querySelector('#baum .baum-kaesten .kasten.mitte')?.dataset.xref === x;
const beispiel = () => JSON.parse(readFileSync(new URL('../fixtures/baum-beispiel.json', import.meta.url), 'utf8'));

/** Macht die Person, die im Baum als Kind bzw. Vorfahr `schluessel` steht, zur Mitte (Klick) und wartet darauf. */
async function klickeZurMitte(page, xref) {
    await page.click(`#baum button.kasten[data-xref="${xref}"]`);
    await page.waitForFunction(mitteIst, xref);
}

test('Ehe-Umschalter: Neuabruf mit ehe=, Adresse und Verlauf unverändert, Fokus bleibt am Umschalter', { skip: SKIP }, () => lauf({ bewegung: true }, async (page) => {
    const vater = await page.$eval('#baum button.kasten[data-key="m.V"]', (k) => k.dataset.xref);
    await klickeZurMitte(page, vater);
    assert.equal(await page.isVisible('#baum .baum-steuer-lebensweg'), true, '„Lebensweg ▸“ an der Mitte');
    assert.equal(await page.textContent('#baum .baum-steuer-lebensweg'), 'Lebensweg ▸');
    assert.equal(await page.textContent('#baum .baum-steuer-ehe'), 'Ehe 2 von 2 ⇄', 'Text der nächsten Ehe');
    const partnerVorher = await page.$eval('#baum .baum-kaesten .kasten[data-key="m.p"]', (k) => k.dataset.xref);
    const adresse = adresseOhneBaum(page);
    const eintraege = await verlaufsLaenge(page);

    const abruf = page.waitForRequest((r) => apiBaum(r.url()));
    await page.click('#baum .baum-steuer-ehe');
    const anfrage = new URL((await abruf).url());
    assert.match(anfrage.searchParams.get('ehe') ?? '', /^F\d+$/, 'Abruf mit ehe=');
    await page.waitForFunction((x) => document.querySelector('#baum .baum-kaesten .kasten[data-key="m.p"]')?.dataset.xref !== x, partnerVorher);
    assert.equal(await page.textContent('#baum .baum-steuer-ehe'), 'Ehe 1 von 2 ⇄', 'Text wechselt mit');
    assert.equal(adresseOhneBaum(page), adresse, 'Adresse unverändert (nur mitte=)');
    assert.equal(new URL(page.url()).searchParams.has('ehe'), false, 'kein ehe= in der Adresse');
    assert.equal(await verlaufsLaenge(page), eintraege, 'kein neuer Verlaufseintrag');
    assert.equal(await mitteXref(page), vater, 'Mitte bleibt');
    assert.ok(await page.$(`#baum .baum-kaesten button.kasten[data-xref="${ICH}"]`), 'Kinder der zweiten Ehe enthalten die eigene Person');
    assert.equal(await page.evaluate(() => document.activeElement?.className), 'baum-steuer baum-steuer-ehe', 'Fokus am Umschalter');

    await page.click('#baum .baum-steuer-ehe');
    await page.waitForFunction((x) => document.querySelector('#baum .baum-kaesten .kasten[data-key="m.p"]')?.dataset.xref === x, partnerVorher);
}));

test('Eigene Person mit einer Ehe und ohne weitere Elternfamilie: nur „Lebensweg ▸“', { skip: SKIP }, () => lauf({}, async (page) => {
    assert.deepEqual(await page.$$eval('#baum .baum-steuer', (b) => b.map((x) => x.textContent)), ['Lebensweg ▸']);
}));

/** Erfundener Baum: Fixture mit Doppelgängern, damit Kästchen mit zwei Hinweisen vorkommen. */
function hinweisBaum() {
    const baum = beispiel();
    const knoten = (key) => baum.baum.knoten.find((k) => k.key === key);
    knoten('m.V.M.V').weitereEltern = true; // I7 kommt auch bei m.V.V.V vor → weitere Eltern + mehrfach
    knoten('m.k1.k0').card.xref = 'I11'; // Doppelgänger von m.k1 (weitereEhe) → weitere Ehe + mehrfach

    return baum;
}

/** Beantwortet jeden Baum-Abruf mit `antwort(parameter)` und hält die Parameter fest. */
async function ersetzeBaum(page, antwort) {
    const abrufe = [];
    await page.route((u) => apiBaum(u), (route) => {
        const { route: _route, ...parameter } = Object.fromEntries(new URL(route.request().url()).searchParams);
        abrufe.push(parameter);

        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(antwort(parameter)) });
    });

    return abrufe;
}

const hinweiseVon = (page, key) => page.$$eval(`#baum .baum-kaesten .kasten[data-key="${key}"] .kasten-hinweis`, (h) => h.map((x) => x.textContent));

/** Stellt die Schriftstufe des Ansicht-Menüs ein und wartet, bis der Baum neu gemessen und angeordnet ist. */
async function schriftStufe(page, schrift) {
    await page.evaluate((x) => document.documentElement.setAttribute('data-schrift', x), schrift);
    await page.waitForFunction((x) => {
        const probe = document.querySelector('#baum .baum-probe').getBoundingClientRect().height;
        return document.documentElement.dataset.schrift === x && Math.abs(parseFloat(document.querySelector('#baum .baum-ebene').style.getPropertyValue('--kasten-h')) - probe) <= 1;
    }, schrift);
}

/**
 * Überlappungen und abgeschnittener Inhalt unter allen Kästchen und Bedienknöpfen an der Mitte (`.baum-steuer`).
 * Ein Kästchen gilt als abgeschnitten, wenn sein Inhalt höher ist als es selbst, ein Knopf auch bei zu breitem Inhalt.
 */
function layoutBefund(page) {
    return page.$$eval('#baum .baum-kaesten .kasten, #baum .baum-steuer', (elemente) => {
        const r = elemente.map((e) => ({
            name: e.matches('.baum-steuer') ? `steuer:${e.className.split(' ').pop()}` : e.dataset.key,
            ...e.getBoundingClientRect().toJSON(),
            abgeschnitten: e.scrollHeight > e.clientHeight + 1 || (e.matches('.baum-steuer') && e.scrollWidth > e.clientWidth + 1),
        }));
        const ueberlappt = [];
        for (let i = 0; i < r.length; i++) {
            for (let j = i + 1; j < r.length; j++) {
                const a = r[i];
                const b = r[j];
                if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) ueberlappt.push(`${a.name}/${b.name}`);
            }
        }

        return { ueberlappt, abgeschnitten: r.filter((k) => k.abgeschnitten).map((k) => k.name) };
    });
}

test('Hinweise an den Kästchen; Kästchen überlappen und kürzen nichts, auch bei Schrift 200 %', { skip: SKIP }, () => lauf({}, async (page) => {
    await ersetzeBaum(page, () => hinweisBaum());
    await page.click('#baum button.kasten[data-key="m.V"]');
    await page.waitForFunction(mitteIst, 'I1');
    assert.deepEqual(await hinweiseVon(page, 'm.k1'), ['weitere Ehe', '◇ kommt mehrfach vor']);
    assert.deepEqual(await hinweiseVon(page, 'm.k1.k0'), ['◇ kommt mehrfach vor']);
    assert.deepEqual(await hinweiseVon(page, 'm.V.M.V'), ['⇄ weitere Eltern', '◇ kommt mehrfach vor']);
    assert.deepEqual(await hinweiseVon(page, 'm.V.M'), ['⇄ weitere Eltern']);
    assert.deepEqual(await hinweiseVon(page, 'm.k2'), [], 'ohne Hinweis keine Zeile');
    assert.deepEqual(await hinweiseVon(page, 'm.k0'), [], 'verborgenes Kästchen ohne Hinweise');
    assert.equal(await page.$eval('#baum .baum-kaesten .kasten[data-key="m.k1"]', (k) => k.tagName), 'BUTTON', 'Klick auf das Kästchen bleibt „zur Mitte machen“');

    for (const schrift of ['100', '200']) {
        await schriftStufe(page, schrift);
        const befund = await layoutBefund(page);
        assert.deepEqual(befund.ueberlappt, [], `keine überlappenden Kästchen bei ${schrift} %`);
        assert.deepEqual(befund.abgeschnitten, [], `kein abgeschnittener Inhalt bei ${schrift} %`);
    }
}));

test('Elternfamilien-Umschalter: „⇄ Bezeichnung“, Abruf mit familie=, bei verborgener Wahl (familie null) kein familie=', { skip: SKIP }, () => lauf({}, async (page) => {
    const abrufe = await ersetzeBaum(page, (p) => {
        const baum = beispiel();
        if (p.familie === 'F9') {
            baum.baum.familie = 'F9';
            baum.baum.knoten.find((k) => k.key === 'm.V').card.name = 'Adoptivvater Muster';
        }
        if (p.familie === 'F2' || p.ehe === 'F7') {
            // Elternfamilie nicht gewählt (verborgen): familie ist null, die sichtbare Alternative steht in der Liste.
            baum.baum.familie = null;
            baum.baum.elternfamilien = [{ family: 'F9', label: 'Adoptiveltern' }];
        }
        if (p.ehe === 'F7') {
            baum.baum.ehe = 'F7';
            baum.baum.knoten.find((k) => k.key === 'm.p').card.name = 'Zweite Ehefrau Muster';
        }

        return baum;
    });
    await page.click('#baum button.kasten[data-key="m.V"]');
    await page.waitForFunction(mitteIst, 'I1');
    assert.deepEqual(abrufe.at(-1), {}, 'Klick auf ein Kästchen: kein ehe=/familie=');
    assert.equal(await page.textContent('#baum .baum-steuer-eltern'), '⇄ Adoptiveltern', 'Text der nächsten Elternfamilie');
    assert.equal(await page.textContent('#baum .baum-steuer-ehe'), 'Ehe 2 von 2 ⇄');
    const adresse = adresseOhneBaum(page);
    const eintraege = await verlaufsLaenge(page);

    await page.click('#baum .baum-steuer-eltern');
    await page.waitForFunction(() => document.querySelector('#baum .baum-kaesten .kasten[data-key="m.V"] .kasten-name')?.textContent === 'Adoptivvater Muster');
    assert.deepEqual(abrufe.at(-1), { familie: 'F9', ehe: 'F1' }, 'Abruf behält die gewählte Ehe');
    assert.equal(await page.textContent('#baum .baum-steuer-eltern'), '⇄ Leibliche Eltern');
    assert.equal(await page.evaluate(() => document.activeElement?.className), 'baum-steuer baum-steuer-eltern', 'Fokus am Umschalter');
    assert.equal(adresseOhneBaum(page), adresse, 'Adresse unverändert');
    assert.equal(await verlaufsLaenge(page), eintraege, 'kein neuer Verlaufseintrag');

    await page.click('#baum .baum-steuer-eltern');
    await page.waitForFunction(() => document.querySelector('#baum .baum-steuer-eltern')?.textContent === '⇄ Adoptiveltern');
    assert.deepEqual(abrufe.at(-1), { familie: 'F2', ehe: 'F1' });

    // Gewählte Elternfamilie verborgen (familie: null): Ehe-Wechsel schickt kein familie=.
    await page.click('#baum .baum-steuer-ehe');
    await page.waitForFunction(() => document.querySelector('#baum .baum-kaesten .kasten[data-key="m.p"] .kasten-name')?.textContent === 'Zweite Ehefrau Muster');
    assert.deepEqual(abrufe.at(-1), { ehe: 'F7' }, 'familie null → kein familie=');
    assert.equal(await page.textContent('#baum .baum-steuer-eltern'), '⇄ Adoptiveltern', 'bei familie null die erste Alternative');
    assert.equal(new URL(page.url()).search.includes('familie='), false, 'nie familie= in der Adresse');
}));

test('Netzfehler beim Umschalten: Mitte und Adresse bleiben, Meldung mit „erneut versuchen“', { skip: SKIP }, () => lauf({}, async (page) => {
    let fehler = false;
    await page.route((u) => apiBaum(u), (route) => {
        const parameter = new URL(route.request().url()).searchParams;
        if (fehler && parameter.has('ehe')) return route.abort();

        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(beispiel()) });
    });
    await page.click('#baum button.kasten[data-key="m.V"]');
    await page.waitForFunction(mitteIst, 'I1');
    fehler = true;
    await page.click('#baum .baum-steuer-ehe');
    await page.waitForSelector('#baum .baum-meldung .baum-erneut');
    assert.match(await page.textContent('#baum .baum-meldung'), /^Laden fehlgeschlagen – erneut versuchen$/);
    assert.equal(await mitteXref(page), 'I1');
}));

/** Öffnet den Lebensweg der Mitte über den Knopf an der Mitte. */
async function oeffneLebensweg(page) {
    await page.click('#baum .baum-steuer-lebensweg');
    await page.waitForSelector('.leben .dia-punkt');
}

/** Springt im offenen Lebensweg durch die Dias, bis eine Verlinkung mit diesem Namen erscheint, und klickt sie. */
async function klickeVerweis(page, name) {
    const punkte = await page.$$eval('.leben .dia-punkt', (d) => d.length);
    for (let i = 0; i < punkte; i++) {
        await page.$$eval('.leben .dia-punkt', (d, n) => d[n].click(), i);
        const verweis = page.locator('.leben button.person-verweis', { has: page.locator('.person-name', { hasText: name }) });
        if (await verweis.count()) {
            await verweis.first().click();

            return;
        }
    }
    assert.fail(`Keine Verlinkung auf ${name} im Lebensweg`);
}

test('Lebensweg im Baum: Mitte ohne Hauptperson-Knopf; Verweis auf eine Person im Baum macht sie zur Mitte', { skip: SKIP }, () => lauf({ bewegung: true }, async (page) => {
    const kindName = await page.$eval(`#baum button.kasten[data-xref="${baum.KIND}"] .kasten-name`, (n) => n.textContent);
    const eintraege = await verlaufsLaenge(page);
    await oeffneLebensweg(page);
    assert.equal(await page.$eval('#baum', (b) => b.inert), true, 'Baum samt Kopf gesperrt');
    assert.equal(await page.$eval('.leben .weiterbummeln', (b) => b.hidden), true, 'Mitte ist Start: kein Hauptperson-Knopf');
    assert.equal(await page.locator('.leben .im-baum-zeigen').count(), 0, 'Im Baum: kein „Im Baum zeigen“');

    await klickeVerweis(page, kindName);
    await page.waitForFunction(() => !document.querySelector('.leben'));
    await page.waitForFunction(mitteIst, baum.KIND);
    assert.equal(adressMitte(page), baum.KIND, 'Adresse mit mitte=');
    assert.equal(await verlaufsLaenge(page), eintraege + 1, 'pushState');
    assert.equal(await page.$eval('#baum', (b) => b.inert), false, 'Baum wieder bedienbar');
    assert.equal(await page.evaluate(() => document.body.classList.contains('leben-offen')), false);

    await page.goBack();
    await page.waitForFunction(mitteIst, ICH);
}));

test('Lebensweg schließen (×) gibt den Fokus an „Lebensweg ▸“ zurück', { skip: SKIP }, () => lauf({}, async (page) => {
    await oeffneLebensweg(page);
    await page.click('.leben .leben-schliessen');
    await page.waitForFunction(() => !document.querySelector('.leben'));
    assert.equal(await page.evaluate(() => document.activeElement?.className), 'baum-steuer baum-steuer-lebensweg');
    assert.equal(await mitteXref(page), ICH);
}));

test('Lebensweg im Baum: Person außerhalb des Baums bleibt im Lebensweg, „★ Zur Mitte machen“ macht sie zur Mitte', { skip: SKIP }, () => lauf({ bewegung: true }, async (page) => {
    // Vorbereitung: über den Vater (zweite Ehe) zur eigenen Person; deren Baum kommt ohne Partnerin (verborgen).
    const vater = await page.$eval('#baum button.kasten[data-key="m.V"]', (k) => k.dataset.xref);
    const partnerName = await page.$eval(`#baum button.kasten[data-xref="${baum.PARTNERIN}"] .kasten-name`, (n) => n.textContent);
    await klickeZurMitte(page, vater);
    await page.click('#baum .baum-steuer-ehe');
    await page.waitForSelector(`#baum .baum-kaesten button.kasten[data-xref="${ICH}"]`);
    await page.route((u) => decodeURIComponent(u.href).includes(`/api/baum/${ICH}`), async (route) => {
        const antwort = await route.fetch();
        const daten = await antwort.json();
        daten.baum.knoten.find((k) => k.key === 'm.p').card = { visible: false };

        return route.fulfill({ response: antwort, json: daten });
    });
    await klickeZurMitte(page, ICH);
    // (.baum-ebene > …: der Geist des vorigen Baums gleitet noch und enthält die Partnerin.)
    assert.equal(await page.locator(`#baum .baum-ebene > .baum-kaesten button.kasten[data-xref="${baum.PARTNERIN}"]`).count(), 0, 'Partnerin nicht im geladenen Baum');
    const eintraege = await verlaufsLaenge(page);

    await oeffneLebensweg(page);
    assert.equal(await page.$eval('.leben .weiterbummeln', (b) => b.hidden), true, 'zunächst bei der Mitte: kein Knopf');
    await klickeVerweis(page, partnerName);
    await page.waitForFunction(() => !document.querySelector('.leben .weiterbummeln')?.hidden);
    assert.equal(await page.locator('.leben').count(), 1, 'Lebensweg bleibt offen');
    assert.equal(await mitteXref(page), ICH, 'Mitte unverändert');
    assert.equal((await page.textContent('.leben .weiterbummeln')).trim(), '★ Zur Mitte machen');

    await page.click('.leben .weiterbummeln');
    await page.waitForFunction(() => !document.querySelector('.leben'));
    await page.waitForFunction(mitteIst, baum.PARTNERIN);
    assert.equal(adressMitte(page), baum.PARTNERIN);
    assert.equal(await verlaufsLaenge(page), eintraege + 1, 'pushState');
}));

// ── Zoom, unbekannte Mitte, Fehlerfälle beim Mitte-Wechsel ───────────────────

const skala = (page) => page.$eval('#baum .baum-ebene', (e) => parseFloat(/scale\(([\d.]+)\)/.exec(e.style.transform)?.[1]));
const ebenenLage = (page) => page.$eval('#baum .baum-ebene', (e) => e.style.transform);

/** Abruf des Baums dieser Person (nicht ihrer Verwandten mit ähnlicher Kennung). */
const abrufFuer = (xref) => (u) => new RegExp(`/api/baum/${xref}(?:[&?]|$)`).test(decodeURIComponent(u.href));

/** Kennung eines Vorfahren der Mitte, der kein Kästchen der Mitte selbst ist. */
const ersterVorfahr = (page) => page.$eval('#baum .baum-kaesten button.kasten[data-key="m.V"], #baum .baum-kaesten button.kasten[data-key="m.M"]', (k) => k.dataset.xref);

test('Zoom-Knöpfe: ＋ vergrößert, － verkleinert, ⊙ Mitte stellt die Ausgangsansicht wieder her', { skip: SKIP }, () => lauf({}, async (page) => {
    assert.equal(await skala(page), 1);
    await page.click('#baum .baum-zoom button[aria-label="Vergrößern"]');
    const gross = await skala(page);
    assert.ok(gross > 1, `vergrößert (${gross})`);
    await page.click('#baum .baum-zoom button[aria-label="Vergrößern"]');
    assert.ok(await skala(page) > gross, 'noch größer');
    await page.click('#baum .baum-zoom button[aria-label="Verkleinern"]');
    await page.click('#baum .baum-zoom button[aria-label="Verkleinern"]');
    await page.click('#baum .baum-zoom button[aria-label="Verkleinern"]');
    assert.ok(await skala(page) < 1, 'kleiner als die Ausgangsgröße');
    assert.equal(await mitteXref(page), ICH, 'Zoomen wechselt die Mitte nicht');

    // Verschieben und vergrößern, dann „⊙ Mitte“: wieder Maßstab 1 und die Mitte in der Mitte der Fläche.
    const kasten = await page.$('#baum button.kasten[data-key="m.V"], #baum button.kasten[data-key="m.M"]');
    const r = await kasten.boundingBox();
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width / 2 + 90, r.y + r.height / 2 + 60, { steps: 5 });
    await page.mouse.up();
    await page.click('#baum .baum-zoom button[aria-label="Vergrößern"]');
    assert.equal(await page.getByRole('button', { name: '⊙ Mitte' }).textContent(), '⊙ Mitte');
    await page.getByRole('button', { name: '⊙ Mitte' }).click();
    assert.equal(await skala(page), 1);
    const versatz = await page.evaluate(() => {
        const k = document.querySelector('#baum .kasten.mitte').getBoundingClientRect();
        const f = document.querySelector('#baum .baum-flaeche').getBoundingClientRect();
        return [k.left + k.width / 2 - (f.left + f.width / 2), k.top + k.height / 2 - (f.top + f.height / 2)];
    });
    assert.ok(Math.abs(versatz[0]) <= 2 && Math.abs(versatz[1]) <= 2, `Mitte wieder zentriert (${versatz})`);
}));

for (const [name, mitte] of [['unbekannte Kennung', 'I999999999'], ['ungültige Kennung', 'keine kennung!']]) {
    test(`?mitte= mit ${name}: eigener Baum, feste Meldung, Adresse mit der eigenen Person`, { skip: SKIP }, () => lauf({ mitte }, async (page) => {
        assert.equal(await mitteXref(page), ICH);
        assert.equal(await page.textContent('#baum .baum-meldung'), MELDUNG);
        assert.equal(await page.getAttribute('#baum .baum-meldung', 'role'), 'status');
        assert.equal(adressMitte(page), ICH, 'Adresse zeigt die eigene Person');
        assert.equal(await page.isHidden('#baum .heimweg'), true);
    }));
}

test('Netzfehler beim Mitte-Wechsel: Mitte, Adresse und Verlauf bleiben, „erneut versuchen“ holt den Baum', { skip: SKIP }, () => lauf({}, async (page) => {
    const ziel = await ersterVorfahr(page);
    let ausfall = true;
    await page.route(abrufFuer(ziel), (route) => (ausfall ? route.abort() : route.continue()));
    const adresse = page.url();
    const eintraege = await verlaufsLaenge(page);

    await page.click(`#baum button.kasten[data-xref="${ziel}"]`);
    await page.waitForSelector('#baum .baum-meldung .baum-erneut');
    assert.equal(await page.textContent('#baum .baum-meldung'), NETZFEHLER);
    assert.equal(await mitteXref(page), ICH, 'Mitte bleibt');
    assert.equal(page.url(), adresse, 'Adresse unverändert');
    assert.equal(await verlaufsLaenge(page), eintraege, 'kein neuer Verlaufseintrag');
    assert.equal(await page.getAttribute('#baum .baum-flaeche', 'aria-busy'), null, 'nicht mehr „beschäftigt“');

    ausfall = false;
    await page.click('#baum .baum-erneut');
    await page.waitForFunction(mitteIst, ziel);
    assert.equal(adressMitte(page), ziel, 'Wiederholung wechselt die Mitte und die Adresse');
    assert.equal(await verlaufsLaenge(page), eintraege + 1, 'erst jetzt ein Verlaufseintrag');
    assert.equal(await page.textContent('#baum .baum-meldung'), '', 'Meldung weg');
}));

test('Verborgene Antwort beim Mitte-Wechsel: eigener Baum mit Meldung, Adresse ersetzt (kein neuer Verlaufseintrag)', { skip: SKIP }, () => lauf({}, async (page) => {
    // Erst ein echter Wechsel (pushState), damit „ersetzt“ von „neu angelegt“ unterscheidbar ist.
    const erster = await ersterVorfahr(page);
    await klickeZurMitte(page, erster);
    assert.equal(adressMitte(page), erster);
    const eintraege = await verlaufsLaenge(page);
    const ziel = await page.$eval('#baum .baum-ebene > .baum-kaesten button.kasten:not(.mitte)', (k) => k.dataset.xref);
    assert.notEqual(ziel, ICH, 'Ziel ist nicht die eigene Person');
    await page.route(abrufFuer(ziel), (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ baum: null, hidden: true }) }));

    await page.click(`#baum .baum-ebene > .baum-kaesten button.kasten[data-xref="${ziel}"]`);
    await page.waitForFunction(mitteIst, ICH);
    assert.equal(await page.textContent('#baum .baum-meldung'), MELDUNG);
    assert.equal(adressMitte(page), ICH, 'Adresse zeigt die eigene Person');
    assert.equal(await verlaufsLaenge(page), eintraege, 'replaceState: Länge des Verlaufs unverändert');
    assert.equal(await page.isHidden('#baum .heimweg'), true, 'zu Hause');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.key), 'm', 'Fokus auf der Mitte');
    assert.equal(await page.getAttribute('#baum .baum-flaeche', 'aria-busy'), null);
}));

test('Antwort 401 beim Mitte-Wechsel: Hinweis „Deine Anmeldung ist abgelaufen“ mit „Neu anmelden“, Mitte und Adresse bleiben', { skip: SKIP }, () => lauf({}, async (page) => {
    const ziel = await ersterVorfahr(page);
    await page.route(abrufFuer(ziel), (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
    const adresse = page.url();
    const eintraege = await verlaufsLaenge(page);
    const anmelden = await page.$eval('#baum', (b) => b.dataset.login);
    assert.ok(anmelden, 'Anmeldeadresse im Gerüst');

    await page.click(`#baum button.kasten[data-xref="${ziel}"]`);
    await page.waitForSelector('#baum .baum-meldung a');
    assert.equal(await page.textContent('#baum .baum-meldung'), 'Deine Anmeldung ist abgelaufen. Neu anmelden');
    assert.equal(await page.textContent('#baum .baum-meldung a'), 'Neu anmelden');
    assert.equal(await page.getAttribute('#baum .baum-meldung a', 'href'), anmelden, 'Link zur Anmeldung');
    assert.equal(await page.locator('#baum .baum-erneut').count(), 0, 'kein „erneut versuchen“: Wiederholen hilft nicht');
    assert.equal(await mitteXref(page), ICH, 'Mitte bleibt');
    assert.equal(page.url(), adresse, 'Adresse unverändert');
    assert.equal(await verlaufsLaenge(page), eintraege, 'kein neuer Verlaufseintrag');
    assert.equal(await page.getAttribute('#baum .baum-flaeche', 'aria-busy'), null);
}));

test('Zwei Klicks, die erste Antwort kommt spät: die jüngere Mitte gewinnt, die späte Antwort wird verworfen', { skip: SKIP }, () => lauf({}, async (page) => {
    const [erster, zweiter] = await page.$$eval('#baum .baum-kaesten button.kasten[data-key="m.V"], #baum .baum-kaesten button.kasten[data-key="m.M"]', (k) => k.map((x) => x.dataset.xref));
    assert.ok(erster && zweiter && erster !== zweiter, 'zwei Vorfahren zur Auswahl');
    const eintraege = await verlaufsLaenge(page);
    let spaet = 0;
    await page.route(abrufFuer(erster), async (route) => {
        await new Promise((fertig) => setTimeout(fertig, 1500));
        spaet++;
        await route.continue().catch(() => {});
    });

    await page.click(`#baum button.kasten[data-xref="${erster}"]`);
    await page.click(`#baum button.kasten[data-xref="${zweiter}"]`);
    await page.waitForFunction(mitteIst, zweiter);
    assert.equal(adressMitte(page), zweiter);
    // Die späte Antwort trifft jetzt ein und darf weder Mitte noch Adresse noch Verlauf anfassen.
    await new Promise((fertig) => setTimeout(fertig, 2200));
    assert.equal(spaet, 1, 'die verzögerte Antwort ist eingetroffen');
    assert.equal(await mitteXref(page), zweiter, 'Mitte bleibt die jüngere');
    assert.equal(adressMitte(page), zweiter);
    assert.equal(await verlaufsLaenge(page), eintraege + 1, 'genau ein neuer Verlaufseintrag');
    assert.equal(await page.getAttribute('#baum .baum-flaeche', 'aria-busy'), null);
}));

// ── Bedienknöpfe an der Mitte: Überlappung, Kontrast, Bewegung ───────────────

/** Erfundener Baum mit langen Bezeichnungen der Umschalter (Mitte I1 hat zwei Ehen und zwei Elternfamilien). */
function langeSteuerBaum() {
    const baum = beispiel();
    baum.baum.elternfamilien = [
        { family: 'F2', label: 'Leibliche Eltern' },
        { family: 'F9', label: 'Adoptiveltern und Pflegeeltern der Großmutter mütterlicherseits' },
    ];
    baum.baum.ehen = [
        { family: 'F1', label: 'Ehe 1 von 12 ⇄' },
        { family: 'F7', label: 'Ehe 10 von 12 ⇄ Zweitehe nach der Scheidung' },
    ];

    return baum;
}

test('Bedienknöpfe an der Mitte: auch mit langen Bezeichnungen keine Überlappung und nichts abgeschnitten, bei 100 % und 200 %', { skip: SKIP }, () => lauf({}, async (page) => {
    await ersetzeBaum(page, () => langeSteuerBaum());
    await page.click('#baum button.kasten[data-key="m.V"]');
    await page.waitForFunction(mitteIst, 'I1');
    assert.equal(await page.textContent('#baum .baum-steuer-eltern'), '⇄ Adoptiveltern und Pflegeeltern der Großmutter mütterlicherseits');
    assert.equal(await page.$$eval('#baum .baum-steuer', (b) => b.length), 3, 'Umschalter für Eltern und Ehe und Lebensweg');

    for (const schrift of ['100', '200']) {
        await schriftStufe(page, schrift);
        const befund = await layoutBefund(page);
        assert.deepEqual(befund.ueberlappt, [], `keine Überlappung bei ${schrift} %`);
        assert.deepEqual(befund.abgeschnitten, [], `nichts abgeschnitten bei ${schrift} %`);
    }
}));

test('Hochkontrast: gelbe Ränder auf Schwarz, weiße Zweige, auch mit Schrift 200 % keine Überlappung', { skip: SKIP }, () => lauf({}, async (page) => {
    await page.evaluate(() => document.documentElement.setAttribute('data-kontrast', 'an'));
    await page.waitForFunction(() => document.documentElement.hasAttribute('data-kontrast-aktiv'));
    const stil = await page.$eval('#baum .baum-kaesten button.kasten:not(.mitte)', (k) => {
        const c = getComputedStyle(k);
        return { rand: c.borderTopColor, flaeche: c.backgroundColor };
    });
    assert.deepEqual(stil, { rand: 'rgb(255, 255, 0)', flaeche: 'rgb(0, 0, 0)' });
    assert.equal(await page.$eval('#baum .baum-linien path', (p) => getComputedStyle(p).stroke), 'rgb(255, 255, 255)', 'Zweige weiß');
    assert.equal(await page.$eval('#baum .baum-steuer-lebensweg', (b) => getComputedStyle(b).backgroundColor), 'rgb(0, 0, 0)');

    for (const schrift of ['100', '200']) {
        await schriftStufe(page, schrift);
        const befund = await layoutBefund(page);
        assert.deepEqual(befund.ueberlappt, [], `keine Überlappung im Hochkontrast bei ${schrift} %`);
        assert.deepEqual(befund.abgeschnitten, [], `nichts abgeschnitten im Hochkontrast bei ${schrift} %`);
    }
}));

test('prefers-reduced-motion: Mitte wechselt ohne Geist-Ebene und ohne Übergänge, Zoom ohne Gleiten', { skip: SKIP }, () => lauf({ bewegung: false }, async (page) => {
    await page.evaluate(() => {
        window.__geister = 0;
        new MutationObserver((liste) => {
            for (const m of liste) for (const n of m.addedNodes) if (n.classList?.contains('baum-geist')) window.__geister++;
        }).observe(document.querySelector('#baum'), { childList: true, subtree: true });
    });
    assert.equal(await page.$eval('#baum button.kasten', (k) => getComputedStyle(k).transitionDuration), '0s', 'keine Hover-Überblendung');
    await page.click('#baum .baum-zoom button[aria-label="Vergrößern"]');
    assert.equal(await page.$eval('#baum .baum-ebene', (e) => e.classList.contains('weich')), false, 'Zoom springt statt zu gleiten');

    const ziel = await ersterVorfahr(page);
    await klickeZurMitte(page, ziel);
    assert.equal(await page.evaluate(() => window.__geister), 0, 'nie eine Geist-Ebene');
    assert.equal(await page.$$eval('#baum .baum-geist', (g) => g.length), 0);
}));

test('Gegenprobe zu prefers-reduced-motion: mit Bewegung entsteht beim Wechsel eine Geist-Ebene und die Kästchen überblenden', { skip: SKIP }, () => lauf({ bewegung: true }, async (page) => {
    await page.evaluate(() => {
        window.__geister = 0;
        new MutationObserver((liste) => {
            for (const m of liste) for (const n of m.addedNodes) if (n.classList?.contains('baum-geist')) window.__geister++;
        }).observe(document.querySelector('#baum'), { childList: true, subtree: true });
    });
    assert.notEqual(await page.$eval('#baum button.kasten', (k) => getComputedStyle(k).transitionDuration), '0s');
    await klickeZurMitte(page, await ersterVorfahr(page));
    assert.ok(await page.evaluate(() => window.__geister) >= 1, 'Geist-Ebene beim Gleiten');
}));

// ── Tastatur ─────────────────────────────────────────────────────────────────

test('Tastatur: Tab-Reihenfolge Kopf → Mitte → Bedienknöpfe → Partner → Vorfahren → Nachkommen → Zoom; Enter macht zur Mitte', { skip: SKIP }, () => lauf({}, async (page) => {
    // Erwartet: tabFolge() aus dem Baum der Seite, nur sichtbare Kästchen, die Bedienknöpfe direkt hinter der Mitte.
    const daten = JSON.parse(await page.$eval('#baum', (b) => b.dataset.baum));
    const knoten = daten.baum.knoten;
    const sichtbar = new Set(knoten.filter((k) => k.card?.visible === true && k.card.xref).map((k) => k.key));
    const steuer = await page.$$eval('#baum .baum-steuer', (b) => b.map((x) => `steuer:${x.className.split(' ').pop()}`));
    const erwartet = tabFolge(knoten).filter((k) => sichtbar.has(k)).flatMap((k) => (k === 'm' ? ['m', ...steuer] : [k]));
    assert.ok(erwartet.length >= 5, `genug Kästchen (${erwartet.length})`);

    const bezeichnung = () => page.evaluate(() => {
        const a = document.activeElement;
        if (a?.closest('.kasten')) return a.closest('.kasten').dataset.key;
        if (a?.closest('.baum-steuerung')) return `steuer:${a.className.split(' ').pop()}`;
        if (a?.closest('.kopf')) return 'kopf';
        if (a?.closest('.baum-zoom')) return 'zoom';
        return a?.tagName ?? 'nichts';
    });

    await page.focus('#baum .kopf a.baum-strasse');
    const folge = ['kopf'];
    for (let i = 0; i < erwartet.length + 12 && folge.at(-1) !== 'zoom'; i++) {
        await page.keyboard.press(TAB);
        folge.push(await bezeichnung());
    }
    const ersteMitte = folge.indexOf('m');
    assert.ok(ersteMitte > 0, 'der Kopf kommt vor der Mitte');
    assert.ok(folge.slice(0, ersteMitte).every((x) => x === 'kopf'), `vor der Mitte nur der Kopf (${folge.slice(0, ersteMitte)})`);
    assert.deepEqual(folge.slice(ersteMitte, ersteMitte + erwartet.length), erwartet, 'Reihenfolge der Kästchen und Bedienknöpfe');
    assert.deepEqual([...new Set(folge.slice(ersteMitte + erwartet.length))], ['zoom'], 'danach die Zoom-Knöpfe');

    // Enter auf einem Vorfahren macht ihn zur Mitte; der Fokus liegt danach auf der neuen Mitte.
    const vorfahr = await ersterVorfahr(page);
    await page.focus(`#baum .baum-ebene > .baum-kaesten button.kasten[data-xref="${vorfahr}"]`);
    await page.keyboard.press('Enter');
    await page.waitForFunction(mitteIst, vorfahr);
    assert.equal(adressMitte(page), vorfahr);
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.key), 'm', 'Fokus auf der neuen Mitte');
}));

// ── Konto ohne Personenverknüpfung ───────────────────────────────────────────

test('Konto ohne Personenverknüpfung: Baum der Ersatz-Startperson ohne Verwandtschaftszeilen und ohne direkte Linie', { skip: SKIP }, () => lauf({ konto: 'test-ohne-person' }, async (page) => {
    const start = await mitteXref(page);
    assert.ok(start, 'es gibt eine Mitte');
    assert.equal(adressMitte(page), start);
    assert.equal(await page.textContent('#baum .baum-meldung'), '', 'keine Meldung');
    assert.equal(await page.isHidden('#baum .heimweg'), true);
    assert.equal(await page.$$eval('#baum .baum-kaesten .kasten-bezug', (z) => z.length), 0, 'keine Verwandtschaftszeile');
    assert.equal(await page.$$eval('#baum .kasten.direkt', (z) => z.length), 0, 'keine direkte Linie');
    assert.equal(await page.$$eval('#baum .baum-kaesten .kasten.mitte .kasten-bezug', (z) => z.length), 0);

    // Wechsel zu einer anderen Person: auch dort keine Verwandtschaft, „Nach Hause“ führt zurück.
    const andere = await page.$eval('#baum .baum-kaesten button.kasten:not(.mitte)', (k) => k.dataset.xref);
    await klickeZurMitte(page, andere);
    assert.equal(await page.$$eval('#baum .baum-kaesten .kasten-bezug', (z) => z.length), 0, 'nach dem Wechsel keine Verwandtschaftszeile');
    assert.equal(await page.isVisible('#baum .heimweg'), true);
    await page.click('#baum .heimweg');
    await page.waitForFunction(mitteIst, start);
}));
