// Browser-Abläufe der Baum-Ansicht (Sanduhr) gegen die lokale webtrees-Kopie (Testkonto wie in familie.test.mjs).
//   node --test tests/browser/baum.test.mjs                 (Chromium)
//   BROWSER=webkit node --test tests/browser/baum.test.mjs  (WebKit)
// Testdaten (Kennungen) kommen zur Laufzeit aus tests/smoke/baum.sh (nicht eingecheckt); fehlt die Datei, werden alle
// Tests mit Grund übersprungen. Keine echten Namen in dieser Datei.
//
// Du bist die Mitte, bis der Stern ★ eine andere wählt (?mitte=, „Nach Hause“, ?von=). Geprüft: Grundzustand (3 hoch, 2 runter), „▲ mehr“/„▼ mehr“/„weniger“, die Umschalter an
// Nachkomme, Vorfahr und Mitte (nur dieser Ast ändert sich), das betätigte Kästchen bleibt stehen (±2 px), Klick öffnet
// den Lebensweg, „Im Baum zeigen“ darin, ?person= (Pfad offen, Ziel markiert und sichtbar; sonst Hinweis), Telefonbreite,
// Neuladen = Grundzustand, Zurück verlässt die Seite, Knopfgruppen benachbarter Kästchen überlappen nicht, der Hinweis zu
// einem unbekannten ?person= verschwindet beim ersten Knopf, der Fokus kehrt nach einem Neuzeichnen bei offenem Lebensweg
// ans Kästchen zurück, Tastatur, Zoom und Verschieben. Erfundene Daten: tests/fixtures/baum-graf.json, die per
// route.fulfill statt des echten Graphen in data-graf der Seite steht; der Rest läuft mit den echten Daten des Testkontos.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright';
import { grundzustand, baue, pfad, tabFolge } from '../../resources/js/baum-modell.js';

const BASE_URL = process.env.BASE_URL ?? 'https://privat__webtrees.test';
const KONTO = process.env.KONTO ?? 'test-patrick';
const PASSWORT = process.env.PASSWORT ?? 'schaufenster-test';
const BROWSER = process.env.BROWSER === 'webkit' ? webkit : chromium;
const url = (route) => `${BASE_URL}/index.php?route=${encodeURIComponent(route)}`;
const MELDUNG = 'Diese Person kommt in deinem Baum nicht vor. Du siehst deine eigene Familie.';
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

/** Erfundener Graph (Mitte I1): zwei Ehen und zwei Elternfamilien an der Mitte, Adoptiveltern am Vater, zwei Ehen am Sohn. */
const FIXTURE = readFileSync(new URL('../fixtures/baum-graf.json', import.meta.url), 'utf8');
const fixtureGraf = () => JSON.parse(FIXTURE).graf;

let browser;
before(async () => { browser = await BROWSER.launch(); });
after(async () => { await browser?.close(); });

const htmlAttribut = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const istBaumSeite = (u) => /schaufenster(%2F|\/)baum(?!%2F|\/)/.test(u.href ?? u) && !/api/.test(u.href ?? u);

/**
 * Meldet sich an (Testkonto `konto`) und öffnet die Baum-Ansicht, mit `person` als ?person=. `fixture`: die Seite trägt
 * den erfundenen Graphen statt des echten (`mitte`: ?mitte=) (`true`: baum-graf.json, ein Text: dieser Graph als JSON).
 */
async function seite({ breite = 1440, hoehe = 900, bewegung = false, person = null, mitte = null, von = null, konto = KONTO, fixture = false, touch = false } = {}) {
    const graph = typeof fixture === 'string' ? fixture : FIXTURE;
    const context = await browser.newContext({
        viewport: { width: breite, height: hoehe },
        ignoreHTTPSErrors: true,
        reducedMotion: bewegung ? 'no-preference' : 'reduce',
        hasTouch: touch,
    });
    // Die Ansicht nie ins (geteilte) Testkonto schreiben.
    await context.route('**/*api%2Fansicht*', (route) => route.fulfill({ status: 204, body: '' }));
    if (fixture) {
        await context.route(istBaumSeite, async (route) => {
            const antwort = await route.fetch();
            const html = (await antwort.text()).replace(/data-graf="[^"]*"/, () => `data-graf="${htmlAttribut(graph)}"`);

            return route.fulfill({ response: antwort, body: html });
        });
    }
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
    await page.goto(url('/tree/tree1/schaufenster/baum') + (mitte ? `&mitte=${encodeURIComponent(mitte)}` : '')
        + (person ? `&person=${encodeURIComponent(person)}` : '') + (von ? `&von=${encodeURIComponent(von)}` : ''));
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

// ── Hilfen ───────────────────────────────────────────────────────────────────

/** Kästchen und Knöpfe des aktuellen Baums (ohne die Geist-Ebene eines laufenden Gleitens). */
const AKTUELL = '#baum .baum-ebene > .baum-kaesten';

/** Graph der Seite (data-graf). */
const grafDerSeite = async (page) => JSON.parse(await page.$eval('#baum', (b) => b.dataset.graf)).graf;

/** Schlüssel → XREF (null = verborgen) aller Kästchen im DOM. */
const kaesten = (page) => page.$$eval(`${AKTUELL} > .kasten`, (k) => Object.fromEntries(k.map((x) => [x.dataset.key, x.dataset.xref ?? null])));

/** Dasselbe, wie es das Modell für `zustand` erwartet. */
const erwartet = (graf, zustand) => Object.fromEntries(baue(graf, zustand).knoten.map((k) => [k.key, k.xref]));

/** Knopf am Kästchen `key` (aktion: klappen, eltern, ehe). */
const knopf = (page, key, aktion) => page.locator(`${AKTUELL} > .baum-schalter > .schalter[data-key="${key}"][data-aktion="${aktion}"]`);

/** Bildschirmmitte eines Kästchens. */
const lage = (page, key) => page.$eval(`${AKTUELL} > .kasten[data-key="${key}"]`, (k) => {
    const r = k.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
});

/**
 * Betätigt einen Knopf und prüft, dass sein Kästchen auf ±2 px an derselben Bildschirmstelle bleibt (D15). Liegt der Knopf
 * außerhalb der Fläche, wird er erst ins Bild gezogen (wie mit der Hand; sonst scrollte Playwright die Fläche).
 */
async function betaetige(page, key, aktion, { klick = (k) => k.click() } = {}) {
    const selektor = `${AKTUELL} > .baum-schalter > .schalter[data-key="${key}"][data-aktion="${aktion}"]`;
    if (!await imBild(page, selektor)) {
        await ziehZurMitte(page, selektor);
    }
    const vorher = await lage(page, key);
    await klick(knopf(page, key, aktion));
    await page.waitForFunction(() => !document.querySelector('#baum .baum-geist'));
    const nachher = await lage(page, key);
    assert.ok(Math.abs(nachher[0] - vorher[0]) <= 2 && Math.abs(nachher[1] - vorher[1]) <= 2,
        `${key} bleibt stehen (${vorher} → ${nachher})`);
}

const text = (locator) => locator.textContent();

/** Liegt das Element ganz in der Baumfläche? */
const imBild = (page, selektor) => page.$eval(selektor, (e) => {
    const k = e.getBoundingClientRect();
    const f = document.querySelector('#baum .baum-flaeche').getBoundingClientRect();
    return k.left >= f.left && k.right <= f.right && k.top >= f.top && k.bottom <= f.bottom;
});

const verlaufsLaenge = (page) => page.evaluate(() => history.length);
const skala = (page) => page.$eval('#baum .baum-ebene', (e) => parseFloat(/scale\(([\d.]+)\)/.exec(e.style.transform)?.[1]));
const mitteVersatz = (page) => page.evaluate(() => {
    const k = document.querySelector('#baum .kasten.mitte').getBoundingClientRect();
    const f = document.querySelector('#baum .baum-flaeche').getBoundingClientRect();
    return [k.left + k.width / 2 - (f.left + f.width / 2), k.top + k.height / 2 - (f.top + f.height / 2)];
});

// ── Grundzustand ─────────────────────────────────────────────────────────────

test('Grundzustand: du in der Mitte, zentriert, 3 Generationen hoch und 2 runter wie das Modell, kein Mitte-Wechsel mehr', { skip: SKIP }, () => lauf({}, async (page) => {
    assert.equal(await page.$eval('#baum .kasten.mitte', (k) => k.dataset.xref), ICH);
    const graf = await grafDerSeite(page);
    assert.equal(graf.mitte, ICH);
    assert.deepEqual(await kaesten(page), erwartet(graf, grundzustand()), 'Kästchen wie baue(graf, Grundzustand)');
    const schluessel = Object.keys(await kaesten(page));
    assert.ok(schluessel.some((k) => k.split('.').length === 4), 'Urgroßeltern sichtbar');
    assert.ok(schluessel.every((k) => !/^m(\.[VM]){4}/.test(k)), 'keine 4. Generation oben');
    assert.ok(schluessel.every((k) => (k.match(/\.k\d+/g) ?? []).length <= 2), 'höchstens 2 Generationen unten');
    assert.ok(await page.$$eval('#baum .baum-linien path', (p) => p.length) > 0, 'Linien gezeichnet');
    const versatz = await mitteVersatz(page);
    assert.ok(Math.abs(versatz[0]) <= 2 && Math.abs(versatz[1]) <= 2, `Mitte zentriert (${versatz})`);
    assert.equal(await page.textContent('#baum .baum-meldung'), '', 'keine Meldung');

    // Entfallen: Mitte-Wechsel, „⌂ Nach Hause“, „★ Zur Mitte machen“, Hinweiszeilen, mitte= in der Adresse.
    assert.equal(await page.locator('#baum .heimweg').count(), 0, 'kein „Nach Hause“');
    const alles = await page.textContent('#baum');
    for (const weg of ['Nach Hause', 'Zur Mitte machen', 'weitere Ehe', 'weitere Eltern', 'Lebensweg ▸']) {
        assert.equal(alles.includes(weg), false, `kein „${weg}“`);
    }
    assert.equal(new URL(page.url()).searchParams.has('mitte'), false, 'kein mitte= in der Adresse');
    const strasse = new URL(await page.getAttribute('#baum a.baum-strasse', 'href'));
    assert.equal(strasse.searchParams.has('start'), false, '„In der Straße zeigen“ ohne start=');
}));

// ── Aufklappen und Zuklappen ─────────────────────────────────────────────────

test('▲ mehr am Vorfahren-Rand: 2 Generationen mehr über genau diesem Ast; „weniger“ klappt zurück; Kästchen bleibt stehen', { skip: SKIP }, () => lauf({ fixture: true }, async (page) => {
    const graf = fixtureGraf();
    const adresse = page.url();
    const eintraege = await verlaufsLaenge(page);
    assert.deepEqual(await kaesten(page), erwartet(graf, grundzustand()));
    assert.equal(await text(knopf(page, 'm.V.V.V', 'klappen')), '▲ mehr');
    assert.equal(await knopf(page, 'm.M.V.V', 'klappen').count(), 0, 'kein „mehr“, wo oben nichts Sichtbares liegt');

    await betaetige(page, 'm.V.V.V', 'klappen');
    const offen = await kaesten(page);
    assert.deepEqual(offen, erwartet(graf, { offen: new Set(['m.V.V.V']), ehe: {}, eltern: {} }));
    assert.equal(offen['m.V.V.V.V'], 'I10');
    assert.equal(offen['m.V.V.V.V.V'], 'I12');
    assert.equal(offen['m.V.V.V.M.V'], null, 'verborgene Eltern als „nicht sichtbar“');
    assert.equal(offen['m.V.V.V.V.V.V'], undefined, 'genau 2 Generationen');
    assert.equal(await text(knopf(page, 'm.V.V.V', 'klappen')), 'weniger');
    assert.equal(await text(knopf(page, 'm.V.V.V.V.V', 'klappen')), '▲ mehr', 'am neuen Rand wieder „mehr“');

    await betaetige(page, 'm.V.V.V', 'klappen');
    assert.deepEqual(await kaesten(page), erwartet(graf, grundzustand()), 'zurück im Grundzustand');
    assert.equal(page.url(), adresse, 'Adresse unverändert');
    assert.equal(await verlaufsLaenge(page), eintraege, 'kein Eintrag im Verlauf');
}));

test('▼ mehr am Nachkommen-Rand: Partner schon am Rand, 2 Generationen mehr darunter; „weniger“ klappt zurück', { skip: SKIP }, () => lauf({ fixture: true }, async (page) => {
    const graf = fixtureGraf();
    const vorher = await kaesten(page);
    assert.equal(vorher['m.k0.k0'], 'I28');
    assert.equal(vorher['m.k0.k0.p'], 'I30', 'Partner am Rand sichtbar (D16)');
    assert.equal(await text(knopf(page, 'm.k0.k0', 'klappen')), '▼ mehr');

    await betaetige(page, 'm.k0.k0', 'klappen');
    assert.deepEqual(await kaesten(page), erwartet(graf, { offen: new Set(['m.k0.k0']), ehe: {}, eltern: {} }));
    assert.equal((await kaesten(page))['m.k0.k0.k0'], 'I31');
    assert.equal(await text(knopf(page, 'm.k0.k0', 'klappen')), 'weniger');

    await betaetige(page, 'm.k0.k0', 'klappen');
    assert.deepEqual(await kaesten(page), vorher);
}));

test('Mit Bewegung: Aufklappen gleitet (Geist-Ebene), danach steht das Kästchen an derselben Stelle', { skip: SKIP }, () => lauf({ fixture: true, bewegung: true }, async (page) => {
    await page.evaluate(() => {
        window.__geister = 0;
        new MutationObserver((liste) => {
            for (const m of liste) for (const n of m.addedNodes) if (n.classList?.contains('baum-geist')) window.__geister++;
        }).observe(document.querySelector('#baum'), { childList: true, subtree: true });
    });
    assert.notEqual(await page.$eval('#baum button.kasten', (k) => getComputedStyle(k).transitionDuration), '0s');
    await betaetige(page, 'm.V.V.V', 'klappen');
    assert.ok(await page.evaluate(() => window.__geister) >= 1, 'Geist-Ebene beim Gleiten');
    assert.equal(await page.$$eval('#baum .baum-geist', (g) => g.length), 0, 'danach kein Geist mehr');
}));

// ── Umschalter ───────────────────────────────────────────────────────────────

test('Ehe-Umschalter am Nachkommen: nur sein Ast wechselt, Aufklappungen darin verfallen, andere Äste bleiben', { skip: SKIP }, () => lauf({ fixture: true }, async (page) => {
    await betaetige(page, 'm.V.V.V', 'klappen');
    await betaetige(page, 'm.k0.k0', 'klappen');
    assert.equal((await kaesten(page))['m.k0.k0.k0'], 'I31');
    assert.equal(await text(knopf(page, 'm.k0', 'ehe')), 'Ehe 1 von 2 ⇄');
    const vorher = await kaesten(page);

    await betaetige(page, 'm.k0', 'ehe');
    const nachher = await kaesten(page);
    assert.equal(await text(knopf(page, 'm.k0', 'ehe')), 'Ehe 2 von 2 ⇄', 'zeigt die gewählte Ehe');
    assert.equal(nachher['m.k0.p'], undefined, 'Partnerin der zweiten Ehe verborgen: kein Kästchen');
    assert.equal(nachher['m.k0.k0'], null, 'erstes Kind der zweiten Ehe verborgen');
    assert.equal(nachher['m.k0.k1'], 'I29');
    assert.equal(nachher['m.k0.k0.k0'], undefined, 'Aufklappung im Ast verfallen');
    // Außerhalb des Asts: alles wie vorher, auch die Aufklappung oben.
    const ausserhalb = (k) => Object.fromEntries(Object.entries(k).filter(([key]) => !key.startsWith('m.k0.')));
    assert.deepEqual(ausserhalb(nachher), ausserhalb(vorher));
    assert.equal(nachher['m.V.V.V.V'], 'I10');

    await betaetige(page, 'm.k0', 'ehe');
    assert.equal((await kaesten(page))['m.k0.k0'], 'I28');
    assert.equal((await kaesten(page))['m.k0.k0.k0'], undefined, 'nach dem Zurückschalten wieder zugeklappt');
    assert.equal(await text(knopf(page, 'm.k0.k0', 'klappen')), '▼ mehr');
}));

test('Eltern-Umschalter am Vorfahren: „⇄ Adoptiveltern“ ersetzt nur seinen Ast darüber', { skip: SKIP }, () => lauf({ fixture: true }, async (page) => {
    await betaetige(page, 'm.V.V.V', 'klappen');
    assert.equal(await text(knopf(page, 'm.V', 'eltern')), '⇄ Adoptiveltern');
    const vorher = await kaesten(page);

    await betaetige(page, 'm.V', 'eltern');
    const nachher = await kaesten(page);
    assert.equal(nachher['m.V.V'], 'I21');
    assert.equal(nachher['m.V.M'], 'I22');
    assert.equal(nachher['m.V.V.V'], undefined, 'Adoptiveltern ohne eigene Eltern');
    assert.equal(nachher['m.V.V.V.V'], undefined, 'Aufklappung im Ast verfallen');
    assert.equal(await text(knopf(page, 'm.V', 'eltern')), '⇄ Leibliche Eltern');
    const ausserhalb = (k) => Object.fromEntries(Object.entries(k).filter(([key]) => !key.startsWith('m.V.')));
    assert.deepEqual(ausserhalb(nachher), ausserhalb(vorher), 'Mutter-Seite und Nachkommen unverändert');

    await betaetige(page, 'm.V', 'eltern');
    assert.equal((await kaesten(page))['m.V.V.V'], 'I7');
    assert.equal(await text(knopf(page, 'm.V.V.V', 'klappen')), '▲ mehr', 'wieder zugeklappt');
}));

test('Umschalter an der Mitte: Ehe wechselt nur die Nachkommen, Elternfamilie nur die Vorfahren', { skip: SKIP }, () => lauf({ fixture: true }, async (page) => {
    await betaetige(page, 'm.V.V.V', 'klappen');
    await betaetige(page, 'm', 'ehe');
    let k = await kaesten(page);
    assert.equal(k['m.p'], 'I3');
    assert.equal(k['m.k0'], 'I25');
    assert.equal(k['m.V.V.V.V'], 'I10', 'Aufklappung oben bleibt');

    await betaetige(page, 'm', 'eltern');
    k = await kaesten(page);
    assert.equal(k['m.V'], 'I20');
    assert.equal(k['m.M'], null, 'verborgene Adoptivmutter');
    assert.equal(k['m.p'], 'I3', 'gewählte Ehe bleibt');
}));

// ── Lebensweg ────────────────────────────────────────────────────────────────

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

test('Klick auf ein Kästchen öffnet den Lebensweg dieser Person; Schließen gibt den Fokus ans Kästchen zurück', { skip: SKIP }, () => lauf({}, async (page) => {
    const kasten = page.locator(`${AKTUELL} > button.kasten[data-key="m.V"], ${AKTUELL} > button.kasten[data-key="m.M"]`).first();
    const key = await kasten.getAttribute('data-key');
    const name = await text(kasten.locator('.kasten-name'));
    await kasten.click();
    await page.waitForSelector('.leben .leben-name');
    assert.equal(await page.textContent('.leben .leben-name'), name);
    assert.equal(await page.$eval('#baum', (b) => b.inert), true, 'Baum samt Kopf gesperrt');
    assert.equal(await page.locator('.leben .weiterbummeln:not(.im-baum-zeigen)').isVisible(), true, '„Zur Mitte machen“');
    assert.equal(await page.locator('.leben .im-baum-zeigen').isVisible(), true, '„Im Baum zeigen“ (Person ist im Baum)');

    await page.click('.leben .leben-schliessen');
    await page.waitForFunction(() => !document.querySelector('.leben'));
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.key), key, 'Fokus zurück am Kästchen');
    assert.equal(await page.$eval('#baum', (b) => b.inert), false);

    // Auch die Mitte öffnet ihren Lebensweg.
    await page.click(`${AKTUELL} > button.kasten.mitte`);
    await page.waitForSelector('.leben .leben-name');
    assert.equal(await page.locator('.leben .weiterbummeln:not(.im-baum-zeigen)').isVisible(), false, 'an der Mitte kein „Zur Mitte machen“');
}));

// ── Andere Mitte (★) und „Nach Hause“ ────────────────────────────────────────

const mitteXref = (page) => page.$eval(`${AKTUELL} > .kasten.mitte`, (k) => k.dataset.xref);
const STERN = `${AKTUELL} > .baum-stern`;

test('★ an jedem sichtbaren Kästchen außer der Mitte; Klick lädt den Baum mit dieser Person als Mitte, „Nach Hause“ führt zu dir', { skip: SKIP }, () => lauf({}, async (page) => {
    assert.equal(await page.locator('#baum .baum-heim').count(), 0, 'kein „Nach Hause“, solange du die Mitte bist');
    const sichtbar = await page.$$eval(`${AKTUELL} > button.kasten:not(.mitte)`, (k) => k.map((x) => x.dataset.key).sort());
    const sterne = await page.$$eval(STERN, (s) => s.map((x) => x.dataset.key).sort());
    assert.deepEqual(sterne, sichtbar, 'ein Stern je sichtbarem Kästchen außer der Mitte');
    assert.equal(await page.locator(`${AKTUELL} > .kasten.verborgen + .baum-stern`).count(), 0, 'kein Stern an „nicht sichtbar“');

    const vater = await page.$eval(`${AKTUELL} > .kasten[data-key="m.V"]`, (k) => k.dataset.xref);
    const stern = page.locator(`${STERN}[data-key="m.V"]`);
    assert.match(await stern.getAttribute('aria-label'), /zur Mitte machen/);
    const box = await stern.boundingBox();
    assert.ok(box.width >= 24 && box.height >= 24, `Stern treffbar (${box.width} × ${box.height})`);
    await Promise.all([page.waitForURL(/mitte=/), stern.click()]);
    await page.waitForSelector('#baum .kasten.mitte');
    assert.equal(await mitteXref(page), vater, 'neue Mitte');
    assert.equal(await page.locator(`${AKTUELL} > .kasten[data-xref="${ICH}"]`).count() >= 1, true, 'die bisherige Mitte (du) ist aufgeklappt zu sehen');
    assert.equal(await page.textContent('#baum .baum-meldung'), '', 'kein Hinweis');
    assert.ok(page.url().includes(`mitte=${vater}`), 'Mitte steht in der Adresse');
    assert.match(await page.getAttribute('#baum .baum-strasse', 'href'), new RegExp(`start=${vater}`), '„In der Straße zeigen“ nimmt die Mitte mit');

    const heim = page.locator('#baum .baum-heim');
    assert.equal(await heim.isVisible(), true, '„Nach Hause“ sichtbar');
    await Promise.all([page.waitForURL((u) => !/mitte=/.test(u.href)), heim.click()]);
    await page.waitForSelector('#baum .kasten.mitte');
    assert.equal(await mitteXref(page), ICH, 'zurück bei dir');
    assert.doesNotMatch(await page.getAttribute('#baum .baum-strasse', 'href'), /start=/, 'Straße ohne start');

    await page.goBack();
    await page.waitForSelector('#baum .kasten.mitte');
    assert.equal(await mitteXref(page), vater, 'Zurück im Browser: wieder die gewählte Mitte');
}));

test('Neuzeichnen (Schriftstufe) mit Fokus auf einem Stern: der Fokus bleibt am Stern desselben Kästchens', { skip: SKIP }, () => lauf({}, async (page) => {
    await page.focus(`${STERN}[data-key="m.V"]`);
    await page.evaluate(() => { window.__alt = document.activeElement; });
    await schriftStufe(page, '125');
    assert.equal(await page.evaluate(() => window.__alt.isConnected), false, 'der Stern wurde ersetzt');
    const fokus = await page.evaluate(() => ({ klasse: document.activeElement?.className, key: document.activeElement?.dataset.key }));
    assert.deepEqual(fokus, { klasse: 'baum-stern', key: 'm.V' });
}));

test('Lebensweg im Baum: „★ Zur Mitte machen“ lädt den Baum mit dieser Person als Mitte', { skip: SKIP }, () => lauf({}, async (page) => {
    const vater = await page.$eval(`${AKTUELL} > .kasten[data-key="m.V"]`, (k) => k.dataset.xref);
    await page.click(`${AKTUELL} > button.kasten[data-key="m.V"]`);
    await page.waitForSelector('.leben .leben-name');
    await Promise.all([page.waitForURL(/mitte=/), page.click('.leben .weiterbummeln:not(.im-baum-zeigen)')]);
    await page.waitForSelector('#baum .kasten.mitte');
    assert.equal(await mitteXref(page), vater);
    assert.equal(await page.locator(`${AKTUELL} > .kasten[data-xref="${ICH}"]`).count() >= 1, true, 'die bisherige Mitte ist zu sehen');
}));

test('Andere Mitte: „Im Baum zeigen“ an einer Person nur aus deinem Baum öffnet deinen Baum bei ihr', { skip: SKIP || (!baum?.MUTTER_ELTERNFAMILIE && 'baum.sh ohne MUTTER_ELTERNFAMILIE') }, () => lauf({}, async (page) => {
    const graf = await grafDerSeite(page);
    const vater = graf.familien[baum.ELTERNFAMILIE].V;
    const opa = graf.familien[baum.MUTTER_ELTERNFAMILIE].V;
    const opaName = graf.personen[opa].card.name;
    await page.goto(url('/tree/tree1/schaufenster/baum') + `&mitte=${vater}&von=${ICH}`);
    await page.waitForSelector('#baum .kasten.mitte');
    assert.equal(await page.locator(`${AKTUELL} > .kasten[data-xref="${opa}"]`).count(), 0, 'Vorbedingung: Opa nicht im Baum des Vaters');
    await page.click(`${AKTUELL} > button.kasten[data-key="m.p"]`);
    await page.waitForSelector('.leben .dia-punkt');
    await klickeVerweis(page, opaName.split(' ')[0]);
    await page.waitForFunction((n) => document.querySelector('.leben .leben-name')?.textContent === n, opaName);
    await Promise.all([page.waitForURL((u) => u.href.includes(`person=${opa}`) && !u.href.includes('mitte=')), page.click('.leben .im-baum-zeigen')]);
    await page.waitForSelector(`${AKTUELL} > .kasten.ziel[data-xref="${opa}"]`);
    assert.equal(await mitteXref(page), ICH, 'dein Baum');
    assert.equal(await page.textContent('#baum .baum-meldung'), '');
}));

test('?von= außerhalb des Baums der Mitte: still Grundzustand, kein Hinweis', { skip: SKIP }, () => lauf({ fixture: true, von: 'I999999999' }, async (page) => {
    assert.deepEqual(await kaesten(page), erwartet(fixtureGraf(), grundzustand()));
    assert.equal(await page.textContent('#baum .baum-meldung'), '');
}));

test('?mitte= unbekannt: dein Baum mit Hinweis, kein „Nach Hause“', { skip: SKIP }, () => lauf({ mitte: 'I999999999' }, async (page) => {
    assert.equal(await mitteXref(page), ICH);
    assert.equal(await page.textContent('#baum .baum-meldung'), 'Diese Person ist für dich nicht sichtbar. Du siehst deine eigene Familie.');
    assert.equal(await page.locator('#baum .baum-heim').count(), 0);
}));

test('Lebensweg: Verweis bleibt im Lebensweg, „Im Baum zeigen“ hebt die Person im Baum hervor und schiebt sie ins Bild', { skip: SKIP }, () => lauf({}, async (page) => {
    const kind = baum.KIND;
    const kindName = await page.$eval(`${AKTUELL} > button.kasten[data-xref="${kind}"] .kasten-name`, (n) => n.textContent);
    const adresse = page.url();
    const eintraege = await verlaufsLaenge(page);
    // Die Mitte an den unteren Rand schieben: das Kind (eine Reihe tiefer) liegt dann außerhalb, „ins Bild“ hat zu tun.
    const f = await page.$eval('#baum .baum-flaeche', (e) => e.getBoundingClientRect().toJSON());
    const mitteUnten = await page.$eval(`${AKTUELL} > .kasten.mitte`, (k) => k.getBoundingClientRect().bottom);
    await ziehe(page, 0, f.bottom - 5 - mitteUnten);
    assert.equal(await imBild(page, `${AKTUELL} > .kasten[data-xref="${kind}"]`), false, 'Kind zunächst außerhalb');

    await page.click(`${AKTUELL} > button.kasten.mitte`);
    await page.waitForSelector('.leben .dia-punkt');
    await klickeVerweis(page, kindName);
    await page.waitForFunction((n) => document.querySelector('.leben .leben-name')?.textContent === n, kindName);
    assert.equal(await page.locator('.leben').count(), 1, 'Lebensweg bleibt offen');
    await page.click('.leben .im-baum-zeigen');
    await page.waitForFunction(() => !document.querySelector('.leben'));
    await page.waitForSelector(`${AKTUELL} > .kasten.ziel[data-xref="${kind}"]`);
    await page.waitForTimeout(500);
    assert.equal(await imBild(page, `${AKTUELL} > .kasten.ziel`), true, 'Ziel im Bild');
    assert.equal(await page.$$eval(`${AKTUELL} > .kasten.ziel`, (k) => k.length), 1, 'genau ein Ziel');
    assert.equal(await page.textContent('#baum .baum-meldung'), '');
    assert.equal(page.url(), adresse, 'Adresse unverändert');
    assert.equal(await verlaufsLaenge(page), eintraege, 'kein Eintrag im Verlauf');
}));

// ── ?person= ─────────────────────────────────────────────────────────────────

test('?person= mit einem fernen Vorfahren: Pfad aufgeklappt, Ziel markiert und im Bild', { skip: SKIP }, async () => {
    // Ziel aus dem echten Graphen: der Vorfahr mit dem längsten Pfad (mindestens 4 Generationen, also aufgeklappt).
    let ziel;
    let graf;
    await lauf({}, async (page) => {
        graf = await grafDerSeite(page);
        const pfade = Object.keys(graf.personen).map((x) => [x, pfad(graf, x)]).filter(([, p]) => /^m(\.[VM])+$/.test(p.ziel));
        pfade.sort((a, b) => b[1].ziel.length - a[1].ziel.length);
        ziel = pfade[0];
    });
    assert.ok(ziel[1].ziel.split('.').length >= 5, `ferner Vorfahr (${ziel[1].ziel})`);

    await lauf({ person: ziel[0] }, async (page) => {
        assert.deepEqual(await kaesten(page), erwartet(graf, ziel[1].zustand), 'Kästchen wie pfad()');
        assert.equal(await page.$eval(`${AKTUELL} > .kasten.ziel`, (k) => k.dataset.key), ziel[1].ziel);
        assert.equal(await page.$eval(`${AKTUELL} > .kasten.ziel`, (k) => k.dataset.xref), ziel[0]);
        assert.equal(await imBild(page, `${AKTUELL} > .kasten.ziel`), true, 'Ziel im Bild');
        assert.equal(await page.textContent('#baum .baum-meldung'), '', 'keine Meldung');
        assert.equal(await page.$eval('#baum .kasten.mitte', (k) => k.dataset.xref), ICH, 'Mitte bleibt du');
    });
});

test('?person= mit einem Urenkel (erfunden): Nachkommen-Pfad aufgeklappt, Ziel markiert und im Bild', { skip: SKIP }, () => lauf({ fixture: true, person: 'I31' }, async (page) => {
    assert.equal(await page.$eval(`${AKTUELL} > .kasten.ziel`, (k) => k.dataset.key), 'm.k0.k0.k0');
    assert.equal(await imBild(page, `${AKTUELL} > .kasten.ziel`), true);
    assert.equal(await text(knopf(page, 'm.k0.k0', 'klappen')), 'weniger');
}));

for (const [name, person] of [
    ['unbekannte Kennung', 'I999999999'],
    ['ungültige Kennung', 'keine kennung!'],
    ['sichtbare, aber nicht erreichbare Person', baum?.NICHT_ERREICHBAR],
]) {
    test(`?person= mit ${name}: Grundzustand mit dem festen Hinweis`, { skip: SKIP || (!person && 'baum.sh ohne NICHT_ERREICHBAR') }, () => lauf({ person }, async (page) => {
        assert.equal(await page.textContent('#baum .baum-meldung'), MELDUNG);
        assert.equal(await page.getAttribute('#baum .baum-meldung', 'role'), 'status');
        assert.deepEqual(await kaesten(page), erwartet(await grafDerSeite(page), grundzustand()));
        assert.equal(await page.locator('#baum .kasten.ziel').count(), 0, 'nichts hervorgehoben');
        assert.equal(await page.$eval('#baum .kasten.mitte', (k) => k.dataset.xref), ICH);
    }));
}

test('Neuladen zeigt den Grundzustand (Aufklappen und Umschalten werden nicht gemerkt)', { skip: SKIP }, () => lauf({ fixture: true }, async (page) => {
    const grund = await kaesten(page);
    await betaetige(page, 'm.V.V.V', 'klappen');
    await betaetige(page, 'm.k0', 'ehe');
    assert.notDeepEqual(await kaesten(page), grund);
    await page.reload();
    await page.waitForSelector('#baum .kasten.mitte');
    assert.deepEqual(await kaesten(page), grund);
}));

test('Zurück verlässt die Baum-Seite, statt Aufklappschritte zurückzunehmen', { skip: SKIP }, () => lauf({ fixture: true }, async (page) => {
    const baumAdresse = page.url();
    await betaetige(page, 'm.V.V.V', 'klappen');
    await betaetige(page, 'm.k0', 'ehe');
    await page.goBack();
    await page.waitForFunction((a) => location.href !== a, baumAdresse);
    assert.equal(await page.locator('#baum').count(), 0, 'nicht mehr auf der Baum-Seite');
    assert.match(decodeURIComponent(page.url()), /schaufenster/, 'zurück auf der Seite davor');
}));

// ── Hinweis zu einem unbekannten ?person= ────────────────────────────────────

// Der erste Knopf ist immer „mehr“ oder ein Umschalter („weniger“ gibt es erst danach).
for (const [name, key, aktion] of [['▲ mehr', 'm.V.V.V', 'klappen'], ['Ehe-Umschalter', 'm.k0', 'ehe'], ['Eltern-Umschalter', 'm', 'eltern']]) {
    test(`Hinweis zu unbekanntem ?person= steht beim Laden und verschwindet beim ersten Knopf (${name})`, { skip: SKIP }, () => lauf({ fixture: true, person: 'I999999999' }, async (page) => {
        assert.equal(await page.textContent('#baum .baum-meldung'), MELDUNG);
        await betaetige(page, key, aktion);
        assert.equal(await page.textContent('#baum .baum-meldung'), '');
    }));
}

test('Hinweis zu unbekanntem ?person= verschwindet bei erfolgreichem „Im Baum zeigen“', { skip: SKIP }, () => lauf({ person: 'I999999999' }, async (page) => {
    assert.equal(await page.textContent('#baum .baum-meldung'), MELDUNG);
    await page.locator(`${AKTUELL} > button.kasten[data-key="m.V"], ${AKTUELL} > button.kasten[data-key="m.M"]`).first().click();
    await page.waitForSelector('.leben .im-baum-zeigen');
    await page.click('.leben .im-baum-zeigen');
    await page.waitForFunction(() => !document.querySelector('.leben'));
    await page.waitForSelector(`${AKTUELL} > .kasten.ziel`);
    assert.equal(await page.textContent('#baum .baum-meldung'), '');
}));

// ── Telefon, Verschieben, Zoomen ─────────────────────────────────────────────

/** Überlappungen und abgeschnittener Inhalt unter allen Kästchen und Knöpfen am Kästchen. */
function layoutBefund(page) {
    return page.$$eval(`${AKTUELL} > .kasten, ${AKTUELL} .schalter`, (elemente) => {
        const r = elemente.map((e) => ({
            name: e.matches('.schalter') ? `${e.dataset.key}:${e.dataset.aktion}` : e.dataset.key,
            ...e.getBoundingClientRect().toJSON(),
            abgeschnitten: e.scrollHeight > e.clientHeight + 1 || (e.matches('.schalter') && e.scrollWidth > e.clientWidth + 1),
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

/** Stellt die Schriftstufe des Ansicht-Menüs ein und wartet, bis der Baum neu gemessen und angeordnet ist. */
async function schriftStufe(page, schrift) {
    await page.evaluate((x) => document.documentElement.setAttribute('data-schrift', x), schrift);
    await page.waitForFunction((x) => {
        const probe = document.querySelector('#baum .kasten.baum-probe').getBoundingClientRect().height;
        return document.documentElement.dataset.schrift === x && Math.abs(parseFloat(document.querySelector('#baum .baum-ebene').style.getPropertyValue('--kasten-h')) - probe) <= 1;
    }, schrift);
}

/**
 * Zieht die Fläche um (dx, dy) Pixel, in Schritten, die im Fenster bleiben. Jeder Zug beginnt nahe einer Ecke der Fläche
 * (dort liegt kein Knopf; die Zoom-Knöpfe stehen unten rechts außen) und wird wie mit dem Finger per Zeiger gezogen.
 */
async function ziehe(page, dx, dy) {
    const f = await page.$eval('#baum .baum-flaeche', (e) => e.getBoundingClientRect().toJSON());
    const grenze = (wert, max) => Math.max(-max, Math.min(max, wert));
    while (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        const sx = grenze(dx, f.width - 120);
        const sy = grenze(dy, f.height - 20);
        const start = [sx >= 0 ? f.left + 5 : f.right - 100, sy >= 0 ? f.top + 5 : f.bottom - 5];
        await page.mouse.move(...start);
        await page.mouse.down();
        await page.mouse.move(start[0] + sx, start[1] + sy, { steps: 6 });
        await page.mouse.up();
        dx -= sx;
        dy -= sy;
    }
}

/** Zieht die Fläche so, dass das Element in die Mitte der Fläche kommt. */
async function ziehZurMitte(page, selektor) {
    const [ex, ey] = await page.$eval(selektor, (e) => {
        const r = e.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
    });
    const f = await page.$eval('#baum .baum-flaeche', (e) => e.getBoundingClientRect().toJSON());
    await ziehe(page, f.left + f.width / 2 - ex, f.top + f.height / 2 - ey);
}

test('Kästchen und Knöpfe überlappen und kürzen nichts, bei Schrift 100 % und 200 %', { skip: SKIP }, () => lauf({ fixture: true }, async (page) => {
    await betaetige(page, 'm.V.V.V', 'klappen');
    await betaetige(page, 'm.k0.k0', 'klappen');
    for (const schrift of ['100', '200']) {
        await schriftStufe(page, schrift);
        const befund = await layoutBefund(page);
        assert.deepEqual(befund.ueberlappt, [], `keine Überlappung bei ${schrift} %`);
        assert.deepEqual(befund.abgeschnitten, [], `nichts abgeschnitten bei ${schrift} %`);
    }
}));

/**
 * Graph, in dem zwei benachbarte Vorfahren (Vater und Mutter von m.V.V, am Rand) je zwei Elternfamilien haben: über beiden
 * Kästchen sitzen „▲ mehr“ bzw. „weniger“ und ein Umschalter „⇄ Adoptiveltern“, zusammen breiter als ein Kästchen.
 */
function graphMitZweiUmschaltern() {
    const graf = fixtureGraf();
    const person = (xref) => ({
        card: { ...graf.personen.I10.card, xref, name: `Vorfahr ${xref}` },
        elternfamilien: [], elternVerborgen: false, ehen: [],
    });
    const familie = (id, v, m) => {
        for (const x of [v, m]) graf.personen[x] = person(x);
        graf.familien[id] = { V: v, M: m, kinder: [] };
    };
    familie('F60', 'I40', 'I41');
    familie('F61', 'I42', 'I43');
    familie('F62', 'I44', 'I45');
    graf.personen.I7.elternfamilien.push({ family: 'F60', label: 'Adoptiveltern' });
    graf.personen.I9.elternfamilien.push({ family: 'F61', label: 'Leibliche Eltern' }, { family: 'F62', label: 'Adoptiveltern' });

    return JSON.stringify({ graf });
}

/** Knopfgruppen, in denen ein Knopf unter dem anderen steht (umgebrochen). */
const umgebrocheneGruppen = (page) => page.$$eval(`${AKTUELL} > .baum-schalter`, (g) => g.filter((x) => x.lastElementChild.offsetTop > x.firstElementChild.offsetTop).length);

for (const [name, optionen] of [['Desktop', {}], ['Telefon (44 px)', { breite: 390, hoehe: 844, touch: true }]]) {
    test(`Knopfgruppen benachbarter Kästchen überlappen sich nicht und nicht die Kästchen (zwei Umschalter, ${name})`, { skip: SKIP }, () => lauf({ fixture: graphMitZweiUmschaltern(), ...optionen }, async (page) => {
        const pruefe = async (wo) => {
            const befund = await layoutBefund(page);
            assert.deepEqual(befund.ueberlappt, [], `keine Überlappung ${wo}`);
            assert.deepEqual(befund.abgeschnitten, [], `nichts abgeschnitten ${wo}`);
            // Jede Gruppe ist höchstens so breit wie Kästchen + Paarabstand − 2 px (Werte wie in messen(), ohne Zoom: offsetWidth).
            const zuBreit = await page.$$eval(`${AKTUELL} > .baum-schalter`, (gruppen) => {
                const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
                const hoechst = Math.ceil(document.querySelector('#baum .kasten.baum-probe').getBoundingClientRect().width) + Math.round(rem * 0.75) - 2;
                return gruppen.filter((g) => g.offsetWidth > hoechst + 0.5).map((g) => `${g.dataset.key} (${g.offsetWidth} > ${hoechst})`);
            });
            assert.deepEqual(zuBreit, [], `Gruppen nicht breiter als Kästchen + Paarabstand ${wo}`);
            if (optionen.touch) {
                const klein = await page.$$eval(`${AKTUELL} .schalter`, (k) => k.filter((x) => x.offsetWidth < 44 || x.offsetHeight < 44).map((x) => `${x.dataset.key}:${x.dataset.aktion}`));
                assert.deepEqual(klein, [], `alle Knöpfe mindestens 44 × 44 px ${wo}`);
            }
        };
        assert.equal(await text(knopf(page, 'm.V.V.V', 'eltern')), '⇄ Adoptiveltern');
        assert.equal(await text(knopf(page, 'm.V.V.M', 'eltern')), '⇄ Adoptiveltern');
        assert.ok(await umgebrocheneGruppen(page) >= 2, 'beide Gruppen sind umgebrochen (nicht leer geprüft)');
        await pruefe('im Grundzustand');

        await betaetige(page, 'm.V.V.V', 'klappen');
        await betaetige(page, 'm.V.V.M', 'klappen');
        assert.equal(await text(knopf(page, 'm.V.V.V', 'klappen')), 'weniger');
        assert.equal(await text(knopf(page, 'm.V.V.M', 'klappen')), 'weniger');
        assert.ok(await umgebrocheneGruppen(page) >= 2, 'weniger + Umschalter sind umgebrochen');
        await pruefe('mit „weniger“ und Umschalter');

        // Tasten und Fokus bleiben benutzbar: die umgebrochenen Knöpfe liegen ganz im Bild der Fläche, wenn man sie hinzieht.
        await ziehZurMitte(page, `${AKTUELL} > .baum-schalter > .schalter[data-key="m.V.V.M"][data-aktion="eltern"]`);
        assert.equal(await imBild(page, `${AKTUELL} > .baum-schalter > .schalter[data-key="m.V.V.M"][data-aktion="eltern"]`), true);
        await schriftStufe(page, '200');
        await pruefe('bei Schrift 200 %');
    }));
}

/** Wie die Fixture, aber nur der Vorfahr I12 (erst nach dem Aufklappen von m.V.V.V sichtbar, dann am neuen Rand) hat einen zweiten, langen Umschalter. */
function graphMitSpaeterBreiterGruppe() {
    const graf = fixtureGraf();
    const person = (xref) => ({ card: { ...graf.personen.I10.card, xref, name: `Vorfahr ${xref}` }, elternfamilien: [], elternVerborgen: false, ehen: [] });
    graf.personen.I40 = person('I40');
    graf.personen.I41 = person('I41');
    graf.familien.F63 = { V: 'I40', M: 'I41', kinder: [] };
    graf.personen.I12.elternfamilien.push({ family: 'F63', label: 'Adoptiveltern' });

    return JSON.stringify({ graf });
}

test('Reihenabstand hängt nicht vom gezeichneten Zustand ab: ein Klick, der eine Knopfgruppe erst breit macht, verschiebt keine Reihe und nicht die Mitte', { skip: SKIP }, () => lauf({ fixture: graphMitSpaeterBreiterGruppe() }, async (page) => {
    // Lage der Mitte relativ zum betätigten Kästchen (das bleibt stehen) und die Abstände der Reihen: beides darf ein Klick nicht ändern.
    const mass = async (key) => {
        const [mx, my] = await lage(page, 'm');
        const [kx, ky] = await lage(page, key);
        return {
            mitte: [mx - kx, my - ky],
            eltern: (await lage(page, 'm.V'))[1] - my,
            grosseltern: (await lage(page, 'm.V.V'))[1] - (await lage(page, 'm.V'))[1],
            kinder: (await lage(page, 'm.k0'))[1] - my,
        };
    };
    // `waagerecht: false`: nur die Höhe prüfen (ein Ehe-Wechsel ordnet die Nachkommen seitlich neu an).
    const klick = async (key, aktion, wo, { waagerecht = true } = {}) => {
        const vorher = await mass(key);
        await betaetige(page, key, aktion);
        const nachher = await mass(key);
        assert.ok((!waagerecht || Math.abs(vorher.mitte[0] - nachher.mitte[0]) <= 2) && Math.abs(vorher.mitte[1] - nachher.mitte[1]) <= 2,
            `Mitte bleibt stehen ${wo} (${vorher.mitte} → ${nachher.mitte})`);
        for (const k of ['eltern', 'grosseltern', 'kinder']) {
            assert.ok(Math.abs(vorher[k] - nachher[k]) <= 1, `Reihenabstand ${k} unverändert ${wo} (${vorher[k]} → ${nachher[k]})`);
        }
    };
    assert.equal(await umgebrocheneGruppen(page), 0, 'zu Beginn bricht keine Gruppe um (sonst wäre der Test leer)');

    // Der Klick macht „▲ mehr“ + „⇄ Adoptiveltern“ an I12 sichtbar: jetzt bricht eine Gruppe um.
    await klick('m.V.V.V', 'klappen', 'nach dem Aufklappen');
    assert.ok(await umgebrocheneGruppen(page) >= 1, 'nach dem Klick bricht die Gruppe an I12 um');

    // Zuklappen: die breite Gruppe verschwindet wieder; ebenso beim Umschalten einer Ehe (die Bezeichnung wechselt).
    await klick('m.V.V.V', 'klappen', 'nach dem Zuklappen');
    assert.equal(await umgebrocheneGruppen(page), 0);
    await klick('m.k0', 'ehe', 'nach dem Umschalten der Ehe', { waagerecht: false });
}));

test('Lebensweg offen und Baum zeichnet neu (Schriftstufe): Schließen gibt den Fokus dem neuen Kästchen derselben Person', { skip: SKIP }, () => lauf({}, async (page) => {
    const kasten = page.locator(`${AKTUELL} > button.kasten[data-key="m.V"], ${AKTUELL} > button.kasten[data-key="m.M"]`).first();
    const key = await kasten.getAttribute('data-key');
    const xref = await kasten.getAttribute('data-xref');
    await kasten.click();
    await page.waitForSelector('.leben .leben-name');
    await page.evaluate((k) => { window.__alt = document.querySelector(`#baum .baum-kaesten > .kasten[data-key="${k}"]`); }, key);
    // Wie im Ansicht-Menü des Lebenswegs: größere Schrift misst den Baum neu und ersetzt alle Kästchen.
    await schriftStufe(page, '200');
    assert.equal(await page.evaluate(() => window.__alt.isConnected), false, 'das angeklickte Kästchen wurde ersetzt');
    assert.equal(await page.locator('.leben').count(), 1, 'Lebensweg bleibt offen');

    await page.click('.leben .leben-schliessen');
    await page.waitForFunction(() => !document.querySelector('.leben'));
    const fokus = await page.evaluate(() => ({ key: document.activeElement?.dataset.key, xref: document.activeElement?.dataset.xref, imBaum: !!document.activeElement?.closest('#baum .baum-ebene > .baum-kaesten'), verbunden: document.activeElement?.isConnected }));
    assert.deepEqual(fokus, { key, xref, imBaum: true, verbunden: true }, 'Fokus am neuen Kästchen derselben Person');
}));

test('Telefonbreite: Knöpfe mindestens 44 × 44 px und mit dem Finger treffbar, Verschieben und Zoomen intakt', { skip: SKIP }, () => lauf({ fixture: true, breite: 390, hoehe: 844, touch: true }, async (page) => {
    const masse = await page.$$eval(`${AKTUELL} .schalter`, (k) => k.map((x) => x.getBoundingClientRect()).map((r) => [r.width, r.height]));
    assert.ok(masse.length >= 4, 'Knöpfe vorhanden');
    assert.ok(masse.every(([b, h]) => b >= 44 && h >= 44), `Trefferfläche ≥ 44 px (${JSON.stringify(masse)})`);
    const befund = await layoutBefund(page);
    assert.deepEqual(befund.ueberlappt, [], 'keine Überlappung');

    // Verschieben: den Rand-Vorfahren ins Bild ziehen, dann seinen Knopf antippen.
    const vorher = await page.$eval('#baum .baum-ebene', (e) => e.style.transform);
    await ziehZurMitte(page, `${AKTUELL} .schalter[data-key="m.V.V.V"]`);
    assert.notEqual(await page.$eval('#baum .baum-ebene', (e) => e.style.transform), vorher, 'Fläche verschoben');
    await betaetige(page, 'm.V.V.V', 'klappen', { klick: (k) => k.tap() });
    assert.equal((await kaesten(page))['m.V.V.V.V'], 'I10', 'Antippen klappt auf');

    // Druck auf einen Knopf und Wegziehen verschiebt nicht.
    const k = await knopf(page, 'm.V.V.V', 'klappen').boundingBox();
    const stand = await page.$eval('#baum .baum-ebene', (e) => e.style.transform);
    await page.mouse.move(k.x + k.width / 2, k.y + k.height / 2);
    await page.mouse.down();
    await page.mouse.move(k.x + k.width / 2 + 40, k.y + k.height / 2 + 30, { steps: 5 });
    await page.mouse.up();
    assert.equal(await page.$eval('#baum .baum-ebene', (e) => e.style.transform), stand, 'kein Verschieben vom Knopf aus');

    // Zoomen.
    const z = await skala(page);
    await page.locator('#baum .baum-zoom button[aria-label="Vergrößern"]').tap();
    assert.ok(await skala(page) > z, 'vergrößert');
}));

test('Ziehen um mehr als 8 px verschiebt die Fläche, ohne den Lebensweg zu öffnen', { skip: SKIP }, () => lauf({}, async (page) => {
    const kasten = await page.$(`${AKTUELL} > button.kasten[data-key="m.V"], ${AKTUELL} > button.kasten[data-key="m.M"]`);
    const r = await kasten.boundingBox();
    const vorher = await page.$eval('#baum .baum-ebene', (e) => e.style.transform);
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width / 2 + 40, r.y + r.height / 2 + 30, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.leben').count(), 0, 'kein Lebensweg');
    assert.notEqual(await page.$eval('#baum .baum-ebene', (e) => e.style.transform), vorher, 'Fläche verschoben');
}));

test('Ziehen, das auf einem Porträt beginnt, verschiebt die Fläche (kein natives Bild-Ziehen)', { skip: SKIP }, () => lauf({}, async (page) => {
    const bild = await page.$(`${AKTUELL} > button.kasten[data-key="m"] .portraet img`);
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
    assert.equal(await page.locator('.leben').count(), 0, 'kein Lebensweg');
}));

test('Zoom-Knöpfe: ＋ vergrößert, － verkleinert, ⊙ Mitte stellt die Ausgangsansicht wieder her', { skip: SKIP }, () => lauf({}, async (page) => {
    assert.equal(await skala(page), 1);
    await page.click('#baum .baum-zoom button[aria-label="Vergrößern"]');
    const gross = await skala(page);
    assert.ok(gross > 1, `vergrößert (${gross})`);
    await page.click('#baum .baum-zoom button[aria-label="Vergrößern"]');
    assert.ok(await skala(page) > gross, 'noch größer');
    for (let i = 0; i < 3; i++) await page.click('#baum .baum-zoom button[aria-label="Verkleinern"]');
    assert.ok(await skala(page) < 1, 'kleiner als die Ausgangsgröße');

    const kasten = await page.$(`${AKTUELL} > button.kasten[data-key="m.V"], ${AKTUELL} > button.kasten[data-key="m.M"]`);
    const r = await kasten.boundingBox();
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width / 2 + 90, r.y + r.height / 2 + 60, { steps: 5 });
    await page.mouse.up();
    await page.click('#baum .baum-zoom button[aria-label="Vergrößern"]');
    assert.equal(await page.getByRole('button', { name: '⊙ Mitte' }).textContent(), '⊙ Mitte');
    await page.getByRole('button', { name: '⊙ Mitte' }).click();
    assert.equal(await skala(page), 1);
    const versatz = await mitteVersatz(page);
    assert.ok(Math.abs(versatz[0]) <= 2 && Math.abs(versatz[1]) <= 2, `Mitte wieder zentriert (${versatz})`);
}));

// ── Farbmodi, Bewegung, Tastatur ─────────────────────────────────────────────

test('Hochkontrast: gelbe Ränder auf Schwarz, weiße Zweige, Knöpfe schwarz mit gelber Schrift', { skip: SKIP }, () => lauf({ fixture: true, person: 'I14' }, async (page) => {
    await page.evaluate(() => document.documentElement.setAttribute('data-kontrast', 'an'));
    await page.waitForFunction(() => document.documentElement.hasAttribute('data-kontrast-aktiv'));
    const stil = await page.$eval(`${AKTUELL} > button.kasten:not(.mitte):not(.ziel)`, (k) => {
        const c = getComputedStyle(k);
        return { rand: c.borderTopColor, flaeche: c.backgroundColor };
    });
    assert.deepEqual(stil, { rand: 'rgb(255, 255, 0)', flaeche: 'rgb(0, 0, 0)' });
    assert.equal(await page.$eval('#baum .baum-linien path', (p) => getComputedStyle(p).stroke), 'rgb(255, 255, 255)', 'Zweige weiß');
    const schalter = await page.$eval(`${AKTUELL} .schalter`, (b) => [getComputedStyle(b).backgroundColor, getComputedStyle(b).color]);
    assert.deepEqual(schalter, ['rgb(0, 0, 0)', 'rgb(255, 255, 0)']);
    assert.equal(await page.$eval(`${AKTUELL} > .kasten.ziel`, (k) => getComputedStyle(k).borderTopColor), 'rgb(255, 255, 255)', 'Ziel weiß umrandet');
    for (const schrift of ['100', '200']) {
        await schriftStufe(page, schrift);
        const befund = await layoutBefund(page);
        assert.deepEqual(befund.ueberlappt, [], `keine Überlappung im Hochkontrast bei ${schrift} %`);
        assert.deepEqual(befund.abgeschnitten, [], `nichts abgeschnitten im Hochkontrast bei ${schrift} %`);
    }
}));

test('prefers-reduced-motion: Aufklappen ohne Geist-Ebene, Zoom ohne Gleiten', { skip: SKIP }, () => lauf({ fixture: true }, async (page) => {
    await page.evaluate(() => {
        window.__geister = 0;
        new MutationObserver((liste) => {
            for (const m of liste) for (const n of m.addedNodes) if (n.classList?.contains('baum-geist')) window.__geister++;
        }).observe(document.querySelector('#baum'), { childList: true, subtree: true });
    });
    assert.equal(await page.$eval('#baum button.kasten', (k) => getComputedStyle(k).transitionDuration), '0s', 'keine Hover-Überblendung');
    await page.click('#baum .baum-zoom button[aria-label="Vergrößern"]');
    assert.equal(await page.$eval('#baum .baum-ebene', (e) => e.classList.contains('weich')), false, 'Zoom springt statt zu gleiten');
    await betaetige(page, 'm.V.V.V', 'klappen');
    assert.equal(await page.evaluate(() => window.__geister), 0, 'nie eine Geist-Ebene');
}));

test('Tastatur: Tab-Reihenfolge nach tabFolge, Stern und Knöpfe direkt nach ihrem Kästchen; Enter klappt auf, Fokus bleibt am Knopf', { skip: SKIP }, () => lauf({ fixture: true }, async (page) => {
    const knoten = baue(fixtureGraf(), grundzustand()).knoten;
    const sichtbar = new Set(knoten.filter((k) => k.xref).map((k) => k.key));
    // Stern (aktion „mitte“) und Knöpfe in DOM-Reihenfolge: erst der Stern, dann die Knöpfe.
    const knoepfe = await page.$$eval(`${AKTUELL} :is(.baum-stern, .schalter)`, (b) => b.map((x) => `${x.dataset.key}:${x.dataset.aktion}`));
    const erwartet = tabFolge(knoten).filter((k) => sichtbar.has(k))
        .flatMap((k) => [k, ...knoepfe.filter((x) => x.startsWith(`${k}:`))]);
    assert.ok(knoepfe.length >= 6, `genug Knöpfe (${knoepfe})`);

    const bezeichnung = () => page.evaluate(() => {
        const a = document.activeElement;
        if (a?.matches('.schalter, .baum-stern')) return `${a.dataset.key}:${a.dataset.aktion}`;
        if (a?.closest('.kasten')) return a.closest('.kasten').dataset.key;
        if (a?.closest('.kopf')) return 'kopf';
        if (a?.closest('.baum-zoom')) return 'zoom';
        return a?.tagName ?? 'nichts';
    });

    await page.focus('#baum .kopf a.baum-strasse');
    assert.ok(knoepfe.includes('m.V:mitte'), 'Stern am Vater in der Folge');
    const folge = ['kopf'];
    for (let i = 0; i < erwartet.length + 12 && folge.at(-1) !== 'zoom'; i++) {
        await page.keyboard.press(TAB);
        folge.push(await bezeichnung());
    }
    const ersteMitte = folge.indexOf('m');
    assert.ok(folge.slice(0, ersteMitte).every((x) => x === 'kopf'), `vor der Mitte nur der Kopf (${folge.slice(0, ersteMitte)})`);
    assert.deepEqual(folge.slice(ersteMitte, ersteMitte + erwartet.length), erwartet, 'Reihenfolge der Kästchen und Knöpfe');
    assert.deepEqual([...new Set(folge.slice(ersteMitte + erwartet.length))], ['zoom'], 'danach die Zoom-Knöpfe');

    // Enter auf „▲ mehr“: aufgeklappt, Fokus auf „weniger“ am selben Kästchen; Leertaste klappt wieder zu.
    await betaetige(page, 'm.V.V.V', 'klappen', { klick: async (k) => { await k.focus(); await page.keyboard.press('Enter'); } });
    assert.equal((await kaesten(page))['m.V.V.V.V'], 'I10');
    assert.equal(await bezeichnung(), 'm.V.V.V:klappen');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'weniger');
    await page.keyboard.press(' ');
    await page.waitForFunction(() => !document.querySelector('#baum .kasten[data-key="m.V.V.V.V"]'));
    assert.equal(await page.evaluate(() => document.activeElement.textContent), '▲ mehr');
}));

// ── Konto ohne Personenverknüpfung ───────────────────────────────────────────

test('Konto ohne Personenverknüpfung: Baum der Ersatz-Startperson ohne Verwandtschaftszeilen und ohne direkte Linie', { skip: SKIP }, () => lauf({ konto: 'test-ohne-person' }, async (page) => {
    const start = await page.$eval('#baum .kasten.mitte', (k) => k.dataset.xref);
    assert.ok(start, 'es gibt eine Mitte');
    assert.equal(await page.textContent('#baum .baum-meldung'), '', 'keine Meldung');
    assert.equal(await page.$$eval('#baum .baum-kaesten .kasten-bezug', (z) => z.length), 0, 'keine Verwandtschaftszeile');
    assert.equal(await page.$$eval('#baum .kasten.direkt', (z) => z.length), 0, 'keine direkte Linie');
    assert.deepEqual(await kaesten(page), erwartet(await grafDerSeite(page), grundzustand()));
}));

test('Konto ohne Personenverknüpfung: ?person= zeigt eine Person aus dem Baum der Ersatz-Startperson, Mitte bleibt die Ersatzperson', { skip: SKIP }, async () => {
    let graf;
    await lauf({ konto: 'test-ohne-person' }, async (page) => { graf = await grafDerSeite(page); });
    // Der entfernteste Verwandte im Graphen der Ersatzperson (längster Schlüssel): Erreichbarkeit bezieht sich auf sie, nicht auf den Betrachter.
    const [ziel, treffer] = Object.keys(graf.personen).filter((x) => x !== graf.mitte).map((x) => [x, pfad(graf, x)])
        .sort((a, b) => b[1].ziel.length - a[1].ziel.length)[0];
    await lauf({ konto: 'test-ohne-person', person: ziel }, async (page) => {
        assert.equal(await page.$eval('#baum .kasten.mitte', (k) => k.dataset.xref), graf.mitte, 'Mitte bleibt die Ersatz-Startperson');
        assert.equal(await page.$eval(`${AKTUELL} > .kasten.ziel`, (k) => k.dataset.key), treffer.ziel);
        assert.equal(await page.$eval(`${AKTUELL} > .kasten.ziel`, (k) => k.dataset.xref), ziel);
        assert.equal(await imBild(page, `${AKTUELL} > .kasten.ziel`), true, 'Ziel im Bild');
        assert.equal(await page.textContent('#baum .baum-meldung'), '', 'keine Meldung');
    });
});
