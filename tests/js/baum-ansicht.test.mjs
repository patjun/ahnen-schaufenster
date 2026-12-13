// Reine Hilfen der Baum-Ansicht (baum-modell.js): Lebensjahre, Adressen, Klick/Verschieben, Zoom, Zentrieren.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    jahr,
    lebensjahre,
    mitParameter,
    ohneParameter,
    apiAdresse,
    istVerschiebung,
    zoomBegrenzen,
    zoomUm,
    zentriereAuf,
    naechsteFamilie,
    hinweiszeilen,
    ZOOM,
} from '../../resources/js/baum-modell.js';

test('jahr: erste drei- oder vierstellige Zahl des Datums, sonst leer', () => {
    assert.equal(jahr({ date: '3. Mai 1950', place: 'X' }), '1950');
    assert.equal(jahr({ date: '11. Oktober 1953' }), '1953');
    assert.equal(jahr({ date: '1893' }), '1893');
    assert.equal(jahr({ date: 'um 1850' }), '1850');
    assert.equal(jahr({ date: 'zwischen 1850 und 1860' }), '1850');
    assert.equal(jahr({ date: '12. März 987' }), '987');
    assert.equal(jahr({ date: null, place: 'Ort' }), '');
    assert.equal(jahr(null), '');
    assert.equal(jahr({ date: 'Mai' }), '');
});

test('lebensjahre: „1887–1962“, nur Geburt, nur Tod, ohne Daten, verborgen', () => {
    assert.equal(lebensjahre({ visible: true, birth: { date: '1887' }, death: { date: '9. Juni 1962' } }), '1887–1962');
    assert.equal(lebensjahre({ visible: true, birth: { date: '4. Juni 1979' }, death: null }), '1979');
    assert.equal(lebensjahre({ visible: true, birth: null, death: { date: '1931' } }), '† 1931');
    assert.equal(lebensjahre({ visible: true, birth: { place: 'Ort' }, death: null }), '');
    assert.equal(lebensjahre({ visible: false }), '');
});

test('ohneParameter: entfernt nur den genannten Parameter, route= und andere bleiben (rewrite_urls=0)', () => {
    const basis = 'https://example.test/index.php?route=%2Ftree%2Ftree1%2Fschaufenster&start=I12&x=1#oben';
    assert.equal(
        ohneParameter(basis, 'start'),
        'https://example.test/index.php?route=%2Ftree%2Ftree1%2Fschaufenster&x=1#oben',
    );
    assert.equal(
        ohneParameter('https://example.test/index.php?route=%2Ftree%2Ftree1%2Fschaufenster&start=I12', 'start'),
        'https://example.test/index.php?route=%2Ftree%2Ftree1%2Fschaufenster',
    );
    // ohne den Parameter bleibt die Adresse, wie sie ist
    assert.equal(ohneParameter('https://example.test/a?x=1', 'start'), 'https://example.test/a?x=1');
});

test('mitParameter: setzt genau einen Parameter, auch neben route= (rewrite_urls=0)', () => {
    const basis = 'https://example.test/seite';
    assert.equal(
        mitParameter('https://example.test/index.php?route=%2Ftree%2Ftree1%2Fschaufenster%2Fbaum', 'mitte', 'I12', basis),
        'https://example.test/index.php?route=%2Ftree%2Ftree1%2Fschaufenster%2Fbaum&mitte=I12',
    );
    assert.equal(mitParameter('https://example.test/tree/tree1/schaufenster/baum', 'mitte', 'I1', basis),
        'https://example.test/tree/tree1/schaufenster/baum?mitte=I1');
    // ersetzt einen vorhandenen Wert statt ihn zu verdoppeln
    assert.equal(mitParameter('https://example.test/b?mitte=X1', 'mitte', 'I2', basis), 'https://example.test/b?mitte=I2');
    // relative Adresse gegen die Basis
    assert.equal(mitParameter('index.php?route=%2Fx', 'start', 'I3', 'https://example.test/sub/seite'),
        'https://example.test/sub/index.php?route=%2Fx&start=I3');
});

test('apiAdresse: Platzhalter durch die XREF ersetzen, optionale Parameter ohne leere Werte', () => {
    const api = 'https://example.test/index.php?route=%2Ftree%2Ftree1%2Fschaufenster%2Fapi%2Fbaum%2FXREF-PLATZHALTER';
    assert.equal(apiAdresse(api, 'I5'), 'https://example.test/index.php?route=%2Ftree%2Ftree1%2Fschaufenster%2Fapi%2Fbaum%2FI5');
    assert.equal(apiAdresse('https://example.test/api/baum/XREF-PLATZHALTER', 'I5', { ehe: 'F2', familie: null }),
        'https://example.test/api/baum/I5?ehe=F2');
});

test('istVerschiebung: mehr als 8 px zwischen Drücken und Loslassen', () => {
    assert.equal(istVerschiebung(0, 0), false);
    assert.equal(istVerschiebung(8, 0), false);
    assert.equal(istVerschiebung(0, -8), false);
    assert.equal(istVerschiebung(6, 6), true); // 8,49 px
    assert.equal(istVerschiebung(-9, 0), true);
});

test('zoomBegrenzen: zwischen ZOOM.min und ZOOM.max', () => {
    assert.equal(zoomBegrenzen(1), 1);
    assert.equal(zoomBegrenzen(0.01), ZOOM.min);
    assert.equal(zoomBegrenzen(99), ZOOM.max);
});

test('zoomUm: der Punkt unter dem Zeiger bleibt stehen, Zoom begrenzt', () => {
    const ansicht = { x: 100, y: 50, z: 1 };
    const punkt = [300, 250];
    const neu = zoomUm(ansicht, 2, punkt);
    assert.equal(neu.z, 2);
    // Ebenen-Koordinate unter dem Punkt vorher und nachher gleich
    const vorher = [(punkt[0] - ansicht.x) / ansicht.z, (punkt[1] - ansicht.y) / ansicht.z];
    const nachher = [(punkt[0] - neu.x) / neu.z, (punkt[1] - neu.y) / neu.z];
    assert.deepEqual(nachher, vorher);
    // an der Grenze: Zoom bleibt, Lage auch
    assert.deepEqual(zoomUm({ x: 1, y: 2, z: ZOOM.max }, 2, punkt), { x: 1, y: 2, z: ZOOM.max });
});

test('zentriereAuf: Ebenen-Punkt in die Mitte der Fläche', () => {
    assert.deepEqual(zentriereAuf([0, 0], 1, { breite: 800, hoehe: 600 }), { x: 400, y: 300, z: 1 });
    assert.deepEqual(zentriereAuf([100, -50], 2, { breite: 800, hoehe: 600 }), { x: 200, y: 400, z: 2 });
});

test('naechsteFamilie: die jeweils nächste, nach der letzten wieder die erste; unbekannte oder fehlende Wahl → die erste', () => {
    const ehen = [{ family: 'F1', label: 'Ehe 1 von 3 ⇄' }, { family: 'F2', label: 'Ehe 2 von 3 ⇄' }, { family: 'F3', label: 'Ehe 3 von 3 ⇄' }];
    assert.equal(naechsteFamilie(ehen, 'F1').family, 'F2');
    assert.equal(naechsteFamilie(ehen, 'F3').family, 'F1');
    // gewählte Familie nicht in der Liste (z. B. verborgene Elternfamilie, familie: null)
    assert.equal(naechsteFamilie(ehen, null).family, 'F1');
    assert.equal(naechsteFamilie(ehen, 'F9').family, 'F1');
    assert.equal(naechsteFamilie([], 'F1'), null);
    assert.equal(naechsteFamilie(undefined, 'F1'), null);
    // nur ein Eintrag, der schon gewählt ist: kein Umschalten
    assert.equal(naechsteFamilie([ehen[0]], 'F1'), null);
});

test('hinweiszeilen: weitere Ehe / weitere Eltern, dann „kommt mehrfach vor“; höchstens zwei', () => {
    assert.deepEqual(hinweiszeilen({ key: 'm.k1' }, false), []);
    assert.deepEqual(hinweiszeilen({ key: 'm.k1' }, true), ['◇ kommt mehrfach vor']);
    assert.deepEqual(hinweiszeilen({ key: 'm.k1', weitereEhe: true }, false), ['weitere Ehe']);
    assert.deepEqual(hinweiszeilen({ key: 'm.V.M', weitereEltern: true }, false), ['⇄ weitere Eltern']);
    assert.deepEqual(hinweiszeilen({ key: 'm.V.M', weitereEltern: true }, true), ['⇄ weitere Eltern', '◇ kommt mehrfach vor']);
    assert.deepEqual(hinweiszeilen({ key: 'm.k1', weitereEhe: true }, true), ['weitere Ehe', '◇ kommt mehrfach vor']);
    // beide Flags nie am selben Knoten (Vorfahr vs. Kind), doch nie mehr als zwei Zeilen
    assert.ok(hinweiszeilen({ key: 'x', weitereEhe: true, weitereEltern: true }, true).length <= 2);
});
