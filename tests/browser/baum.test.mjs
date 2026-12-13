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
    page.setDefaultTimeout(10000);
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
        await page.evaluate((x) => document.documentElement.setAttribute('data-schrift', x), schrift);
        await page.waitForFunction((x) => {
            const probe = document.querySelector('#baum .baum-probe').getBoundingClientRect().height;
            return document.documentElement.dataset.schrift === x && Math.abs(parseFloat(document.querySelector('#baum .baum-ebene').style.getPropertyValue('--kasten-h')) - probe) <= 1;
        }, schrift);
        const befund = await page.$$eval('#baum .baum-kaesten .kasten', (kaesten) => {
            const r = kaesten.map((k) => ({ key: k.dataset.key, ...k.getBoundingClientRect().toJSON(), abgeschnitten: k.scrollHeight > k.clientHeight + 1 }));
            const ueberlappt = [];
            for (let i = 0; i < r.length; i++) {
                for (let j = i + 1; j < r.length; j++) {
                    const a = r[i];
                    const b = r[j];
                    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) ueberlappt.push(`${a.key}/${b.key}`);
                }
            }
            return { ueberlappt, abgeschnitten: r.filter((k) => k.abgeschnitten).map((k) => k.key) };
        });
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
