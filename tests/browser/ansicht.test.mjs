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

test('„Ansicht“ ist gut lesbar (Textgröße, ≥ 44 px hoch) und sitzt direkt neben „Abmelden“', async () => {
    for (const breite of [1440, 390]) {
        const { page, context } = await seite({ breite, hoehe: 844 });
        const text = await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
        const knopf = page.locator('.kopf .ansicht-knopf');
        assert.ok(parseFloat((await stil(page, '.kopf .ansicht-knopf')).schrift) >= text - 0.01, `Schrift bei ${breite} px`);
        const a = await knopf.boundingBox();
        assert.ok(a.height >= 44, `Höhe ${a.height} px bei ${breite} px`);
        const b = await page.locator('.kopf form.abmelden button').boundingBox();
        assert.ok(b.x - (a.x + a.width) <= 12, `Abstand ${b.x - (a.x + a.width)} px`);
        await context.close();
    }
});

test('Schmale Ansicht bei 200 %: „Ansicht“ und „Abmelden“ bleiben in einer Zeile', async () => {
    const { page, context } = await seite({ breite: 390, hoehe: 844 });
    await page.evaluate(() => document.documentElement.setAttribute('data-schrift', '200'));
    const a = await page.locator('.kopf .ansicht-knopf').boundingBox();
    const b = await page.locator('.kopf form.abmelden button').boundingBox();
    assert.ok(Math.abs((a.y + a.height / 2) - (b.y + b.height / 2)) < 4, 'gleiche Zeile');
    await page.evaluate(() => document.documentElement.setAttribute('data-schrift', '100'));
    await context.close();
});

test('Anmeldeseite im Kontrastmodus: Knopf gelb auf Schwarz', async () => {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    await page.addInitScript(() => localStorage.setItem('schaufenster-ansicht', JSON.stringify({ kontrast: 'an' })));
    for (let i = 0; i < 3; i++) await page.goto(url('/schaufenster'));
    await page.waitForSelector('.anmeldung button');
    const s = await stil(page, '.anmeldung button[type=submit]');
    const flaeche = await page.evaluate(() => getComputedStyle(document.querySelector('.anmeldung button[type=submit]')).backgroundColor);
    assert.equal(s.farbe, 'rgb(255, 255, 0)');
    assert.equal(flaeche, 'rgb(0, 0, 0)');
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
    // Das Menü liegt über der Karte: Leaflets Ebenen (z-Index 400–1000, 3D-verschoben) bleiben im eigenen Stapelkontext
    // der Karte. In WebKit/Safari malte die Karte sonst über das Menü; elementFromPoint merkt davon nichts (Treffer-
    // prüfung und Darstellung weichen dort ab), deshalb wird die Ursache geprüft.
    const stapel = await page.evaluate(() => {
        const k = getComputedStyle(document.querySelector('.leben-karte'));
        return { isolation: k.isolation, zIndex: k.zIndex };
    });
    assert.equal(stapel.isolation, 'isolate', 'Karte mit eigenem Stapelkontext');
    assert.ok(Number(stapel.zIndex) < 3, `Karte unter der Leiste (z-Index ${stapel.zIndex} < 3)`);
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

test('Meldung verschwindet nach dem nächsten erfolgreichen Speichern', async () => {
    const { page, context } = await seite();
    const echt = await html(page, 'data-csrf');
    await page.evaluate(() => { document.documentElement.dataset.csrf = 'abgelaufen'; });
    await page.click('.kopf .ansicht-knopf');
    await page.check('.kopf .ansicht input[type=radio][value="125"]');
    const meldung = page.locator('.kopf .ansicht-meldung');
    await meldung.waitFor({ state: 'visible' });
    await page.evaluate((t) => { document.documentElement.dataset.csrf = t; }, echt);
    await page.check('.kopf .ansicht input[type=radio][value="100"]');
    await meldung.waitFor({ state: 'hidden' });
    await context.close();
});

test('Schnelle Wechsel: Speichern nacheinander, das Konto behält die letzte Wahl', async () => {
    const { page, context } = await seite();
    let offen = 0;
    let hoechstens = 0;
    await page.route('**/*api%2Fansicht*', async (route) => {
        offen++;
        hoechstens = Math.max(hoechstens, offen);
        await new Promise((r) => setTimeout(r, 300));
        await route.continue();
        offen--;
    });
    await page.click('.kopf .ansicht-knopf');
    await page.check('.kopf .ansicht input[type=radio][value="200"]');
    await page.check('.kopf .ansicht input[type=radio][value="125"]');
    await page.waitForTimeout(1200);
    await page.unroute('**/*api%2Fansicht*');
    assert.equal(hoechstens, 1, 'nie zwei Speicheranfragen gleichzeitig');
    await page.reload();
    await page.waitForSelector('.kopf .ansicht-knopf');
    assert.equal(await html(page, 'data-schrift'), '125');
    await zuruecksetzen(page);
    await context.close();
});

test('Kontrast eingeschaltet, während die Karte noch lädt: Karte trotzdem gelb mit Saum', async () => {
    const { page, context, fehler } = await seite();
    await page.route((u) => u.href.includes('leaflet.js'), async (route) => {
        await new Promise((r) => setTimeout(r, 1500));
        await route.continue();
    });
    const karten = page.locator('.station:not(.station-start) .karte:visible');
    let mitKarte = false;
    for (let i = 0; i < await karten.count() && !mitKarte; i++) {
        await karten.nth(i).click();
        await page.waitForSelector('.leben .leben-raster', { timeout: 15000 });
        mitKarte = await page.locator('.leben .leben-raster:not(.ohne-karte)').count() > 0; // ohne Ort sofort ohne-karte
        if (!mitKarte) await page.click('.leben-schliessen');
    }
    // Leaflet lädt noch (verzögert): jetzt Kontrast einschalten.
    await page.click('.leben-leiste .ansicht-knopf');
    await page.check('.leben-leiste .ansicht input[role=switch]');
    assert.ok(mitKarte, 'Lebensweg mit Karte gefunden');
    await page.waitForSelector('.leben .leaflet-overlay-pane path', { state: 'attached', timeout: 15000 });
    await page.waitForTimeout(300);
    const striche = await page.evaluate(() => [...document.querySelectorAll('.leben .leaflet-overlay-pane path')].map((p) => p.getAttribute('stroke')));
    assert.ok(striche.includes('#ffff00'), `Linie gelb (${striche})`);
    assert.ok(striche.includes('#000000'), 'schwarzer Saum');
    await page.uncheck('.leben-leiste .ansicht input[role=switch]');
    await page.waitForLoadState('networkidle');
    assert.deepEqual(fehler, []);
    await context.close();
});

for (const [status, mitLink, text] of [[500, false, /ließ sich nicht speichern/], [406, true, /abgelaufen/]]) {
    test(`Speichern scheitert mit ${status}: passende Meldung ${mitLink ? 'mit' : 'ohne'} Anmelde-Link`, async () => {
        const { page, context } = await seite();
        await page.route('**/*api%2Fansicht*', (route) => route.fulfill({ status, body: '' }));
        await page.click('.kopf .ansicht-knopf');
        await page.check('.kopf .ansicht input[type=radio][value="125"]');
        const meldung = page.locator('.kopf .ansicht-meldung');
        await meldung.waitFor({ state: 'visible' });
        assert.match(await meldung.textContent(), text);
        assert.equal(await meldung.locator('a').count(), mitLink ? 1 : 0);
        await context.close();
    });
}

test('Ältere Browser ohne AbortSignal.timeout (Safari < 16) speichern trotzdem', async () => {
    const { page, context } = await seite();
    await page.evaluate(() => { delete AbortSignal.timeout; });
    const antwort = page.waitForResponse((r) => r.url().includes('api%2Fansicht'));
    await page.click('.kopf .ansicht-knopf');
    await page.check('.kopf .ansicht input[type=radio][value="125"]');
    assert.equal((await antwort).status(), 204);
    assert.equal(await page.locator('.kopf .ansicht-meldung').isVisible(), false);
    await zuruecksetzen(page);
    await context.close();
});

async function lebenswegMitLeiste(page) {
    const karten = page.locator('.station:not(.station-start) .karte:visible');
    await karten.first().click();
    await page.waitForSelector('.leben .leben-leiste .ansicht-knopf', { timeout: 15000 });
}

// Value: protects=nur ein Menü offen, Klick daneben schließt (oeffnen() und Dokument-Klick in ansicht.js);
//   fails_when=Schleife über die anderen Kopien oder der Klick-Lauscher fällt weg, zwei Menüs überlagern sich oder eins
//   bleibt offen; why_new=kein Test öffnet eine zweite Kopie oder klickt daneben; seam=none; no_claim=Tab-Reihenfolge
test('Nur ein Menü offen, Klick daneben schließt', async () => {
    const { page, context } = await seite();
    await lebenswegMitLeiste(page);
    await page.click('.leben-leiste .ansicht-knopf');
    await page.locator('.kopf .ansicht-knopf').evaluate((k) => k.click());
    assert.equal(await page.getAttribute('.kopf .ansicht-knopf', 'aria-expanded'), 'true');
    assert.equal(await page.getAttribute('.leben-leiste .ansicht-knopf', 'aria-expanded'), 'false');
    assert.equal(await page.locator('.leben-leiste .ansicht-panel').isHidden(), true);
    await page.evaluate(() => document.body.click());
    assert.equal(await page.getAttribute('.kopf .ansicht-knopf', 'aria-expanded'), 'false');
    assert.equal(await page.locator('.kopf .ansicht-panel').isHidden(), true);
    await context.close();
});

// Value: protects=Netzfehler beim Speichern zeigt eine Meldung (catch in senden()); fails_when=der catch fällt weg oder
//   schluckt den Fehler, die Wahl geht still verloren; why_new=bisher nur HTTP-Status vorgetäuscht, nie ein Netzfehler;
//   seam=none; no_claim=dass die echte 10-s-Zeitgrenze auslöst
test('Speichern scheitert am Netz: Meldung ohne Link, nächster Erfolg räumt sie weg', async () => {
    const { page, context } = await seite();
    await page.route('**/*api%2Fansicht*', (route) => route.abort('failed'));
    await page.click('.kopf .ansicht-knopf');
    await page.check('.kopf .ansicht input[type=radio][value="125"]');
    const meldung = page.locator('.kopf .ansicht-meldung');
    await meldung.waitFor({ state: 'visible' });
    assert.match(await meldung.textContent(), /ließ sich nicht speichern/);
    assert.equal(await meldung.locator('a').count(), 0);
    assert.equal(await html(page, 'data-schrift'), '125', 'Ansicht gilt trotzdem für die Seite');
    await page.unroute('**/*api%2Fansicht*');
    await page.check('.kopf .ansicht input[type=radio][value="100"]');
    await meldung.waitFor({ state: 'hidden' });
    await context.close();
});

// Value: protects=Schalter folgt data-kontrast-aktiv, wenn die Systemeinstellung wechselt (MutationObserver in
//   ansicht.js); fails_when=Beobachter oder Attributfilter fällt weg, der Schalter zeigt nach einem Systemwechsel den
//   falschen Stand; why_new=kopf.test.mjs prüft nur das Attribut, nicht das Menü; seam=none;
//   no_claim=dass ein Kontowert nach dem Neuladen die Systemeinstellung schlägt
test('Ohne eigene Wahl folgt der Schalter der Systemeinstellung „mehr Kontrast“', async () => {
    const { page, context } = await seite();
    await page.click('.kopf .ansicht-knopf');
    const schalter = page.locator('.kopf .ansicht input[role=switch]');
    assert.equal(await schalter.isChecked(), false);
    // Keine eigene Wahl (wie ein leeres Konto): Attribut entfernen, dann Systemwechsel.
    await page.evaluate(() => document.documentElement.removeAttribute('data-kontrast'));
    await page.emulateMedia({ contrast: 'more' });
    await page.waitForFunction(() => document.documentElement.hasAttribute('data-kontrast-aktiv'));
    assert.equal(await schalter.isChecked(), true);
    await page.emulateMedia({ contrast: 'no-preference' });
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-kontrast-aktiv'));
    assert.equal(await schalter.isChecked(), false);
    await context.close();
});

// Value: protects=Berührungen im Menü sind keine Wischgesten des Lebenswegs (stopPropagation für touchstart/touchend);
//   fails_when=die Lauscher fallen weg und ein Wisch nach unten im Menü schließt auf dem Handy den Lebensweg;
//   why_new=kein Berührungstest für das Menü; seam=none; no_claim=Zeiger- und Scrollgesten
test('Schmal: Wisch nach unten im Menü schließt den Lebensweg nicht', async () => {
    const { page, context } = await seite({ breite: 390, hoehe: 844 });
    await lebenswegMitLeiste(page);
    await page.click('.leben-leiste .ansicht-knopf');
    const wischen = (sel) => page.locator(sel).evaluate((ziel) => {
        const r = ziel.getBoundingClientRect();
        const punkt = (y) => new Touch({ identifier: 1, target: ziel, clientX: r.left + 20, clientY: y });
        const start = punkt(r.top + 10);
        const ende = punkt(r.top + 210);
        ziel.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [start], changedTouches: [start] }));
        ziel.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [ende] }));
    });
    await wischen('.leben-leiste .ansicht-panel');
    await page.waitForTimeout(400);
    assert.equal(await page.locator('.leben').count(), 1, 'Lebensweg bleibt offen');
    await context.close();
});
