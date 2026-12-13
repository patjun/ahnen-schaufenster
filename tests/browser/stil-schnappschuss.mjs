// Stil-Schnappschuss: hält die berechneten Stile aller sichtbaren Elemente von Anmeldeseite, Straße und Lebensweg
// (mit Karte) bei 1440×900 und 390×844 als JSON fest und vergleicht zwei Schnappschüsse.
//
//   node tests/browser/stil-schnappschuss.mjs aufnehmen <ordner> [--ohne-nachkommen]   Schnappschuss + Bildschirmfotos
//       --ohne-nachkommen blendet div.nachkommen (linke Seite „Deine Familie“) aus und überspringt es; so bleibt der Vergleich
//       der rechten Seite mit der 0.2.0-Basis möglich. Ohne die Option wird alles aufgenommen (z. B. für tests/browser/basis-familie).
//   node tests/browser/stil-schnappschuss.mjs vergleichen <basis> <neu> [erlaubt.json]
//
// Läuft gegen die lokale webtrees-Kopie (BASE_URL, Standard https://privat__webtrees.test) mit dem Testkonto aus
// tests/smoke/setup-testkonten.sh (KONTO/PASSWORT). Erfasst werden nur Darstellungseigenschaften, keine Texte, damit
// keine Baumdaten in den Dateien landen müssen; die Ordner gehören trotzdem nicht ins Repository (.gitignore).
// `erlaubt.json` listet bewusst geänderte Werte: [{"seite": "...", "schluessel": "...", "eigenschaft": "..."}];
// neue oder entfallene Elemente mit "eigenschaft": "(Element)".
import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const BASE_URL = process.env.BASE_URL ?? 'https://privat__webtrees.test';
const KONTO = process.env.KONTO ?? 'test-patrick';
const PASSWORT = process.env.PASSWORT ?? 'schaufenster-test';

export const EIGENSCHAFTEN = [
    'color', 'background-color', 'background-image', 'border-top-color', 'border-right-color', 'border-bottom-color',
    'border-left-color', 'border-top-width', 'border-top-style', 'outline-color', 'outline-style', 'outline-width',
    'opacity', 'box-shadow', 'text-shadow', 'fill', 'stroke', 'stroke-width', 'font-size', 'font-weight', 'line-height',
];
const GROESSEN = ['width', 'height'];
const ANSICHTEN = [{ name: 'breit', width: 1440, height: 900 }, { name: 'schmal', width: 390, height: 844 }];

const url = (route) => `${BASE_URL}/index.php?route=${encodeURIComponent(route)}`;

// Läuft im Browser: sammelt je sichtbarem Element (und ::before/::after) die Eigenschaften unter einem stabilen Schlüssel.
function sammeln({ eigenschaften, groessen, ohneNachkommen = false }) {
    // 0.5.0: Fenster mit dem Verweis „Im Baum zeigen“ stecken in div.karte-feld (Kartenknopf + Link als Geschwister). Die Hülle
    // zählt nicht zum Schlüssel (weder im Pfad noch beim Zählen der Geschwister), damit Karten und ihr Inhalt ihren Schlüssel
    // aus 0.2.0 behalten und weiter mit der Basis verglichen werden; die Hülle selbst wird nicht erfasst.
    const huelle = (e) => !!e && e.classList.contains('karte-feld');
    const kinder = (eltern) => [...eltern.children].flatMap((k) => (huelle(k) ? [...k.children] : [k]));
    const schluessel = (el) => {
        const teile = [];
        for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) {
            if (huelle(e)) continue;
            let teil = e.localName;
            const klassen = [...e.classList].filter((k) => !k.startsWith('leaflet-') || k === 'leaflet-interactive').sort();
            if (klassen.length) teil += '.' + klassen.join('.');
            const eltern = huelle(e.parentElement) ? e.parentElement.parentElement : e.parentElement;
            const geschwister = eltern ? kinder(eltern).filter((g) => g.localName === e.localName) : [];
            if (geschwister.length > 1) teil += `:${geschwister.indexOf(e)}`;
            teile.unshift(teil);
        }
        return teile.join('>');
    };
    const sichtbar = (el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
    };
    const ergebnis = {};
    for (const el of document.querySelectorAll('body *')) {
        if (el.closest('.leaflet-tile-pane, script, style') || !sichtbar(el) || huelle(el)) continue;
        if (ohneNachkommen && el.closest('.nachkommen')) continue;
        const key = schluessel(el);
        const inKarte = !!el.closest('.leaflet-container');
        for (const pseudo of [null, '::before', '::after']) {
            const s = getComputedStyle(el, pseudo);
            if (pseudo && (s.content === 'none' || s.content === 'normal' || s.display === 'none')) continue;
            const werte = {};
            for (const p of eigenschaften) werte[p] = s.getPropertyValue(p);
            if (!pseudo && !inKarte) {
                const r = el.getBoundingClientRect();
                for (const g of groessen) werte[g] = String(Math.round(r[g] * 2) / 2);
            }
            ergebnis[key + (pseudo ?? '')] = werte;
        }
    }
    return { html: getComputedStyle(document.documentElement).fontSize, elemente: ergebnis };
}

async function ruhig(page) {
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
}

async function anmelden(page) {
    for (let i = 0; i < 3; i++) await page.goto(url('/schaufenster'));
    await page.fill('#username', KONTO);
    await page.fill('#password', PASSWORT);
    await Promise.all([page.waitForURL(/schaufenster/), page.click('button[type=submit]')]);
    await page.waitForSelector('.station .karte');
}

export async function aufnehmen(ordner, { ohneNachkommen = false } = {}) {
    await mkdir(ordner, { recursive: true });
    const browser = await chromium.launch();
    const ergebnis = {};
    try {
        for (const ansicht of ANSICHTEN) {
            const context = await browser.newContext({
                viewport: { width: ansicht.width, height: ansicht.height },
                ignoreHTTPSErrors: true,
                reducedMotion: 'reduce',
                locale: 'de-DE',
            });
            const page = await context.newPage();
            if (ohneNachkommen) {
                // Die linke Seite nimmt keinen Platz ein, damit Scroll-Lage, Stationen und Teilpixel der rechten Seite genau
                // wie in 0.2.0 sind (sonst entscheidet ein Bruchteil eines Pixels, wie viele Stationen nachgeladen sind).
                await page.addInitScript(() => {
                    const einfuegen = () => {
                        const stil = document.createElement('style');
                        stil.textContent = '.nachkommen { display: none !important; }';
                        document.documentElement.appendChild(stil);
                    };
                    if (document.documentElement) einfuegen();
                    else new MutationObserver((_, beobachter) => { beobachter.disconnect(); einfuegen(); }).observe(document, { childList: true });
                });
            }
            const erfassen = async (seite) => {
                await ruhig(page);
                // Fokus nicht vom Zufall abhängen lassen (autofocus, zuletzt geklickter Knopf).
                await page.evaluate(() => document.activeElement?.blur());
                ergebnis[`${seite}@${ansicht.name}`] = await page.evaluate(sammeln, { eigenschaften: EIGENSCHAFTEN, groessen: GROESSEN, ohneNachkommen });
                await page.screenshot({ path: path.join(ordner, `${seite}-${ansicht.name}.png`), fullPage: false });
            };

            for (let i = 0; i < 3; i++) await page.goto(url('/schaufenster'));
            await page.waitForSelector('form');
            await erfassen('anmeldung');

            await anmelden(page);
            await page.waitForSelector('.station[data-index="0"] .karte', { timeout: 15000 });
            await erfassen('strasse');

            // Erste Person der Straße, deren Lebensweg eine Karte hat (nicht jede Person hat Orte).
            const karten = page.locator('.station:not(.station-start) .karte:not(.karte-leer):not([inert] *):visible');
            let gefunden = false;
            for (let i = 0; i < Math.min(await karten.count(), 8) && !gefunden; i++) {
                await karten.nth(i).click();
                await page.waitForSelector('.leben .leben-raster', { timeout: 15000 });
                // Leaflet lädt nachträglich: warten, bis entweder die Karte steht oder der Bereich ausgeblendet ist.
                await page.waitForSelector('.leben .leben-karte.leaflet-container, .leben .leben-raster.ohne-karte', { timeout: 15000 });
                gefunden = await page.locator('.leben .leben-karte.leaflet-container').count() > 0;
                if (!gefunden) {
                    await page.click('.leben-schliessen');
                    await page.waitForSelector('.leben', { state: 'detached' }).catch(() => {});
                }
            }
            if (!gefunden) throw new Error('Kein Lebensweg mit Karte auf der Straße gefunden.');
            await page.waitForSelector('.leben .leaflet-overlay-pane path', { timeout: 15000 }).catch(() => {});
            await erfassen('lebensweg');
            await context.close();
        }
    } finally {
        await browser.close();
    }
    await writeFile(path.join(ordner, 'stile.json'), JSON.stringify(ergebnis, null, 1));
    return ergebnis;
}

// Trennt Optionen (--name) von den Argumenten: { argumente, ohneNachkommen }.
export function optionen(argv) {
    return {
        argumente: argv.filter((a) => !a.startsWith('--')),
        ohneNachkommen: argv.includes('--ohne-nachkommen'),
    };
}

// Vergleicht zwei Schnappschüsse; liefert die Liste der Abweichungen (ohne erlaubte).
export function abweichungen(basis, neu, erlaubt = []) {
    const frei = new Set(erlaubt.map((e) => `${e.seite}|${e.schluessel}|${e.eigenschaft}`));
    const liste = [];
    for (const seite of new Set([...Object.keys(basis), ...Object.keys(neu)])) {
        const a = basis[seite]?.elemente ?? {};
        const b = neu[seite]?.elemente ?? {};
        if (basis[seite]?.html !== neu[seite]?.html) liste.push({ seite, schluessel: 'html', eigenschaft: 'font-size', vorher: basis[seite]?.html, nachher: neu[seite]?.html });
        for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
            if (!(key in a) || !(key in b)) {
                if (!frei.has(`${seite}|${key}|(Element)`)) liste.push({ seite, schluessel: key, eigenschaft: '(Element)', vorher: key in a ? 'da' : 'fehlt', nachher: key in b ? 'da' : 'fehlt' });
                continue;
            }
            for (const p of new Set([...Object.keys(a[key]), ...Object.keys(b[key])])) {
                if (a[key][p] !== b[key][p] && !frei.has(`${seite}|${key}|${p}`)) {
                    liste.push({ seite, schluessel: key, eigenschaft: p, vorher: a[key][p], nachher: b[key][p] });
                }
            }
        }
    }
    return liste;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const { argumente: [befehl, a, b, c], ohneNachkommen } = optionen(process.argv.slice(2));
    if (befehl === 'aufnehmen' && a) {
        const r = await aufnehmen(a, { ohneNachkommen });
        console.log(`Aufgenommen: ${Object.keys(r).length} Seitenansichten nach ${a}${ohneNachkommen ? ' (ohne Nachkommen)' : ''}`);
    } else if (befehl === 'vergleichen' && a && b) {
        const lesen = async (p) => JSON.parse(await readFile(p.endsWith('.json') ? p : path.join(p, 'stile.json'), 'utf8'));
        const liste = abweichungen(await lesen(a), await lesen(b), c ? JSON.parse(await readFile(c, 'utf8')) : []);
        for (const x of liste.slice(0, 200)) console.log(`${x.seite}  ${x.schluessel}  ${x.eigenschaft}: ${x.vorher} → ${x.nachher}`);
        console.log(`Abweichungen: ${liste.length}`);
        process.exitCode = liste.length ? 1 : 0;
    } else {
        console.error('Aufruf: aufnehmen <ordner> [--ohne-nachkommen] | vergleichen <basis> <neu> [erlaubt.json]');
        process.exitCode = 2;
    }
}
