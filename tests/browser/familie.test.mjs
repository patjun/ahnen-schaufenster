// Browser-Abläufe der linken Seite „Deine Familie“ und Regressionsvertrag der Vorfahren-Seite (D8) gegen die lokale
// webtrees-Kopie (Testkonto wie in ansicht.test.mjs).
//   node --test tests/browser/familie.test.mjs
// Testdaten (Kennungen, Beziehungsnamen) kommen zur Laufzeit aus tests/smoke/baum.sh (nicht eingecheckt); fehlt die
// Datei, werden alle Tests mit Grund übersprungen. Keine echten Namen in dieser Datei.
//
// Das Testkonto ist dasselbe wie in ansicht.test.mjs, deshalb schreibt diese Datei die Ansicht nie ins Konto: Die
// Speicheranfrage des Ansicht-Menüs wird abgefangen (204), die Wahl gilt nur für die Seite des Tests.
//
// Aufbau der Prüfungen (Kante = linker Rand des Startfensters im Fenster des Browsers, ±1 px):
//   - Regressionsvertrag D8 (a)–(d): Konto ohne Familie, Neustart rechts, Mausrad über hohen Fenstern, Partner.
//   - Linke Seite: Inhalt, Kante beim Laden/Wählen/Ersetzen, Neustart, Kontrast/Schrift, Tastatur, Konsole.
//   - Reihenfolge der Antworten: Familie kommt vor der rechten Seite (--nachkommen-rest).
//   Der Baum hat kein Kind mit eigener Familie (KIND_HAT_FAMILIE=false): Für die Zweig-Knöpfe schreibt der Test dann die
//   Antworten der Familien-API zur Laufzeit um (synthetische Kennungen X9000xx, nur im Browser des Tests).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE_URL = process.env.BASE_URL ?? 'https://privat__webtrees.test';
const KONTO = process.env.KONTO ?? 'test-patrick';
const PASSWORT = process.env.PASSWORT ?? 'schaufenster-test';
const url = (route) => `${BASE_URL}/index.php?route=${encodeURIComponent(route)}`;

// ── Testdaten aus baum.sh ────────────────────────────────────────────────────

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
const FEHLT = ['ICH', 'PARTNERIN', 'PARTNERIN_RELATION', 'KIND', 'KIND_RELATION'].filter((k) => !baum?.[k]);
const SKIP = !baum ? 'tests/smoke/baum.sh fehlt' : (FEHLT.length ? `baum.sh ohne ${FEHLT.join(', ')}` : false);
const { ICH, PARTNERIN, PARTNERIN_RELATION, KIND, KIND_RELATION } = baum ?? {};
const KIND_HAT_FAMILIE = baum?.KIND_HAT_FAMILIE === 'true';

// ── Browser, Seite, Messungen ────────────────────────────────────────────────

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

const istFamilie = (u) => decodeURIComponent(u.href).includes('/schaufenster/api/familie/');
const istStation = (u) => decodeURIComponent(u.href).includes('/schaufenster/api/station/');
const verzoegert = (ms) => async (route) => {
    await new Promise((r) => setTimeout(r, ms));
    await route.continue();
};

/**
 * Meldet sich an und öffnet die Straße. `verzoegere` ({familie, station} in ms) hält die Antworten der APIs zurück,
 * `warteAufFamilie: false` kehrt zurück, sobald das Startfenster steht (vor der Familie), `einrichten(context)` setzt
 * weitere Routen, bevor die Straße geladen wird.
 */
async function seite({ breite = 1440, hoehe = 900, bewegung = false, verzoegere = {}, warteAufFamilie = true, einrichten = null } = {}) {
    const context = await browser.newContext({
        viewport: { width: breite, height: hoehe },
        ignoreHTTPSErrors: true,
        reducedMotion: bewegung ? 'no-preference' : 'reduce',
    });
    // Die Ansicht nie ins (geteilte) Testkonto schreiben.
    await context.route('**/*api%2Fansicht*', (route) => route.fulfill({ status: 204, body: '' }));
    if (verzoegere.familie) {
        await context.route(istFamilie, verzoegert(verzoegere.familie));
    }
    if (verzoegere.station) {
        await context.route(istStation, verzoegert(verzoegere.station));
    }
    await einrichten?.(context);
    const page = await context.newPage();
    const fehler = [];
    page.on('pageerror', (e) => fehler.push(e.message));
    for (let i = 0; i < 3; i++) await page.goto(url('/schaufenster'));
    await page.fill('#username', KONTO);
    await page.fill('#password', PASSWORT);
    await Promise.all([page.waitForURL(/schaufenster/), page.click('button[type=submit]')]);
    await page.waitForSelector('.kopf .ansicht-knopf');
    await page.waitForSelector('.station-start .fenster-start');
    // Ein Lauf von ansicht.test.mjs kann das Konto gerade verstellt haben: Ausgangslage nur für diese Seite herstellen.
    await page.evaluate(() => {
        const root = document.documentElement;
        if (root.getAttribute('data-kontrast') === 'an') root.setAttribute('data-kontrast', 'aus');
        if ((root.getAttribute('data-schrift') || '100') !== '100') root.setAttribute('data-schrift', '100');
    });
    if (warteAufFamilie) {
        await page.waitForSelector('section.familie[data-index="0"]', { state: 'attached' });
        await page.waitForSelector('.station[data-index="0"]:not(.station-laden)');
    }

    return { page, context, fehler };
}

/** Führt `ablauf` auf einer frischen Seite aus; danach: keine Seitenfehler in der Konsole, Kontext zu. */
async function lauf(optionen, ablauf) {
    const { page, context, fehler } = await seite(optionen);
    try {
        await ablauf(page, context);
        assert.deepEqual(synthFehler, [], 'synthetische Antworten ließen sich bauen');
        assert.deepEqual(fehler, [], 'Konsole ohne Seitenfehler');
    } finally {
        synthFehler.length = 0;
        await context.close();
    }
}

const setzen = (page) => page.waitForTimeout(400);

/** Linke Kante des Startfensters, also der Station am Startfenster (Fenster des Browsers). Beim Einstieg = Polster der Bahn. */
const kante = (page) => page.evaluate(() => document.querySelector('.station-start').getBoundingClientRect().left);

/** Bahn so scrollen, dass das Startfenster wie beim Einstieg am linken Rand steht (Familie links außer Sicht). */
const zumStart = (page) => page.evaluate(() => {
    const lane = document.querySelector('main.bahn');
    lane.scrollLeft = document.querySelector('.station-start').getBoundingClientRect().left - lane.getBoundingClientRect().left
        + lane.scrollLeft - parseFloat(getComputedStyle(lane).paddingLeft);
});

/** Linke Kante des Familienfensters `index`. */
const familienKante = (page, index) => page.evaluate((i) => document.querySelector(`section.familie[data-index="${i}"] .fenster`).getBoundingClientRect().left, index);

const bahn = (page) => page.evaluate(() => {
    const l = document.querySelector('main.bahn');

    return { links: l.scrollLeft, max: l.scrollWidth - l.clientWidth, polster: parseFloat(getComputedStyle(l).paddingLeft) };
});

/** Das Familienfenster 0 liegt links vom Startfenster, nicht mehr im Bild (höchstens ein Streifen in der Polsterung). */
async function assertAusserSicht(page) {
    const f = await page.locator('section.familie[data-index="0"] .fenster').boundingBox();
    const start = await kante(page);
    assert.ok(f.x < 0, `Familienfenster beginnt links außerhalb des Bildes (${f.x})`);
    assert.ok(f.x + f.width <= start + 1, `Familienfenster endet vor dem Startfenster (${f.x + f.width} > ${start})`);
}

function nahe(a, b, grenze = 1, text = '') {
    assert.ok(Math.abs(a - b) <= grenze, `${text} ${a} ≠ ${b} (±${grenze})`.trim());
}

/** Kennungen der Karten einer Station (ohne Geschwisterkarten). */
const stationKarten = (page, index) => page.evaluate((i) => [...document.querySelectorAll(`.station[data-index="${i}"]:not(.station-laden) .karte:not(.karte-klein)`)].map((k) => k.dataset.xref), index);

/** Eltern einer Person laut Station-API (Reihenfolge Vater, Mutter), nur sichtbare. */
const elternVon = (page, xref) => page.evaluate(async (x) => {
    const wurzel = document.getElementById('strasse');
    const antwort = await (await fetch(wurzel.dataset.api.replace('XREF-PLATZHALTER', encodeURIComponent(x)), { headers: { Accept: 'application/json' } })).json();

    return [antwort.station?.father, antwort.station?.mother].filter((p) => p?.visible !== false).map((p) => p?.xref).filter(Boolean);
}, xref);

/** Hat die Person laut Familien-API eine (zählende, sichtbare) Familie? */
const hatFamilie = (page, xref) => page.evaluate(async (x) => {
    const wurzel = document.getElementById('strasse');
    const antwort = await (await fetch(wurzel.dataset.familie.replace('XREF-PLATZHALTER', encodeURIComponent(x)), { headers: { Accept: 'application/json' } })).json();

    return Boolean(antwort.family);
}, xref);

const startXref = (page) => page.evaluate(() => document.querySelector('.station-start .fenster-start .karte').dataset.xref);

/** Zum ersten Familienfenster (Verweis am Startfenster). */
async function zurFamilie(page) {
    await page.click('.familie-verweis');
    await setzen(page);
}

/** Öffnet den Lebensweg der Person (Karte im Familienfenster) und wartet, bis die Leiste „weiterbummeln“ zeigt. */
async function lebenswegAusFamilie(page, xref) {
    await page.click(`section.familie[data-index="0"] .karte[data-xref="${xref}"]:not(.karte-klein), section.familie[data-index="0"] .karte-klein[data-xref="${xref}"]`);
    await page.waitForSelector('.leben .weiterbummeln:not([hidden])', { timeout: 15000 });
}

/** Klick auf „Von hier aus weiterbummeln“ und warten, bis die neue Straße steht (Startperson, rechts, links). */
async function neustart(page, xref) {
    await page.click('.leben .weiterbummeln');
    await page.waitForFunction((x) => document.querySelector('.station-start .fenster-start .karte')?.dataset.xref === x, xref);
    await page.waitForSelector('.station[data-index="0"]:not(.station-laden), .station-ende');
    await setzen(page);
}

/** Ansicht-Menü der Kopfzeile: Wahl nur für diese Seite. */
async function ansicht(page, { kontrast, schrift }) {
    if (await page.getAttribute('.kopf .ansicht-knopf', 'aria-expanded') !== 'true') {
        await page.click('.kopf .ansicht-knopf');
    }
    if (schrift) {
        await page.check(`.kopf .ansicht input[type=radio][value="${schrift}"]`);
    }
    if (kontrast !== undefined) {
        const schalter = page.locator('.kopf .ansicht input[role=switch]');
        if (kontrast !== await schalter.isChecked()) {
            await schalter.setChecked(kontrast);
        }
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
}

// ── Synthetische Zweige für Bäume ohne Kind mit Familie ──────────────────────

const KIND2 = 'X900001';
/** Gründe, aus denen die synthetischen Antworten nicht gebaut werden konnten (lauf() lässt den Test dann scheitern). */
const synthFehler = [];

/**
 * Schreibt die Antworten der Familien-API um, damit ICH zwei Kinder mit eigener Familie hat (KIND und KIND2). Die
 * Familie der Kinder wird aus Karten der echten Antwort gebaut (Partner und Kind mit synthetischen Kennungen). Gilt nur
 * im Browser dieses Tests; nichts davon erreicht den Server. Hat der Baum selbst ein Kind mit Familie, bleibt alles echt.
 */
async function synthetischeZweige(context, { verzoegere = 0 } = {}) {
    if (KIND_HAT_FAMILIE) {
        return { anfragen: {} };
    }
    const anfragen = {};
    let vorlage = null;
    await context.route(istFamilie, async (route) => {
        const xref = decodeURIComponent(route.request().url()).split('/api/familie/')[1];
        anfragen[xref] = (anfragen[xref] ?? 0) + 1;
        if (xref === ICH) {
            const antwort = await route.fetch();
            const json = await antwort.json();
            const ehe = json.family?.families?.[0];
            const kind = ehe?.children?.find((c) => c.xref === KIND);
            if (!kind) {
                // Klar scheitern statt hängen: Antwort mit Fehler, der Test meldet den Grund.
                synthFehler.push(`Familie von ${ICH} ohne Kind ${KIND}: Antwort nicht umschreibbar`);
                await route.fulfill({ status: 500, body: 'synthetische Zweige: Vorlage fehlt' });

                return;
            }
            vorlage = { kind, partner: ehe.spouse };
            ehe.children = [{ ...kind, hasFamily: true }, { ...kind, xref: KIND2, hasFamily: true }];
            await route.fulfill({ response: antwort, json });

            return;
        }
        if (xref === KIND || xref === KIND2) {
            if (!vorlage) {
                synthFehler.push(`Familie von ${xref} vor der Familie von ${ICH} angefragt`);
                await route.fulfill({ status: 500, body: 'synthetische Zweige: Vorlage fehlt' });

                return;
            }
            await new Promise((r) => setTimeout(r, verzoegere));
            const nr = xref === KIND ? 2 : 4;
            await route.fulfill({
                json: {
                    family: {
                        person: { ...vorlage.kind, xref, relation: 'du', hasFamily: undefined },
                        families: [{
                            family: `F90000${nr}`,
                            spouse: { ...vorlage.partner, xref: `X90000${nr + 1}` },
                            marriage: null,
                            children: [{ ...vorlage.kind, xref: `X90000${nr + 2}`, hasFamily: false }],
                        }],
                    },
                },
            });

            return;
        }
        await route.continue();
    });

    return { anfragen };
}

// ═════════════════════════════════════════════════════════════════════════════
// Regressionsvertrag D8
// ═════════════════════════════════════════════════════════════════════════════

// Value: protects=D8(a): ein Neustart bei einer Person ohne zählende Familie verhält sich wie 0.2.0 (leerer Behälter,
//   Bahn ganz links, Pfeil ‹ aus, kein Verweis); fails_when=der Behälter bleibt gefüllt, die Bahn behält einen Rest-Scroll
//   oder der Verweis bleibt sichtbar; why_new=D8 verlangt das 0.2.0-Verhalten ohne Familie, vorher nur Smoke auf der API;
//   seam=none; no_claim=andere Konten (nur über restartFrom hergestellt)
test('D8 (a) Neustart bei einer Person ohne Familie: wie 0.2.0 (nichts links, Bahn links, ‹ aus, kein Verweis)', { skip: SKIP || (KIND_HAT_FAMILIE ? 'KIND hat eine Familie, keine Person ohne Familie erreichbar' : false) }, async () => {
    await lauf({}, async (page) => {
        await zurFamilie(page);
        await lebenswegAusFamilie(page, KIND);
        await neustart(page, KIND);

        assert.equal(await hatFamilie(page, KIND), false, 'Voraussetzung: family:null');
        assert.equal(await page.locator('div.nachkommen').count(), 1);
        assert.equal(await page.locator('div.nachkommen > *').count(), 0, 'div.nachkommen leer');
        assert.equal(await page.locator('section.familie').count(), 0, 'kein Familienfenster');
        assert.equal((await bahn(page)).links, 0, 'lane.scrollLeft === 0');
        assert.equal(await page.locator('.blaettern.zurueck').isDisabled(), true, 'Pfeil ‹ aus');
        assert.equal(await page.locator('.familie-verweis').isVisible(), false, 'Verweis unsichtbar');
        // Rechts wie bisher: erste Station = Eltern der Person; Kante wie ohne Familie (Polster der Bahn + Fensterpolster).
        assert.deepEqual((await stationKarten(page, 0)).sort(), (await elternVon(page, KIND)).sort());
        const b = await bahn(page);
        assert.ok((await kante(page)) >= b.polster, 'Startfenster hinter dem Polster der Bahn');
        assert.equal(await page.evaluate(() => document.querySelector('main.bahn').style.getPropertyValue('--nachkommen-rest')), '', 'keine Auffüllung ohne Familie');
        // Auch später (Stationen kommen nach) bleibt die Bahn links.
        await page.waitForTimeout(800);
        assert.equal((await bahn(page)).links, 0);
    });
});

/**
 * Öffnet den Lebensweg eines Vorfahren und folgt einer Verlinkung zu einer Person, die nicht auf der Straße steht
 * (Lebensweg → „Von hier aus weiterbummeln“ sichtbar). Gibt die Kennung zurück; null, wenn keine zu finden ist.
 */
async function vorfahrAbseits(page) {
    const kandidaten = ['.station[data-index="1"] .karte:not(.karte-klein)', '.station[data-index="0"] .karte:not(.karte-klein)'];
    for (const wahl of kandidaten) {
        const karte = page.locator(wahl).first();
        if (await karte.count() === 0) continue;
        await karte.click();
        await page.waitForSelector('.leben .leben-name', { timeout: 15000 });
        const punkte = await page.locator('.dia-punkt').count();
        // Tiefste direkte Vorfahren zuerst („2×Ur…“ vor „Urgroß…“): sie stehen sicher nicht auf der Straße.
        const gefunden = [];
        for (let i = 0; i < punkte; i++) {
            await page.locator('.dia-punkt').nth(i).click();
            const verweise = await page.locator('.dia .person-verweis').evaluateAll((liste) => liste
                .filter((v) => v.querySelector('.direkt-zeichen'))
                .map((v, j) => ({ j, bezug: v.querySelector('.person-bezug')?.textContent ?? '' })));
            for (const v of verweise) gefunden.push({ i, ...v });
        }
        const tief = gefunden.filter((v) => /\d×|Ururgroß|Ur-?Ur/.test(v.bezug)).concat(gefunden.filter((v) => /Urgroß/.test(v.bezug)));
        for (const ziel of tief) {
            await page.locator('.dia-punkt').nth(ziel.i).click();
            await page.locator('.dia .person-verweis').filter({ has: page.locator('.direkt-zeichen') }).nth(ziel.j).click();
            const knopf = await page.waitForSelector('.leben .weiterbummeln:not([hidden])', { timeout: 4000 }).catch(() => null);
            if (knopf) {
                return true;
            }
            // Die Person stand doch auf der Straße: der Lebensweg ist zu, neu anfangen.
            if (await page.locator('.leben').count() === 0) break;
        }
        if (await page.locator('.leben').count() > 0) await page.click('.leben-schliessen');
    }

    return false;
}

// Value: protects=D8(b): „Von hier aus weiterbummeln“ bei einem Vorfahren baut die Straße rechts wie bisher (erste
//   Station = seine Eltern), das Startfenster steht am linken Rand wie beim Einstieg, links dessen Familie (falls
//   zählt), die alte Familie ist weg; fails_when=restartFrom lässt alte Fenster stehen oder verschiebt das Startfenster;
//   why_new=kein Browsertest für den Neustart mit linker Seite; seam=none; no_claim=Wahl auf der Straße danach
test('D8 (b) Neustart über den Lebensweg eines Vorfahren: rechts wie bisher, Kante wie beim Einstieg, links neu', { skip: SKIP }, async (t) => {
    await lauf({}, async (page) => {
        const einstieg = await kante(page);
        const hierher = await vorfahrAbseits(page);
        if (!hierher) {
            t.skip('kein Vorfahr abseits der Straße über den Lebensweg erreichbar');
            return;
        }
        // Wen zeigt der Lebensweg? Beim Neustart wird die Kennung der Startkarte neu.
        await page.click('.leben .weiterbummeln');
        await page.waitForFunction((alt) => document.querySelector('.station-start .fenster-start .karte')?.dataset.xref !== alt, ICH);
        await page.waitForSelector('.station[data-index="0"]:not(.station-laden), .station-ende');
        await setzen(page);

        const neu = await startXref(page);
        assert.notEqual(neu, ICH);
        assert.deepEqual((await stationKarten(page, 0)).sort(), (await elternVon(page, neu)).sort(), 'rechts: erste Station = Eltern der Person');
        nahe(await kante(page), einstieg, 1, 'Kante wie beim Einstieg');
        // Links: seine Familie (falls sie zählt), nichts von der alten.
        assert.equal(await page.locator(`section.familie[data-xref="${ICH}"]`).count(), 0, 'alte Familie entfernt');
        if (await hatFamilie(page, neu)) {
            assert.equal(await page.locator(`section.familie[data-index="0"][data-xref="${neu}"]`).count(), 1, 'Familie der neuen Startperson');
            assert.equal(await page.locator('.familie-verweis').isVisible(), true);
        } else {
            assert.equal(await page.locator('div.nachkommen > *').count(), 0);
            assert.equal(await page.locator('.familie-verweis').isVisible(), false);
        }
    });
});

// Value: protects=D8(c): ein Mausrad über einem hohen Fenster (Schrift 200 %) scrollt das Fenster senkrecht und nicht die
//   Bahn, auch über dem Familienfenster; fails_when=wheel() trifft '.familie' nicht (Rad schiebt die Bahn) oder verschluckt
//   das Rad; why_new=das Familienfenster ist neu im Selektor; seam=none; no_claim=Verhalten am Rand (oben/unten)
test('D8 (c) Mausrad über einem hohen Fenster scrollt es senkrecht, die Bahn bleibt stehen', { skip: SKIP }, async () => {
    await lauf({}, async (page) => {
        await ansicht(page, { schrift: '200' });
        const rad = async (selektor) => {
            const fenster = page.locator(selektor).first();
            const hoch = await fenster.evaluate((e) => e.scrollHeight - e.clientHeight);
            assert.ok(hoch > 1, `${selektor} ist bei 200 % höher als das Bild (${hoch} px)`);
            const kasten = await fenster.boundingBox();
            const vor = { oben: await fenster.evaluate((e) => e.scrollTop), links: (await bahn(page)).links };
            await page.mouse.move(kasten.x + kasten.width / 2, Math.max(kasten.y, 0) + 200);
            await page.mouse.wheel(0, 150);
            await page.waitForTimeout(300);
            const nach = { oben: await fenster.evaluate((e) => e.scrollTop), links: (await bahn(page)).links };
            assert.ok(nach.oben > vor.oben, `${selektor}: scrollTop ${vor.oben} → ${nach.oben}`);
            assert.equal(nach.links, vor.links, `${selektor}: Bahn unverändert`);
        };
        await page.evaluate(() => document.querySelector('.station[data-index="0"]').scrollIntoView({ inline: 'center' }));
        await setzen(page);
        await rad('.station[data-index="0"]');
        await zurFamilie(page);
        await rad('section.familie[data-index="0"]');
    });
});

// Value: protects=0.2.0-Verhalten des Mausrads bleibt (flache Fenster: Rad schiebt die Bahn), auch über dem
//   Familienfenster; fails_when=die neue Selektorliste fängt das Rad zu früh ab; why_new=Gegenprobe zu (c); seam=none;
//   no_claim=Rand-Verhalten
test('Mausrad über einem flachen Familienfenster schiebt die Bahn (wie über Stationen)', { skip: SKIP }, async () => {
    await lauf({}, async (page) => {
        await zurFamilie(page);
        const fenster = page.locator('section.familie[data-index="0"]');
        assert.equal(await fenster.evaluate((e) => e.scrollHeight - e.clientHeight <= 1), true, 'bei 100 % nicht höher als das Bild');
        const kasten = await fenster.boundingBox();
        const vor = (await bahn(page)).links;
        await page.mouse.move(kasten.x + kasten.width / 2, kasten.y + 200);
        await page.mouse.wheel(0, 200);
        await page.waitForTimeout(300);
        assert.ok((await bahn(page)).links > vor, 'Bahn wandert nach rechts');
    });
});

// Value: protects=D8(d): beim Partner im Familienfenster erscheint „Von hier aus weiterbummeln“; der Neustart macht ihn
//   zur Startperson (rechts seine Eltern, links seine Familie, alte Fenster weg); fails_when=isOnStreet zählt Karten
//   links als „auf der Straße“ (Knopf fehlt) oder der Neustart lässt Altes stehen; why_new=T5 hat das nur von Hand gemessen;
//   seam=none; no_claim=Partner ohne Familie
test('D8 (d) Partner im Familienfenster: „Von hier aus weiterbummeln“ erscheint, Neustart baut rechts und links neu', { skip: SKIP }, async () => {
    await lauf({}, async (page) => {
        const einstieg = await kante(page);
        await zurFamilie(page);
        const karte = page.locator(`section.familie[data-index="0"] .karte[data-xref="${PARTNERIN}"]`);
        assert.match(await karte.locator('.beziehung').textContent(), new RegExp(PARTNERIN_RELATION));
        await karte.click();
        await page.waitForSelector('.leben .weiterbummeln:not([hidden])', { timeout: 15000 });
        assert.equal(await page.locator('.leben .weiterbummeln').isVisible(), true);
        await neustart(page, PARTNERIN);

        assert.equal(await startXref(page), PARTNERIN);
        assert.deepEqual((await stationKarten(page, 0)).sort(), (await elternVon(page, PARTNERIN)).sort(), 'rechts: ihre Eltern');
        assert.equal(await page.locator(`section.familie[data-xref="${ICH}"]`).count(), 0, 'alte Familie entfernt');
        assert.equal(await page.locator(`section.familie[data-index="0"][data-xref="${PARTNERIN}"]`).count(), 1, 'links: ihre Familie');
        assert.equal(await page.locator('section.familie[data-index="0"] .karte-klein').first().getAttribute('data-xref'), KIND);
        assert.equal(await page.locator('.familie-verweis').isVisible(), true);
        nahe(await kante(page), einstieg, 1, 'Kante wie beim Einstieg');
        assert.match(await page.locator('.familie-verweis').getAttribute('aria-label'), /^Familie( von .+)? zeigen$/);
    });
});

// ═════════════════════════════════════════════════════════════════════════════
// Linke Seite
// ═════════════════════════════════════════════════════════════════════════════

// Value: protects=Familienfenster links vom Startfenster mit Partner, Kind und Beziehungsnamen aus der API; fails_when=das
//   Fenster fehlt, steht rechts oder verliert Karten/Beziehungen; why_new=erster Browsertest der linken Seite;
//   seam=none; no_claim=Layout der Karten
test('Familienfenster liegt links vom Startfenster und zeigt Partner und Kind mit Beziehung', { skip: SKIP }, async () => {
    await lauf({}, async (page) => {
        const verweis = page.locator('.familie-verweis');
        assert.equal(await verweis.isVisible(), true, 'Verweis am Startfenster');
        assert.equal(await verweis.getAttribute('aria-label'), 'Deine Familie zeigen');
        // Beim Einstieg liegt die Familie links außer Sicht (höchstens ein Streifen in der Polsterung der Bahn).
        await assertAusserSicht(page);

        await zurFamilie(page);
        const fenster = page.locator('section.familie[data-index="0"]');
        const f = await fenster.boundingBox();
        const s = await page.locator('.station-start .fenster-start').boundingBox();
        assert.ok(f.x >= -1 && f.x + f.width <= 1440 + 1, 'Familienfenster im Bild');
        assert.ok(f.x + f.width <= s.x + 1, 'links vom Startfenster, ohne Überlappung');
        assert.equal(await fenster.getAttribute('data-xref'), ICH);
        assert.equal(await fenster.locator('.schild-gen').textContent(), 'Kinder');
        assert.match(await fenster.locator(`.karte[data-xref="${PARTNERIN}"] .beziehung`).textContent(), new RegExp(PARTNERIN_RELATION));
        assert.match(await fenster.locator(`.karte[data-xref="${KIND}"] .beziehung`).textContent(), new RegExp(KIND_RELATION));
        assert.equal(await fenster.locator('.kinder-liste li.kind').count() >= 1, true);
        // Karten aus dem Fenster öffnen den Lebensweg.
        await fenster.locator(`.karte[data-xref="${KIND}"]`).click();
        await page.waitForSelector('.leben .leben-name', { timeout: 15000 });
        await page.click('.leben-schliessen');
    });
});

// Value: protects=Startfenster-Kante bleibt beim Laden der Familie stehen (breit, schmal, mit Bewegung), Familie liegt
//   dann links außer Sicht; fails_when=korrigieren()/auffuellen() fehlt, der Browser rastet oder klemmt nach;
//   why_new=T6/T5 fanden Sprünge nur von Hand (72 → 558 px); seam=none; no_claim=Verhalten bei später Antwort der Stationen
for (const [name, breite, hoehe, bewegung] of [['breit 1440×900', 1440, 900, false], ['schmal 390×844', 390, 844, false], ['breit, Bewegung erlaubt', 1440, 900, true]]) {
    test(`Kante: Startfenster bleibt beim Laden der Familie stehen (${name})`, { skip: SKIP }, async () => {
        await lauf({ breite, hoehe, bewegung, verzoegere: { familie: 1200 }, warteAufFamilie: false }, async (page) => {
            const vor = await kante(page);
            assert.equal(await page.locator('section.familie').count(), 0, 'Familie ist noch nicht da');
            assert.equal(await page.locator('.familie-verweis').isVisible(), false);
            await page.waitForSelector('section.familie[data-index="0"]', { state: 'attached' });
            await setzen(page);
            nahe(await kante(page), vor, 1, `Kante ${name}`);
            assert.equal(await page.locator('.familie-verweis').isVisible(), true);
            assert.ok((await bahn(page)).links > 0, 'Bahn ist an das Startfenster gescrollt');
            // Die Familie liegt links außer Sicht.
            await assertAusserSicht(page);
            // … und bleibt es, wenn die rechte Seite fertig geladen hat.
            await page.waitForSelector('.station[data-index="0"]:not(.station-laden)');
            await setzen(page);
            nahe(await kante(page), vor, 1, 'Kante nach den Stationen');
        });
    });
}

// Value: protects=Zusatz T5-Fix: kommt die Familie vor der rechten Seite, bleibt die Kante (Auffüllung
//   --nachkommen-rest hält die Bahn scrollbar) und rutscht auch nicht, wenn die Stationen eintreffen und die Auffüllung
//   entfällt; fails_when=auffuellen() fehlt (Kante 72 → 558) oder die Auffüllung fehlt beim Eintreffen; why_new=Fall aus
//   T6; seam=none; no_claim=schmal (dort ohne Auffüllung stabil)
test('Familie kommt vor der rechten Seite (Stationen 1,5 s verzögert): Kante bleibt, Auffüllung fällt danach weg', { skip: SKIP }, async () => {
    await lauf({ verzoegere: { familie: 300, station: 1500 }, warteAufFamilie: false }, async (page) => {
        const a = await kante(page);
        await page.waitForSelector('section.familie[data-index="0"]', { state: 'attached' });
        await setzen(page);
        assert.equal(await page.locator('.station[data-index="0"].station-laden').count(), 1, 'Stationen noch nicht da');
        const b = await kante(page);
        const rest = await page.evaluate(() => document.querySelector('main.bahn').style.getPropertyValue('--nachkommen-rest'));
        nahe(b, a, 1, 'Kante nach der Familie');
        assert.match(rest, /^\d+px$/, 'Auffüllung gesetzt, solange rechts noch nichts steht');
        await page.waitForSelector('.station[data-index="0"]:not(.station-laden)');
        await setzen(page);
        const c = await kante(page);
        nahe(c, a, 1, 'Kante nach dem Eintreffen der Stationen');
        // Später (weitere Stationen laden nach): weiterhin stabil.
        await page.waitForTimeout(1800);
        nahe(await kante(page), a, 1, 'Kante später');
    });
});

// Value: protects=Kind wählen lädt das Enkel-Fenster, aria-pressed/gewaehlt, zweiter Druck ändert nichts (keine zweite
//   Anfrage, gleiche Fensterzahl), anderes Kind ersetzt das Enkel-Fenster; die Fenster rechts bleiben beim Einfügen und
//   Ersetzen stehen; fails_when=aendern()/korrigieren() fehlt bei Einfügen oder Entfernen, State-Übergang falsch;
//   why_new=nur von Hand gemessen; seam=none; no_claim=Blättern der Ehen
for (const [name, breite, hoehe] of [['breit', 1440, 900], ['schmal', 390, 844]]) {
    test(`Kind wählen, nochmal wählen, anderes Kind wählen (${name}, synthetisch): Fenster rechts bleiben stehen`, { skip: SKIP }, async (t) => {
        let anfragen = {};
        const einrichten = async (c) => { ({ anfragen } = await synthetischeZweige(c, { verzoegere: 700 })); };
        await lauf({ breite, hoehe, einrichten }, async (p) => {
            if (await p.locator('button.zweig').count() === 0) {
                t.skip('kein Kind mit eigener Familie im Baum und die Antwort ließ sich nicht umschreiben');
                return;
            }
            await zurFamilie(p);
            const zweig = (x) => p.locator(`section.familie[data-index="0"] button.zweig[data-xref="${x}"]`);
            const ersteKind = await p.locator('section.familie[data-index="0"] button.zweig').first().getAttribute('data-xref');
            const zweiteKind = await p.locator('section.familie[data-index="0"] button.zweig').nth(1).getAttribute('data-xref').catch(() => null);

            // 1. Kind wählen.
            const f0 = await familienKante(p, 0);
            const s0 = await kante(p);
            assert.equal(await zweig(ersteKind).getAttribute('aria-pressed'), 'false');
            await zweig(ersteKind).click();
            assert.equal(await zweig(ersteKind).getAttribute('aria-pressed'), 'true');
            assert.ok((await zweig(ersteKind).getAttribute('class')).includes('gewaehlt'));
            await p.waitForSelector('section.familie-laden[data-index="1"]');
            nahe(await familienKante(p, 0), f0, 1, 'Fenster 0 beim Platzhalter');
            nahe(await kante(p), s0, 1, 'Startfenster beim Platzhalter');
            await p.waitForSelector('section.familie[data-index="1"]:not(.familie-laden)');
            await setzen(p);
            assert.equal(await p.locator('section.familie[data-index="1"]').getAttribute('data-xref'), ersteKind);
            assert.equal(await p.locator('section.familie[data-index="1"] .schild-gen').textContent(), 'Enkel');
            const anzahl = await p.locator('section.familie').count();
            assert.equal(anzahl, 2);
            // Das neue Fenster liegt im Bild (Hinscrollen).
            const b1 = await p.locator('section.familie[data-index="1"]').boundingBox();
            assert.ok(b1.x >= -1 && b1.x + b1.width <= breite + 1, 'Enkel-Fenster im Bild');

            // 2. Zweiter Druck auf denselben Knopf: nichts Neues.
            const anfragenVor = anfragen[ersteKind] ?? 0;
            await zweig(ersteKind).click();
            await p.waitForTimeout(500);
            assert.equal(await p.locator('section.familie').count(), anzahl, 'Fensterzahl gleich');
            assert.equal(await zweig(ersteKind).getAttribute('aria-pressed'), 'true');
            assert.equal(await p.locator('section.familie-laden').count(), 0);
            if (!KIND_HAT_FAMILIE) {
                assert.equal(anfragen[ersteKind] ?? 0, anfragenVor, 'keine zweite Anfrage');
            }

            // 3. Anderes Kind wählen: ersetzt das Enkel-Fenster.
            if (!zweiteKind) {
                t.diagnostic('nur ein Kind mit Familie: Ersetzen nicht geprüft');
                return;
            }
            // Ersetzen mit der Maus aus der Lage „Fenster 0 im Bild“ (kleiner scrollLeft, kein Platz zum Ausgleichen, wenn der
            // Platzhalter schmaler wäre als das Fenster): Fenster 0 und Startfenster bleiben stehen.
            await zurFamilie(p);
            const f0b = await familienKante(p, 0);
            const s0b = await kante(p);
            await zweig(zweiteKind).click();
            assert.equal(await zweig(zweiteKind).getAttribute('aria-pressed'), 'true');
            assert.equal(await zweig(ersteKind).getAttribute('aria-pressed'), 'false');
            await p.waitForSelector('section.familie-laden[data-index="1"]');
            nahe(await familienKante(p, 0), f0b, 1, 'Fenster 0 beim Ersetzen (Platzhalter)');
            nahe(await kante(p), s0b, 1, 'Startfenster beim Ersetzen (Platzhalter)');
            const platzhalter = await p.locator('section.familie-laden[data-index="1"]').boundingBox();
            const fenster = await p.locator('section.familie[data-index="0"]').boundingBox();
            nahe(platzhalter.width, fenster.width, 1, 'Platzhalter so breit wie ein Familienfenster');
            await p.waitForSelector('section.familie[data-index="1"]:not(.familie-laden)');
            await setzen(p);
            assert.equal(await p.locator('section.familie').count(), 2, 'ersetzt, nicht angehängt');
            assert.equal(await p.locator('section.familie[data-index="1"]').getAttribute('data-xref'), zweiteKind);
            assert.equal(await p.locator('button.zweig[aria-pressed="true"]').count(), 1);

            // 4. Zurück zum ersten Kind, diesmal aus der Einstiegslage (Startfenster am Rand, viel Platz zum Ausgleichen).
            await zumStart(p);
            await setzen(p);
            const s0c = await kante(p);
            await zweig(ersteKind).evaluate((knopf) => knopf.click());
            await p.waitForSelector('section.familie-laden[data-index="1"]');
            nahe(await kante(p), s0c, 1, 'Startfenster beim Ersetzen aus der Einstiegslage');
            await p.waitForSelector('section.familie[data-index="1"]:not(.familie-laden)');
            assert.equal(await p.locator('section.familie[data-index="1"]').getAttribute('data-xref'), ersteKind);
        });
    });
}

// Value: protects=Neustart über den Lebensweg baut links neu auf (Fenster der neuen Startperson, alte Wahl und Fenster
//   entfernt, auch Enkel-Fenster); fails_when=neustart() lässt Fenster der alten Wahl stehen; why_new=State-Reset nur im
//   Unit-Test; seam=none; no_claim=Zustand nach Rückkehr mit „Zurück zu dir“
test('Neustart über den Lebensweg (synthetisch): links nur noch die Fenster der neuen Startperson', { skip: SKIP }, async (t) => {
    await lauf({ einrichten: (c) => synthetischeZweige(c) }, async (page) => {
        if (await page.locator('button.zweig').count() === 0) {
            t.skip('kein Kind mit eigener Familie');
            return;
        }
        await zurFamilie(page);
        await page.locator('section.familie[data-index="0"] button.zweig').first().click();
        await page.waitForSelector('section.familie[data-index="1"]:not(.familie-laden)');
        assert.equal(await page.locator('section.familie').count(), 2);

        await page.locator(`section.familie[data-index="0"] .karte[data-xref="${PARTNERIN}"]`).click();
        await page.waitForSelector('.leben .weiterbummeln:not([hidden])', { timeout: 15000 });
        await neustart(page, PARTNERIN);
        assert.equal(await page.locator('section.familie').count(), 1, 'nur das Fenster der neuen Startperson');
        assert.equal(await page.locator('section.familie').getAttribute('data-xref'), PARTNERIN);
        assert.equal(await page.locator('button.zweig[aria-pressed="true"]').count(), 0, 'keine alte Wahl');
        // Zurück zu dir: wieder die eigene Familie, ohne die frühere Wahl.
        await page.click('.heimweg');
        await page.waitForFunction((x) => document.querySelector('.station-start .fenster-start .karte')?.dataset.xref === x, ICH);
        await setzen(page);
        assert.equal(await page.locator('section.familie').count(), 1);
        assert.equal(await page.locator('section.familie').getAttribute('data-xref'), ICH);
    });
});

// Value: protects=hoher Kontrast und Schrift 200 %: linke Seite rendert (Fenster sichtbar, kein Überlappen mit dem
//   Startfenster), Schriftstufen bis auf die Polsterung der Bahn ruhig; fails_when=Familienfenster ohne Tokens
//   (schwarz auf schwarz), feste px-Breiten sprengen die Bahn oder Wechsel der Stufe versetzt das sichtbare Fenster;
//   why_new=T6 hat nur Screenshots angesehen; seam=none; no_claim=Farbwerte im Einzelnen
test('Hoher Kontrast und Schriftstufen: linke Seite rendert ohne Überlappung, das Startfenster bleibt bis auf die Polsterung stehen', { skip: SKIP }, async () => {
    await lauf({}, async (page) => {
        const gesehen = async (text) => {
            await zurFamilie(page);
            const f = await page.locator('section.familie[data-index="0"] .fenster').boundingBox();
            const s = await page.locator('.station-start .fenster-start').boundingBox();
            const viewport = page.viewportSize();
            assert.ok(f.width > 100 && f.height > 100, `${text}: Familienfenster hat Größe`);
            assert.ok(f.x + f.width > 0 && f.x < viewport.width, `${text}: Familienfenster im Bild`);
            assert.ok(f.x + f.width <= s.x + 1 || f.x >= s.x + s.width - 1, `${text}: keine Überlappung mit dem Startfenster (${f.x}+${f.width} / ${s.x})`);
            assert.equal(await page.locator('section.familie[data-index="0"] .karte').first().isVisible(), true);
        };

        // Hoher Kontrast.
        await ansicht(page, { kontrast: true });
        assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-kontrast-aktiv')), true);
        await gesehen('Kontrast');
        const farben = await page.evaluate(() => {
            const f = getComputedStyle(document.querySelector('section.familie .fenster'));
            const k = getComputedStyle(document.querySelector('section.familie .karte'));
            return { text: k.color, grund: k.backgroundColor, rand: f.borderTopColor };
        });
        assert.notEqual(farben.text, farben.grund, 'Text und Grund der Karte unterscheiden sich');
        await ansicht(page, { kontrast: false });

        // Schriftstufen: das Startfenster steht am Einstieg; erlaubt ist nur die Änderung der rem-Polsterung der Bahn.
        await page.evaluate(() => document.querySelector('main.bahn').scrollTo({ left: document.querySelector('.station-start').getBoundingClientRect().left + document.querySelector('main.bahn').scrollLeft - parseFloat(getComputedStyle(document.querySelector('main.bahn')).paddingLeft) }));
        await setzen(page);
        let vor = { kante: await kante(page), polster: (await bahn(page)).polster };
        for (const stufe of ['125', '150', '200', '100']) {
            await ansicht(page, { schrift: stufe });
            await setzen(page);
            const nach = { kante: await kante(page), polster: (await bahn(page)).polster };
            nahe(nach.kante, vor.kante, Math.abs(nach.polster - vor.polster) + 1, `Schrift ${stufe} %: Startfenster (Polster ${vor.polster} → ${nach.polster})`);
            vor = nach;
        }
        // Schrift 200 %: linke Seite rendert.
        await ansicht(page, { schrift: '200' });
        await setzen(page);
        assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-schmal')), true, '200 % bei 1440 px → schmale Ansicht');
        await gesehen('Schrift 200 %');
        await ansicht(page, { schrift: '100' });
    });
});

// Value: protects=Tastatur: „Deine Familie“ am Startfenster und „‹ Familie“ unter einem Kind sind per Tab erreichbar und
//   mit Enter auslösbar; fails_when=die Knöpfe sind keine fokussierbaren Elemente oder Enter löst nichts aus;
//   why_new=T6 hat die Tastatur nur angenommen (button); seam=none; no_claim=sichtbarer Fokusring
test('Tastatur: Verweis am Startfenster und Zweig-Knopf (synthetisch) per Tab erreichbar, mit Enter auslösbar', { skip: SKIP }, async (t) => {
    await lauf({ einrichten: (c) => synthetischeZweige(c) }, async (page) => {

        const perTab = async (selektor) => {
            await page.evaluate(() => { document.activeElement?.blur?.(); window.scrollTo(0, 0); });
            for (let i = 0; i < 80; i++) {
                await page.keyboard.press('Tab');
                if (await page.evaluate((s) => document.activeElement?.matches(s), selektor)) {
                    return i + 1;
                }
            }
            return 0;
        };

        // Verweis am Startfenster.
        assert.ok(await perTab('.familie-verweis'), 'Verweis per Tab erreichbar');
        // Tab hat die Bahn zum Fokus gescrollt: zurück in die Einstiegslage (Fokus bleibt), dann Enter.
        await zumStart(page);
        await setzen(page);
        assert.equal(await page.evaluate(() => document.activeElement.classList.contains('familie-verweis')), true, 'Fokus noch auf dem Verweis');
        await assertAusserSicht(page);
        await page.keyboard.press('Enter');
        await setzen(page);
        const f = await page.locator('section.familie[data-index="0"] .fenster').boundingBox();
        assert.ok(f.x >= -1 && f.x + f.width <= 1440 + 1, 'Enter bringt die Familie ins Bild');

        // Zweig-Knopf.
        if (await page.locator('button.zweig').count() === 0) {
            t.diagnostic('kein Zweig-Knopf: nur der Verweis geprüft');
            return;
        }
        assert.ok(await perTab('button.zweig'), 'Zweig-Knopf per Tab erreichbar');
        const xref = await page.evaluate(() => document.activeElement.dataset.xref);
        await page.keyboard.press('Enter');
        await page.waitForSelector('section.familie[data-index="1"]:not(.familie-laden)');
        assert.equal(await page.locator(`button.zweig[data-xref="${xref}"]`).getAttribute('aria-pressed'), 'true');
        assert.equal(await page.locator('section.familie[data-index="1"]').getAttribute('data-xref'), xref);
    });
});

// ═════════════════════════════════════════════════════════════════════════════
// Fehlerzustände der linken Seite und Darstellung der Familie (synthetische Antworten der Familien-API)
// ═════════════════════════════════════════════════════════════════════════════

/** Die Anfrage nach der Familie von `xref` aus der URL der Route. */
const familienXref = (route) => decodeURIComponent(route.request().url()).split('/api/familie/')[1];

/**
 * Antwortet auf die Familien-API der Startperson mit `antwort(anfrageNr, route)`: gibt sie nicht `true` zurück (hat also
 * die Route nicht beantwortet), geht die Anfrage echt durch (route.continue). Andere Personen laufen immer echt. Gilt nur im Browser dieses Tests.
 */
async function familieAntworten(context, antwort) {
    const state = { anfragen: 0 };
    await context.route(istFamilie, async (route) => {
        if (familienXref(route) !== ICH) {
            await route.continue();

            return;
        }
        state.anfragen += 1;
        if (await antwort(state.anfragen, route) !== true) {
            await route.continue();
        }
    });

    return state;
}

// Value: protects=401 der Familien-API (Sitzung abgelaufen): links erscheint ein ruhiger Hinweis mit „Neu anmelden“, der
//   zur Anmeldeseite führt, der Verweis am Startfenster erscheint und führt zur Meldung, die Vorfahren rechts laden weiter;
//   fails_when=die 401-Antwort wird wie ein Netzfehler behandelt (Nochmal versuchen), bleibt stumm oder lässt den Verweis
//   verbergen; why_new=401/403/5xx der linken Seite hat kein Test erreicht (nur die API-Status im Smoke-Test);
//   seam=none; no_claim=echter Ablauf der Sitzung (Antwort wird im Browser des Tests ersetzt)
test('Familien-API 401 (synthetisch): Hinweis „Deine Anmeldung ist abgelaufen“ mit „Neu anmelden“', { skip: SKIP }, async () => {
    await lauf({
        einrichten: (c) => familieAntworten(c, async (nr, route) => { await route.fulfill({ status: 401, json: { error: 'anmeldung' } }); return true; }),
    }, async (page) => {
        const meldung = page.locator('section.familie.familie-ende[data-index="0"]');
        assert.equal(await meldung.count(), 1);
        assert.equal(await meldung.locator('.endschild-text').textContent(), 'Deine Anmeldung ist abgelaufen.');
        const knopf = meldung.locator('button');
        assert.equal(await knopf.count(), 1);
        assert.equal(await knopf.textContent(), 'Neu anmelden');
        assert.equal(await page.locator('.familie-verweis').isVisible(), true, 'Verweis führt zur Meldung');
        assert.ok((await stationKarten(page, 0)).length > 0, 'die Vorfahren rechts laden weiter');
        await page.click('.familie-verweis');
        await meldung.locator('button').waitFor({ state: 'visible' });
        await page.waitForFunction(() => {
            const r = document.querySelector('section.familie-ende[data-index="0"] button').getBoundingClientRect();
            return r.left >= 0 && r.right <= window.innerWidth;
        });

        const login = await page.evaluate(() => document.getElementById('strasse').dataset.login);
        assert.ok(login, 'Anmeldeseite bekannt');
        const anfrage = page.waitForRequest((r) => r.url().startsWith(login));
        await knopf.click();
        await anfrage;
    });
});

// Value: protects=403 der Familien-API (kein Zugang mehr): links steht „kein Zugang“ mit Abmelden, aber ohne „Nochmal
//   versuchen“ und ohne „Neu anmelden“ (Wiederholen hilft nicht); fails_when=403 fällt in den allgemeinen Fehlerzweig oder
//   verliert das Abmelden-Formular; why_new=siehe 401; seam=none; no_claim=echter Entzug des Baumzugangs
test('Familien-API 403 (synthetisch): „keinen Zugang“ mit Abmelden, ohne Wiederholen', { skip: SKIP }, async () => {
    await lauf({
        einrichten: (c) => familieAntworten(c, async (nr, route) => { await route.fulfill({ status: 403, json: { error: 'kein-zugang' } }); return true; }),
    }, async (page) => {
        const meldung = page.locator('section.familie.familie-ende[data-index="0"]');
        assert.equal(await meldung.count(), 1);
        assert.equal(await meldung.locator('.endschild-text').textContent(), 'Dein Konto hat im Moment keinen Zugang zu diesen Daten.');
        assert.equal(await meldung.locator('form.abmelden').count(), 1, 'Abmelden möglich');
        const texte = await meldung.locator('button').allTextContents();
        assert.ok(!texte.some((t) => /Nochmal versuchen|Neu anmelden/.test(t)), `kein Wiederholen (${texte})`);
        assert.equal(await page.locator('.familie-verweis').isVisible(), true, 'Verweis führt zur Meldung');
    });
});

// Value: protects=5xx der Familien-API: „Diese Familie ließ sich nicht laden.“, „Nochmal versuchen“ ersetzt die Meldung
//   durch den Platzhalter und lädt neu; die zweite Antwort baut das Familienfenster (im Bild), der Verweis erscheint;
//   fails_when=Wiederholen lädt nicht neu, hängt am Platzhalter oder zeigt die Meldung weiter;
//   why_new=siehe 401; seam=none; no_claim=Verhalten bei Netzabbruch (hier HTTP 500)
test('Familien-API 5xx (synthetisch): „Nochmal versuchen“ lädt die Familie nach', { skip: SKIP }, async () => {
    let state;
    await lauf({
        einrichten: async (c) => { state = await familieAntworten(c, async (nr, route) => {
            if (nr === 1) {
                await route.fulfill({ status: 500, body: 'synthetischer Fehler' });

                return true;
            }
        }); },
    }, async (page) => {
        const meldung = page.locator('section.familie.familie-ende[data-index="0"]');
        assert.equal(await meldung.locator('.endschild-text').textContent(), 'Diese Familie ließ sich nicht laden.');
        assert.equal(await page.locator('.familie-verweis').isVisible(), true, 'Verweis führt zur Meldung');

        await meldung.locator('button').click();
        await page.waitForSelector('section.familie[data-index="0"]:not(.familie-laden):not(.familie-ende) .fenster');
        await setzen(page);
        assert.equal(state.anfragen, 2, 'genau eine Wiederholung');
        assert.equal(await page.locator('section.familie').count(), 1, 'Meldung ersetzt, nicht angehängt');
        assert.equal(await page.locator('section.familie-ende').count(), 0);
        assert.equal(await page.locator('.familie-verweis').isVisible(), true, 'Verweis nach dem Nachladen');
        const f = await page.locator('section.familie[data-index="0"] .fenster').boundingBox();
        assert.ok(f.x >= -1 && f.x + f.width <= 1440 + 1, 'die nachgeladene Familie liegt im Bild (Hinscrollen)');
    });
});

// Value: protects=Familienfenster mit drei Scheiben (Ehe, weitere Ehe mit Hochzeitszeile, weitere Familie ohne Partner):
//   Blättern in beide Richtungen mit Umbruch und Zähler, Titel „Weitere Ehe von …“/„Weitere Familie von …“, Scheibe ohne
//   Partner als paar-allein; Kinder: Vermerk „adoptiert“, verborgenes Kind als Karte „nicht sichtbar“ ohne Zweig-Knopf;
//   fails_when=Zähler/Umbruch falsch, ein Titel fehlt, die Person ohne Partner bricht das Fenster, ein verborgenes Kind
//   bekommt einen Zweig-Knopf oder zeigt Daten, das Blättern verschiebt das Startfenster;
//   why_new=der Baum hat nur eine Ehe pro Person, der Pfad blieb ungeprüft; seam=none;
//   no_claim=echte Ehen und PEDI-Daten (die Antwort der API wird im Browser des Tests umgeschrieben)
test('Mehrere Ehen, Ehe ohne Partner, Kind mit Vermerk und verborgenes Kind (synthetisch)', { skip: SKIP }, async () => {
    await lauf({
        einrichten: (c) => familieAntworten(c, async (nr, route) => {
            const antwort = await route.fetch();
            const json = await antwort.json();
            const ehe = json.family?.families?.[0];
            const kind = ehe?.children?.find((x) => x.xref === KIND);
            if (!kind || !ehe.spouse) {
                synthFehler.push(`Familie von ${ICH} ohne Kind ${KIND} oder Partner: Antwort nicht umschreibbar`);
                await route.fulfill({ status: 500, body: 'synthetisch: Vorlage fehlt' });

                return true;
            }
            ehe.children = [
                kind,
                { ...kind, xref: 'X900010', hasFamily: false, note: 'adoptiert' },
                { xref: 'X900011', visible: false },
            ];
            json.family.families = [
                ehe,
                { family: 'F900002', spouse: { ...ehe.spouse, xref: 'X900012' }, marriage: { date: '1. Januar 1990', place: 'Beispielstadt' }, children: [] },
                { family: 'F900003', spouse: null, marriage: null, children: [{ ...kind, xref: 'X900013', hasFamily: false }] },
            ];
            await route.fulfill({ response: antwort, json });

            return true;
        }),
    }, async (page) => {
        const fenster = page.locator('section.familie[data-index="0"]');
        const zahl = fenster.locator('.scheiben-zahl');
        const scheibe = fenster.locator('.familie-scheibe');
        const weiter = () => fenster.locator('button[aria-label="Nächste Ehe"]').click();
        const zurueck = () => fenster.locator('button[aria-label="Vorige Ehe"]').click();
        await zurFamilie(page);
        const k0 = await kante(page);

        // Scheibe 1: die erste Ehe mit drei Kindern.
        assert.equal(await zahl.textContent(), '1/3');
        assert.notEqual(await scheibe.getAttribute('data-family'), 'F900002');
        assert.equal(await scheibe.locator('.kind').count(), 3);
        assert.equal(await scheibe.locator('.scheibe-titel').count(), 0, 'erste Ehe ohne Titel');
        assert.equal(await scheibe.locator('.kind .karte .halb').allTextContents().then((t) => t.join('|')), 'adoptiert');
        const verborgen = scheibe.locator('.kind .karte-leer');
        assert.equal(await verborgen.count(), 1);
        assert.equal(await verborgen.locator('.name').textContent(), 'nicht sichtbar');
        assert.equal(await scheibe.locator('.kind:has(.karte-leer) button.zweig').count(), 0, 'verborgenes Kind ohne Zweig-Knopf');
        assert.equal(await scheibe.locator('.kind:has(.karte-leer) [data-xref]').count(), 0, 'verborgenes Kind ohne Kennung');

        // Scheibe 2: weitere Ehe mit Hochzeitszeile, ohne Kinder.
        await weiter();
        assert.equal(await zahl.textContent(), '2/3');
        assert.equal(await scheibe.getAttribute('data-family'), 'F900002');
        assert.match(await scheibe.locator('.scheibe-titel').textContent(), /^Weitere Ehe von \S+/);
        assert.equal(await scheibe.locator('.heirat').textContent(), '⚭ 1. Januar 1990 in Beispielstadt');
        assert.equal(await scheibe.locator('.kinder').count(), 0, 'ohne Kinder kein Kinderblock');

        // Scheibe 3: Familie ohne Partner.
        await weiter();
        assert.equal(await zahl.textContent(), '3/3');
        assert.equal(await scheibe.getAttribute('data-family'), 'F900003');
        assert.equal(await scheibe.locator('.paar-allein').count(), 1);
        assert.equal(await scheibe.locator('.paar-allein .karte').count(), 1, 'nur die Person');
        assert.equal(await scheibe.locator('.ehe-zeichen').count(), 0);
        assert.match(await scheibe.locator('.scheibe-titel').textContent(), /^Weitere Familie von \S+/);
        assert.equal(await scheibe.locator('.kind').count(), 1);

        // Umbruch in beide Richtungen.
        await weiter();
        assert.equal(await zahl.textContent(), '1/3');
        await zurueck();
        assert.equal(await zahl.textContent(), '3/3');
        await zurueck();
        assert.equal(await zahl.textContent(), '2/3');

        nahe(await kante(page), k0, 1, 'Startfenster beim Blättern');
    });
});
