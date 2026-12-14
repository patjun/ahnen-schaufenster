// Farben: alle Farbwerte stehen als Tokens in schaufenster.css; der Kontrastblock belegt sie neu. Geprüft werden
// (1) keine festen Farbwerte außerhalb der Token-Definitionen, (2) die Kontraste der tatsächlich vorkommenden Paare in
// beiden Modi (halbtransparente Farben über ihren Hintergrund gemischt), (3) der schwarze Kartensaum gegen helle
// Kartenkacheln.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = (name) => readFileSync(new URL(`../../resources/css/${name}`, import.meta.url), 'utf8');
const FARBWERT = /#[0-9a-fA-F]{3,8}\b|rgba?\(\s*\d/;

/** Deklarationen eines Blocks, dessen Selektor genau `selector` ist. */
export function block(text, selector) {
    const start = text.indexOf(`${selector} {`);
    if (start === -1) {
        return null;
    }
    const body = text.slice(text.indexOf('{', start) + 1, text.indexOf('}', start));
    const tokens = {};
    for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
        tokens[m[1]] = m[2].trim();
    }

    return tokens;
}

export function tokens(modus) {
    const text = css('schaufenster.css');
    const basis = block(text, ':root');
    return modus === 'kontrast' ? { ...basis, ...block(text, ':root[data-kontrast-aktiv]') } : basis;
}

/** Löst einen Tokenwert zu [r, g, b, a] auf. */
export function farbe(wert, t) {
    wert = wert.trim();
    let m = wert.match(/^var\((--[\w-]+)\)$/);
    if (m) {
        assert.ok(m[1] in t, `Token ${m[1]} fehlt`);
        return farbe(t[m[1]], t);
    }
    m = wert.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (m) {
        const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
        return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(1);
    }
    m = wert.match(/^rgba?\(\s*var\((--[\w-]+)\)\s*,\s*([\d.]+)\s*\)$/);
    if (m) {
        return t[m[1]].split(',').map(Number).concat(Number(m[2]));
    }
    m = wert.match(/^rgba?\(([^)]*)\)$/);
    if (m) {
        const teile = m[1].split(',').map(Number);
        return teile.length === 3 ? teile.concat(1) : teile;
    }
    throw new Error(`Unbekannter Farbwert: ${wert}`);
}

/** Mischt Farben von oben nach unten (erste = oberste) zu einer deckenden Farbe. */
export function mischen(...schichten) {
    let unten = schichten.at(-1);
    assert.equal(unten[3], 1, 'unterste Schicht muss deckend sein');
    for (const oben of schichten.slice(0, -1).reverse()) {
        const a = oben[3];
        unten = [0, 1, 2].map((i) => oben[i] * a + unten[i] * (1 - a)).concat(1);
    }

    return unten;
}

const luminanz = ([r, g, b]) => {
    const kanal = (c) => {
        c /= 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * kanal(r) + 0.7152 * kanal(g) + 0.0722 * kanal(b);
};

export function kontrast(a, b) {
    const [x, y] = [luminanz(a), luminanz(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
}

// Tatsächlich vorkommende Paare: Vordergrund-Token über Hintergrund-Schichten (oberste zuerst, unterste deckend).
// `min` gilt im Normalmodus, `minKontrast` im Kontrastmodus (Standard: Text 7, Rahmen/Bedienelemente 3).
const FLAECHEN = {
    grund: ['var(--grund)'],
    scheibe: ['var(--scheibe)'],
    papier: ['var(--papier)'],
    'schild-oben': ['var(--flaeche-schild-oben)'],
    'schild-unten': ['var(--flaeche-schild-unten)'],
    'gabel-oben': ['var(--flaeche-gabel-oben)'],
    'gabel-unten': ['var(--flaeche-tief)'],
    'gabel-fokus-oben': ['var(--flaeche-gabel-fokus-oben)'],
    'gabel-fokus-unten': ['var(--flaeche-gabel-fokus-unten)'],
    kopf: ['var(--nacht)'],
    'kopf-unten': ['rgba(var(--nacht-rgb), .6)', 'var(--grund)'],
    'knopf-dunkel': ['rgba(var(--grund-rgb), .85)', 'var(--scheibe)'],
    'baum-kasten': ['var(--baum-kasten)'],
    'baum-kasten-hover': ['var(--baum-kasten-hover)'],
    'baum-knopf': ['var(--baum-knopf)'],
};
const TEXTE = ['--text', '--gedaempft', '--gold', '--gold-hell', '--text-hell', '--text-notiz'];

const PAARE = [
    ...TEXTE.flatMap((text) => Object.entries(FLAECHEN).map(([name, schichten]) => ({
        name: `${text} auf ${name}`, vorne: `var(${text})`, hinten: schichten, min: 4.5, minKontrast: 7,
    }))),
    { name: 'Lebensdaten in Familien-Dia', vorne: 'var(--text-hell)', hinten: ['rgba(var(--scheibe-rgb), .55)', 'var(--papier)'], min: 4.5, minKontrast: 7 },
    { name: 'Anmeldeknopf / Blättern beim Überfahren', vorne: 'var(--gold-hell)', hinten: ['var(--flaeche-knopf)'], min: 4.5, minKontrast: 7 },
    { name: 'PDF-Schild', vorne: 'var(--creme)', hinten: ['var(--pdf-rot)'], min: 4.5, minKontrast: 7 },
    // Bedienelement-Grenzen und Zustände (WCAG 1.4.11): in beiden Modi ≥ 3:1.
    { name: 'Fokusring', vorne: 'var(--gold-hell)', hinten: ['var(--grund)'], min: 3, minKontrast: 3 },
    { name: 'Rand Knopf Heimweg', vorne: 'var(--rand-knopf)', hinten: ['rgba(var(--scheibe-rgb), .8)', 'var(--nacht)'], min: 3, minKontrast: 3 },
    { name: 'Rand Blättern/Dia-Pfeil', vorne: 'var(--rand-60)', hinten: ['rgba(var(--grund-rgb), .88)', 'var(--grund)'], min: 3, minKontrast: 3 },
    { name: 'Rand Lebensweg schließen', vorne: 'var(--rand-knopf)', hinten: ['rgba(var(--grund-rgb), .85)', 'var(--scheibe)'], min: 3, minKontrast: 3 },
    { name: 'Rand Lebensweg zurück', vorne: 'var(--rand-knopf)', hinten: ['rgba(var(--grund-rgb), .85)', 'var(--scheibe)'], min: 3, minKontrast: 3 },
    { name: 'Rand Wegweiser (Schild, kein Bedienelement)', vorne: 'var(--rand-50)', hinten: ['var(--nacht)'], minKontrast: 3 },
    { name: 'Rand externer Verweis', vorne: 'var(--rand-knopf)', hinten: ['rgba(var(--grund-rgb), .55)', 'var(--papier)'], min: 3, minKontrast: 3 },
    { name: 'Rand Kästchen im Baum (Grund)', vorne: 'var(--baum-kasten-rand)', hinten: ['var(--grund)'], min: 3, minKontrast: 3 },
    { name: 'Rand Kästchen im Baum (Scheibe)', vorne: 'var(--baum-kasten-rand)', hinten: ['var(--scheibe)'], min: 3, minKontrast: 3 },
    { name: 'Rand Mitte im Baum', vorne: 'var(--gold-hell)', hinten: ['var(--grund)'], min: 3, minKontrast: 3 },
    { name: 'Zweig im Baum (Grund)', vorne: 'var(--baum-zweig)', hinten: ['var(--grund)'], min: 3, minKontrast: 3 },
    { name: 'Zweig im Baum (Scheibe)', vorne: 'var(--baum-zweig)', hinten: ['var(--scheibe)'], min: 3, minKontrast: 3 },
    // Schrift der Knöpfe am Kästchen (.schalter) und der Zoom-Knöpfe: --gold-hell auf --baum-knopf (baum.css), in beiden Modi.
    { name: 'Schrift Knopf am Kästchen / Zoom im Baum (gold-hell auf baum-knopf)', vorne: 'var(--gold-hell)', hinten: ['var(--baum-knopf)'], min: 4.5, minKontrast: 7 },
    { name: 'Rand Zoom-Knopf im Baum', vorne: 'var(--rand-knopf)', hinten: ['var(--baum-knopf)'], min: 3, minKontrast: 3 },
    // Knöpfe am Kästchen (.schalter: mehr/weniger/Umschalter) tragen denselben Rand auf --baum-knopf; beim Überfahren Gold.
    // Sie liegen in der Lücke zwischen den Reihen, also auf dem Grund bzw. der Scheibe.
    { name: 'Rand Knopf am Kästchen im Baum', vorne: 'var(--rand-knopf)', hinten: ['var(--baum-knopf)'], min: 3, minKontrast: 3 },
    { name: 'Rand Zoom-/Kästchenknopf im Baum beim Überfahren', vorne: 'var(--gold-hell)', hinten: ['var(--baum-knopf)'], min: 3, minKontrast: 3 },
    { name: 'Knopf am Kästchen gegen Grund', vorne: 'var(--rand-knopf)', hinten: ['var(--grund)'], min: 3, minKontrast: 3 },
    { name: 'Knopf am Kästchen gegen Scheibe', vorne: 'var(--rand-knopf)', hinten: ['var(--scheibe)'], min: 3, minKontrast: 3 },
    // Hervorgehobene Person: heller Rand auf dem Kästchen, goldener Ring außen auf dem Grund (durch einen Spalt in Grundfarbe).
    { name: 'Rand Ziel im Baum (Kästchen)', vorne: 'var(--text)', hinten: ['var(--baum-kasten)'], min: 3, minKontrast: 3 },
    { name: 'Rand Ziel im Baum (Grund)', vorne: 'var(--text)', hinten: ['var(--grund)'], min: 3, minKontrast: 3 },
    { name: 'Ring Ziel im Baum (Grund)', vorne: 'var(--gold-hell)', hinten: ['var(--grund)'], min: 3, minKontrast: 3 },
    { name: 'Ring Ziel im Baum (Scheibe)', vorne: 'var(--gold-hell)', hinten: ['var(--scheibe)'], min: 3, minKontrast: 3 },
    { name: 'Fokusring im Baum (Scheibe)', vorne: 'var(--gold-hell)', hinten: ['var(--scheibe)'], min: 3, minKontrast: 3 },
    { name: 'Rand Link „In der Straße zeigen“ (Kopf oben)', vorne: 'var(--gedaempft)', hinten: ['var(--nacht)'], min: 3, minKontrast: 3 },
    { name: 'Rand Link „In der Straße zeigen“ (Kopf unten)', vorne: 'var(--gedaempft)', hinten: ['rgba(var(--nacht-rgb), .6)', 'var(--grund)'], min: 3, minKontrast: 3 },
    { name: 'Rand Gasse', vorne: 'var(--rand-knopf)', hinten: ['rgba(var(--scheibe-rgb), .7)', 'var(--grund)'], min: 3, minKontrast: 3 },
    // Dekorative Rahmen und Trennlinien: nur im Kontrastmodus ≥ 3:1.
    { name: 'Trennlinie Kopf', vorne: 'var(--rand-22)', hinten: ['var(--nacht)'], minKontrast: 3 },
    { name: 'Trennlinie Schild', vorne: 'var(--rand-30)', hinten: ['var(--flaeche-schild-unten)'], minKontrast: 3 },
    { name: 'Trennlinie Lebensweg-Kopf', vorne: 'var(--rand-25)', hinten: ['var(--flaeche-schild-unten)'], minKontrast: 3 },
    { name: 'Rahmen Dia', vorne: 'var(--rand-35)', hinten: ['var(--papier)'], minKontrast: 3 },
    { name: 'Rahmen Familien-Dia', vorne: 'var(--rand-grau-35)', hinten: ['var(--papier)'], minKontrast: 3 },
    { name: 'Fensterrahmen', vorne: 'var(--sepia)', hinten: ['var(--grund)'], minKontrast: 3 },
    { name: 'Holzrahmen', vorne: 'var(--holz)', hinten: ['var(--grund)'], minKontrast: 3 },
    { name: 'Fotorahmen', vorne: 'var(--creme)', hinten: ['var(--papier)'], minKontrast: 3 },
];

for (const modus of ['normal', 'kontrast']) {
    test(`Kontraste im Modus ${modus}`, () => {
        const t = tokens(modus);
        const fehler = [];
        for (const paar of PAARE) {
            const min = modus === 'normal' ? paar.min : paar.minKontrast;
            if (min === undefined) {
                continue;
            }
            const hinten = mischen(...paar.hinten.map((w) => farbe(w, t)));
            const vorne = mischen(farbe(paar.vorne, t), hinten);
            const k = kontrast(vorne, hinten);
            if (k < min - 1e-9) {
                fehler.push(`${paar.name}: ${k.toFixed(2)}:1 < ${min}:1`);
            }
        }
        assert.deepEqual(fehler, []);
    });
}

test('baum.css: Knopf am Kästchen und Zoom-Knopf nutzen genau das geprüfte Paar --gold-hell auf --baum-knopf', () => {
    const regeln = css('baum.css');
    for (const selektor of ['.baum-zoom button', '.schalter']) {
        const start = regeln.indexOf(`${selektor} {`);
        assert.notEqual(start, -1, selektor);
        const koerper = regeln.slice(regeln.indexOf('{', start) + 1, regeln.indexOf('}', start));
        assert.match(koerper, /background:\s*var\(--baum-knopf\)\s*;/, `${selektor}: Hintergrund`);
        assert.match(koerper, /\bcolor:\s*var\(--gold-hell\)\s*;/, `${selektor}: Schrift`);
    }
});

test('keine festen Farbwerte außerhalb der Token-Definitionen', () => {
    const funde = [];
    for (const name of ['schaufenster.css', 'strasse.css', 'leben.css', 'baum.css']) {
        css(name).split('\n').forEach((zeile, i) => {
            if (FARBWERT.test(zeile) && !/^\s*--[\w-]+\s*:/.test(zeile)) {
                funde.push(`${name}:${i + 1}: ${zeile.trim()}`);
            }
        });
    }
    assert.deepEqual(funde, []);
});

test('Tokens nur in schaufenster.css definiert (Kontrastblock erreicht alle)', () => {
    for (const name of ['strasse.css', 'leben.css', 'baum.css']) {
        const farbTokens = css(name).split('\n').filter((z) => /^\s*--[\w-]+\s*:/.test(z) && FARBWERT.test(z));
        assert.deepEqual(farbTokens, [], name);
    }
});

test('Kartenfarben kommen aus Tokens, nicht aus map.js', () => {
    const js = readFileSync(new URL('../../resources/js/map.js', import.meta.url), 'utf8');
    assert.ok(!/['"]#[0-9a-fA-F]{3,8}['"]/.test(js), 'map.js enthält feste Farbwerte');
});

test('Kartensaum im Kontrastmodus gegen helle OSM-Kacheln', () => {
    const t = tokens('kontrast');
    const saum = farbe('var(--karte-saum)', t);
    for (const kachel of ['#f2efe9', '#aad3df', '#ffffff', '#e0dfdf']) {
        assert.ok(kontrast(saum, farbe(kachel, t)) >= 3, `Saum gegen ${kachel}`);
    }
    assert.ok(kontrast(farbe('var(--karte-linie)', t), saum) >= 3, 'Linie gegen Saum');
    assert.ok(kontrast(farbe('var(--karte-punkt-besucht)', t), farbe('var(--karte-punkt-rand)', t)) >= 3, 'Punkt gegen Rand');
});
